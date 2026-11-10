import "server-only";

import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt as nodeScrypt, timingSafeEqual } from "node:crypto";
import { ValidationError } from "@/core/domain/errors";
import { trustedOrigins } from "@/server/app-origin";
import type { Collection, Db, Document } from "mongodb";
import type { Institution, User } from "@/core/domain/types";
import { getServerRepositories } from "@/server/data-source";
import { getMongoDatabase } from "@/server/mongodb";

const SESSION_COOKIE = "campusly_session";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const SESSION_TTL_SECONDS = SESSION_TTL_MS / 1000;
export const TEMPORARY_PASSWORD_VALIDITY_MS = 3 * 24 * 60 * 60 * 1000;
const TEMPORARY_PASSWORD_ENCRYPTION_KEY_ENV = "TEMPORARY_PASSWORD_ENCRYPTION_KEY";
const SCRYPT_N = 1 << 17;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEY_BYTES = 64;
const SCRYPT_MAXMEM = 256 * 1024 * 1024;

function scrypt(password: string, salt: Buffer, keyLength: number, options: { N: number; r: number; p: number; maxmem: number }) {
  return (async () => {
    const state = globalStore();
    if (state.__campuslyScryptActive! >= 2) {
      if (state.__campuslyScryptWaiters!.length >= 200) throw new Error("Password verification is temporarily busy");
      await new Promise<void>((resolve) => state.__campuslyScryptWaiters!.push(resolve));
    } else {
      state.__campuslyScryptActive!++;
    }
    try {
      return await new Promise<Buffer>((resolve, reject) => {
        nodeScrypt(password, salt, keyLength, options, (error, derivedKey) => {
          if (error) reject(error);
          else resolve(derivedKey);
        });
      });
    } finally {
      const next = state.__campuslyScryptWaiters!.shift();
      if (next) next();
      else state.__campuslyScryptActive!--;
    }
  })();
}

type StoredSession = {
  tokenHash: string;
  userId: string;
  institutionId?: string;
  impersonatorId?: string;
  authVersion: number;
  impersonatorAuthVersion: number;
  createdAt: Date;
  expiresAt: Date;
};

export interface AuthContext {
  user: User;
  institution: Institution | null;
  impersonator: User | null;
  sessionToken: string;
}

type GlobalSessionStore = typeof globalThis & {
  __campuslySessions?: Map<string, StoredSession>;
  __campuslySessionIndexes?: Promise<void>;
  __campuslyCredentialLocks?: Map<string, Promise<void>>;
  __campuslyDummyPasswordHash?: Promise<string>;
  __campuslyScryptActive?: number;
  __campuslyScryptWaiters?: Array<() => void>;
};

function globalStore() {
  const target = globalThis as GlobalSessionStore;
  target.__campuslySessions ??= new Map();
  target.__campuslyScryptActive ??= 0;
  target.__campuslyScryptWaiters ??= [];
  return target;
}

function tokenDigest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function isInstitutionAccessible(institution: Institution | null) {
  if (!institution || institution.status === "suspended") return false;
  if (!institution.demoExpiresAt) return true;
  const expiry = new Date(institution.demoExpiresAt).getTime();
  return Number.isFinite(expiry) && expiry > Date.now();
}

export function isTemporaryPasswordExpired(user: Pick<User, "mustChangePassword" | "temporaryPasswordExpiresAt">) {
  if (!user.mustChangePassword) return false;
  const expiresAt = user.temporaryPasswordExpiresAt ? Date.parse(user.temporaryPasswordExpiresAt) : Number.NaN;
  return !Number.isFinite(expiresAt) || expiresAt <= Date.now();
}

function temporaryPasswordEncryptionKey() {
  const configured = process.env[TEMPORARY_PASSWORD_ENCRYPTION_KEY_ENV] ?? "";
  if (!/^[0-9a-f]{64}$/i.test(configured)) {
    throw new ValidationError(`Set ${TEMPORARY_PASSWORD_ENCRYPTION_KEY_ENV} to a 64-character hex key before creating or issuing temporary passwords`);
  }
  return Buffer.from(configured, "hex");
}

export function encryptTemporaryPassword(password: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", temporaryPasswordEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(password, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64url")}:${tag.toString("base64url")}:${ciphertext.toString("base64url")}`;
}

export function decryptTemporaryPassword(value: string) {
  const [version, encodedIv, encodedTag, encodedCiphertext, extra] = value.split(":");
  if (version !== "v1" || !encodedIv || !encodedTag || !encodedCiphertext || extra !== undefined) {
    throw new ValidationError("The stored temporary password cannot be read");
  }
  const key = temporaryPasswordEncryptionKey();
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(encodedIv, "base64url"));
    decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(encodedCiphertext, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new ValidationError("The stored temporary password cannot be read");
  }
}

async function mongoSessionCollection(): Promise<Collection<Document> | null> {
  if (!process.env.MONGODB_URI) return null;
  const database = await getMongoDatabase();
  const target = globalStore();
  target.__campuslySessionIndexes ??= ensureSessionIndexes(database);
  await target.__campuslySessionIndexes;
  return database.collection("auth_sessions");
}

async function ensureSessionIndexes(database: Db) {
  const collection = database.collection("auth_sessions");
  await collection.createIndex({ tokenHash: 1 }, { unique: true, name: "token_hash_unique" });
  await collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: "session_expiry_ttl" });
  await collection.createIndex({ userId: 1 }, { name: "session_user_idx" });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const derived = (await scrypt(password, salt, SCRYPT_KEY_BYTES, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM,
  })) as Buffer;
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

export async function verifyPassword(password: string, encoded: string) {
  if (encoded.length > 512) return false;
  const parts = encoded.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, nText, rText, pText, saltText, hashText] = parts;
  const N = Number(nText);
  const r = Number(rText);
  const p = Number(pText);
  const salt = Buffer.from(saltText, "base64url");
  const expected = Buffer.from(hashText, "base64url");
  if (!Number.isSafeInteger(N) || N < (1 << 14) || N > (1 << 18) || r !== SCRYPT_R || p !== SCRYPT_P || salt.length < 16 || expected.length !== SCRYPT_KEY_BYTES) return false;
  const actual = (await scrypt(password, salt, expected.length, { N, r, p, maxmem: SCRYPT_MAXMEM })) as Buffer;
  return timingSafeEqual(actual, expected);
}

function legacyPasswordMatches(password: string, legacy: string) {
  const inputDigest = createHash("sha256").update(password).digest();
  const storedDigest = createHash("sha256").update(legacy).digest();
  return timingSafeEqual(inputDigest, storedDigest);
}

async function dummyPasswordHash() {
  const target = globalStore();
  target.__campuslyDummyPasswordHash ??= hashPassword(randomBytes(32).toString("hex"));
  return target.__campuslyDummyPasswordHash;
}

export async function authenticatePassword(user: User | null, password: string) {
  // The well-known fixture credential must never authenticate against a
  // production database, including databases copied from a demo environment.
  if (process.env.NODE_ENV === "production" && password === "demo123") {
    await verifyPassword(password, await dummyPasswordHash());
    return { valid: false, upgradedHash: undefined };
  }
  if (!user) {
    await verifyPassword(password, await dummyPasswordHash());
    return { valid: false, upgradedHash: undefined };
  }
  if (user.passwordHash) return { valid: await verifyPassword(password, user.passwordHash), upgradedHash: undefined };
  const valid = typeof user.password === "string" && legacyPasswordMatches(password, user.password);
  return { valid, upgradedHash: valid ? await hashPassword(password) : undefined };
}

function withCredentialLock<T>(userId: string, operation: () => Promise<T>): Promise<T> {
  const target = globalStore();
  target.__campuslyCredentialLocks ??= new Map();
  const locks = target.__campuslyCredentialLocks;
  const previous = locks.get(userId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => { release = resolve; });
  locks.set(userId, current);
  return (async () => {
    await previous;
    try {
      return await operation();
    } finally {
      release();
      if (locks.get(userId) === current) locks.delete(userId);
    }
  })();
}

function credentialVersionFilter(userId: string, authVersion: number) {
  return authVersion === 0
    ? { id: userId, $or: [{ authVersion: 0 }, { authVersion: { $exists: false } }] }
    : { id: userId, authVersion };
}

/** Upgrade a legacy password only if no concurrent password change has occurred. */
export async function upgradeLegacyPassword(user: User, passwordHash: string) {
  if (typeof user.password !== "string" || user.passwordHash) return false;
  const expectedVersion = user.authVersion ?? 0;
  return withCredentialLock(user.id, async () => {
    if (process.env.MONGODB_URI) {
      const collection = (await getMongoDatabase()).collection<Document>("users");
      const result = await collection.updateOne(
        { ...credentialVersionFilter(user.id, expectedVersion), passwordHash: { $exists: false } },
        { $set: { passwordHash, updatedAt: new Date().toISOString() }, $unset: { password: "" } },
      );
      return result.modifiedCount === 1;
    }

    const users = (await getServerRepositories()).get("users");
    const current = await users.findById(user.id);
    if (!current || current.password !== user.password || current.passwordHash || (current.authVersion ?? 0) !== expectedVersion) return false;
    await users.update(user.id, { password: undefined, passwordHash });
    return true;
  });
}

/** Change a password and atomically advance the version used to invalidate old sessions. */
export async function replaceUserPassword(
  user: User,
  passwordHash: string,
  temporary?: { expiresAt: string; encryptedPassword: string },
): Promise<number | null> {
  const expectedVersion = user.authVersion ?? 0;
  const nextVersion = expectedVersion + 1;
  return withCredentialLock(user.id, async () => {
    if (process.env.MONGODB_URI) {
      const collection = (await getMongoDatabase()).collection<Document>("users");
      const set: Document = {
        passwordHash,
        authVersion: nextVersion,
        updatedAt: new Date().toISOString(),
        mustChangePassword: !!temporary,
      };
      const unset: Document = { password: "", temporaryPassword: "", passwordResetRequestedAt: "" };
      if (temporary) {
        set.temporaryPasswordExpiresAt = temporary.expiresAt;
        set.temporaryPasswordCiphertext = temporary.encryptedPassword;
      } else {
        unset.temporaryPasswordExpiresAt = "";
        unset.temporaryPasswordCiphertext = "";
      }
      const result = await collection.updateOne(
        credentialVersionFilter(user.id, expectedVersion),
        {
          $set: set,
          $unset: unset,
        },
      );
      return result.modifiedCount === 1 ? nextVersion : null;
    }

    const users = (await getServerRepositories()).get("users");
    const current = await users.findById(user.id);
    if (!current || (current.authVersion ?? 0) !== expectedVersion) return null;
    await users.update(user.id, {
      password: undefined,
      passwordHash,
      authVersion: nextVersion,
      mustChangePassword: !!temporary,
      temporaryPasswordExpiresAt: temporary?.expiresAt,
      temporaryPasswordCiphertext: temporary?.encryptedPassword,
      temporaryPassword: undefined,
      passwordResetRequestedAt: undefined,
    });
    return nextVersion;
  });
}

export async function createServerSession(
  userId: string,
  institutionId?: string,
  impersonatorId?: string,
  authVersion = 0,
  impersonatorAuthVersion = 0,
) {
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const session: StoredSession = {
    tokenHash: tokenDigest(token),
    userId,
    institutionId,
    impersonatorId,
    authVersion,
    impersonatorAuthVersion,
    createdAt: now,
    expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
  };
  const collection = await mongoSessionCollection();
  if (collection) await collection.insertOne(session as unknown as Document);
  else globalStore().__campuslySessions!.set(session.tokenHash, session);
  return token;
}

async function findSession(token: string) {
  const digest = tokenDigest(token);
  const collection = await mongoSessionCollection();
  const session = collection
    ? ((await collection.findOne({ tokenHash: digest, expiresAt: { $gt: new Date() } })) as unknown as StoredSession | null)
    : (globalStore().__campuslySessions!.get(digest) ?? null);
  if (session && session.expiresAt.getTime() <= Date.now()) {
    await deleteServerSession(token);
    return null;
  }
  return session;
}

export async function deleteServerSession(token: string) {
  const digest = tokenDigest(token);
  const collection = await mongoSessionCollection();
  if (collection) await collection.deleteOne({ tokenHash: digest });
  else globalStore().__campuslySessions!.delete(digest);
}

export async function deleteSessionsForUser(userId: string) {
  const collection = await mongoSessionCollection();
  if (collection) await collection.deleteMany({ $or: [{ userId }, { impersonatorId: userId }] });
  else {
    for (const [digest, session] of globalStore().__campuslySessions!) {
      if (session.userId === userId || session.impersonatorId === userId) globalStore().__campuslySessions!.delete(digest);
    }
  }
}

function readCookie(request: Request, name: string) {
  const cookieHeader = request.headers.get("cookie") ?? "";
  for (const pair of cookieHeader.split(";")) {
    const separator = pair.indexOf("=");
    if (separator < 0 || pair.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(pair.slice(separator + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

export async function getAuthContext(request: Request): Promise<AuthContext | null> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token || token.length > 256) return null;
  const session = await findSession(token);
  if (!session) return null;

  const repos = await getServerRepositories();
  const user = await repos.get("users").findById(session.userId);
  const institution = session.institutionId ? await repos.get("institutions").findById(session.institutionId) : null;
  const impersonator = session.impersonatorId ? await repos.get("users").findById(session.impersonatorId) : null;

  const validUser = user && user.status === "active" && !isTemporaryPasswordExpired(user) && user.institutionId === session.institutionId &&
    (user.authVersion ?? 0) === (session.authVersion ?? 0);
  const validInstitution = session.institutionId ? isInstitutionAccessible(institution) : user?.role === "super_admin";
  const validImpersonation = session.impersonatorId
    ? impersonator?.status === "active" && impersonator.role === "super_admin" && user?.role === "admin" &&
      (impersonator.authVersion ?? 0) === (session.impersonatorAuthVersion ?? 0)
    : !impersonator;
  if (!validUser || !validInstitution || !validImpersonation) {
    await deleteServerSession(token);
    return null;
  }

  return { user, institution, impersonator, sessionToken: token };
}

export function authCookie(token: string, secure = process.env.NODE_ENV === "production") {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    `Max-Age=${SESSION_TTL_SECONDS}`,
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearAuthCookie(secure = process.env.NODE_ENV === "production") {
  return `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

export function sameOriginRequest(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  if (process.env.NODE_ENV === "production") return trustedOrigins().includes(origin);
  try {
    return origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export function sessionCookieName() {
  return SESSION_COOKIE;
}

export function publicUser<T extends User>(user: T) {
  const { password: _password, passwordHash: _passwordHash, authVersion: _authVersion, temporaryPasswordCiphertext: _temporaryCiphertext, temporaryPassword: _temporaryPassword, ...safe } = user;
  void _password;
  void _passwordHash;
  void _authVersion;
  void _temporaryCiphertext;
  void _temporaryPassword;
  return safe;
}
