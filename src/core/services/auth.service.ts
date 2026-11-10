import type { Institution, Role, User } from "../domain/types";
import { AuthError, ForbiddenError } from "../domain/errors";
import type { IRepository } from "../repositories/repository";
import type { KeyValueStore } from "../infrastructure/key-value-store";
import type { EventBus } from "../infrastructure/event-bus";
import type { TenantContext } from "./tenant-context";

export interface Session {
  userId: string;
  institutionId?: string;
  /** Set when a platform owner opens an institution workspace. */
  impersonatorId?: string;
  issuedAt: string;
}

export type PublicUser = Omit<User, "password" | "passwordHash" | "temporaryPassword" | "temporaryPasswordCiphertext">;

export interface SessionState {
  user: PublicUser;
  institution: Institution | null;
  impersonator: PublicUser | null;
}

const SESSION_KEY = "lms:session";

export function toPublicUser(user: User): PublicUser {
  const { password: _pw, passwordHash: _hash, temporaryPassword: _temporary, temporaryPasswordCiphertext: _ciphertext, ...rest } = user;
  void _pw;
  void _hash;
  void _temporary;
  void _ciphertext;
  return rest;
}

/**
 * Authentication supports the local demo store and the server-authenticated
 * API driver. API sessions are held in an HttpOnly cookie and are never copied
 * into browser storage.
 */
export class AuthService {
  constructor(
    private readonly users: IRepository<User>,
    private readonly institutions: IRepository<Institution>,
    private readonly store: KeyValueStore,
    private readonly tenant: TenantContext,
    private readonly events: EventBus,
    private readonly remoteApi = false,
  ) {}

  private async apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetch(path, {
      ...init,
      credentials: "same-origin",
      cache: "no-store",
      headers: { "content-type": "application/json", ...init?.headers },
    });
    const body = await response.json().catch(() => ({})) as { error?: string };
    if (!response.ok) throw new Error(body.error ?? `Request failed (${response.status})`);
    return body as T;
  }

  private readSession(): Session | null {
    const raw = this.store.get(SESSION_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as Session;
    } catch {
      return null;
    }
  }

  private writeSession(session: Session | null) {
    if (session) this.store.set(SESSION_KEY, JSON.stringify(session));
    else this.store.remove(SESSION_KEY);
    this.tenant.set(session?.institutionId);
    this.events.emit({ collection: "session", type: "changed" });
  }

  private isCurrentSession(session: Session) {
    const current = this.readSession();
    return current?.userId === session.userId &&
      current.institutionId === session.institutionId &&
      current.impersonatorId === session.impersonatorId &&
      current.issuedAt === session.issuedAt;
  }

  async login(email: string, password: string): Promise<SessionState> {
    if (this.remoteApi) {
      const session = await this.apiRequest<SessionState>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
      this.tenant.set(session.institution?.id);
      this.events.emit({ collection: "session", type: "changed" });
      return session;
    }
    const user = await this.users.findOne({ email: email.trim().toLowerCase() });
    if (!user || user.password !== password) throw new AuthError("Incorrect email or password");
    if (user.status !== "active") throw new AuthError("This account is inactive. Contact your administrator.");
    if (user.mustChangePassword && (!user.temporaryPasswordExpiresAt || Date.parse(user.temporaryPasswordExpiresAt) <= Date.now())) {
      throw new AuthError("This temporary password has expired. Ask your administrator for a new one.");
    }
    if (user.institutionId) {
      const inst = await this.institutions.findById(user.institutionId);
      if (!inst) throw new AuthError("Institution not found");
      if (inst.status === "suspended") throw new AuthError(`${inst.name} is currently suspended. Contact support.`);
    }
    this.writeSession({ userId: user.id, institutionId: user.institutionId, issuedAt: new Date().toISOString() });
    return (await this.current())!;
  }

  logout(): void | Promise<void> {
    if (this.remoteApi) {
      this.tenant.set(null);
      this.events.emit({ collection: "session", type: "changed" });
      return this.apiRequest<{ ok: true }>("/api/auth/logout", { method: "POST", body: "{}" }).then(() => undefined);
    }
    this.writeSession(null);
  }

  /** Resolve the persisted session (also primes the tenant context). */
  async current(): Promise<SessionState | null> {
    if (this.remoteApi) {
      const result = await this.apiRequest<{ session: SessionState | null }>("/api/auth/session");
      this.tenant.set(result.session?.institution?.id);
      return result.session;
    }
    const session = this.readSession();
    if (!session) {
      this.tenant.set(null);
      return null;
    }
    const user = await this.users.findById(session.userId);
    // Session changes can happen while repository reads are in flight (for
    // example, login or impersonation can overlap a provider refresh). Resolve
    // the latest session instead of applying stale auth state to the tenant.
    if (!this.isCurrentSession(session)) return this.current();
    if (!user) {
      this.writeSession(null);
      return null;
    }
    if (user.mustChangePassword && (!user.temporaryPasswordExpiresAt || Date.parse(user.temporaryPasswordExpiresAt) <= Date.now())) {
      this.writeSession(null);
      return null;
    }
    if (user.status !== "active" || user.institutionId !== session.institutionId) {
      this.writeSession(null);
      return null;
    }
    const institution = session.institutionId ? await this.institutions.findById(session.institutionId) : null;
    if (!this.isCurrentSession(session)) return this.current();
    if ((session.institutionId && (!institution || institution.status === "suspended")) || (!session.institutionId && user.role !== "super_admin")) {
      this.writeSession(null);
      return null;
    }
    const impersonator = session.impersonatorId ? await this.users.findById(session.impersonatorId) : null;
    if (!this.isCurrentSession(session)) return this.current();
    this.tenant.set(session.institutionId);
    return { user: toPublicUser(user), institution, impersonator: impersonator ? toPublicUser(impersonator) : null };
  }

  /** Platform owner → open an institution workspace as its administrator. */
  async impersonate(institutionId: string) {
    if (this.remoteApi) {
      await this.apiRequest<{ ok: true }>("/api/auth/impersonate", { method: "POST", body: JSON.stringify({ institutionId }) });
      await this.current();
      this.events.emit({ collection: "session", type: "changed" });
      return;
    }
    const session = this.readSession();
    const actor = session && (await this.users.findById(session.userId));
    if (!actor || actor.role !== "super_admin") throw new ForbiddenError("Only platform owners can open institution workspaces");
    const institution = await this.institutions.findById(institutionId);
    if (!institution || institution.status === "suspended") throw new ForbiddenError("This institution is unavailable");
    const admin = await this.users.findOne({ institutionId, role: "admin", status: "active" });
    if (!admin) throw new ForbiddenError("This institution has no administrator yet");
    this.writeSession({ userId: admin.id, institutionId, impersonatorId: actor.id, issuedAt: new Date().toISOString() });
  }

  async stopImpersonating() {
    if (this.remoteApi) {
      await this.apiRequest<{ ok: true }>("/api/auth/stop-impersonating", { method: "POST", body: "{}" });
      await this.current();
      this.events.emit({ collection: "session", type: "changed" });
      return;
    }
    const session = this.readSession();
    if (!session?.impersonatorId) return;
    this.writeSession({ userId: session.impersonatorId, issuedAt: new Date().toISOString() });
  }

  async changePassword(currentPassword: string, newPassword: string) {
    if (this.remoteApi) {
      const result = await this.apiRequest<{ ok: true }>("/api/auth/password", { method: "POST", body: JSON.stringify({ currentPassword, newPassword }) });
      this.events.emit({ collection: "session", type: "changed" });
      return result;
    }
    const current = await this.current();
    const user = current && await this.users.findById(current.user.id);
    if (!user || user.password !== currentPassword) throw new AuthError("Current password is incorrect");
    await this.users.update(user.id, {
      password: newPassword,
      passwordHash: undefined,
      mustChangePassword: false,
      temporaryPasswordExpiresAt: undefined,
      temporaryPassword: undefined,
      temporaryPasswordCiphertext: undefined,
      passwordResetRequestedAt: undefined,
    });
    this.events.emit({ collection: "users", type: "changed", id: user.id });
    return { ok: true as const };
  }

  async getTemporaryPassword(userId: string) {
    if (this.remoteApi) {
      return this.apiRequest<{ password: string | null; temporaryPasswordExpiresAt: string | null }>(
        `/api/auth/admin/temporary-password?userId=${encodeURIComponent(userId)}`,
      );
    }
    const current = await this.current();
    if (!current || current.impersonator || current.user.mustChangePassword || !["admin", "super_admin"].includes(current.user.role) || (current.user.role === "admin" && !current.institution?.id)) {
      throw new ForbiddenError("Only an institution or platform administrator can view temporary passwords");
    }
    const target = await this.users.findById(userId);
    const inScope = !!target && (current.user.role === "super_admin"
      ? target.role === "admin" && !!target.institutionId
      : target.institutionId === current.institution?.id && target.role !== "super_admin");
    if (!target || !inScope) {
      throw new ForbiddenError("This person is outside your institution");
    }
    const expiry = target.temporaryPasswordExpiresAt ? Date.parse(target.temporaryPasswordExpiresAt) : Number.NaN;
    if (target.mustChangePassword && (!Number.isFinite(expiry) || expiry <= Date.now()) && (target.temporaryPassword || target.temporaryPasswordCiphertext)) {
      await this.users.update(target.id, { temporaryPassword: undefined, temporaryPasswordCiphertext: undefined });
    }
    if (target.status !== "active" || !target.mustChangePassword || !Number.isFinite(expiry) || expiry <= Date.now()) {
      return { password: null, temporaryPasswordExpiresAt: target.temporaryPasswordExpiresAt ?? null };
    }
    return { password: target.temporaryPassword ?? null, temporaryPasswordExpiresAt: target.temporaryPasswordExpiresAt ?? null };
  }

  async requestPasswordReset(email: string) {
    const normalizedEmail = email.trim().toLowerCase();
    if (this.remoteApi) {
      await this.apiRequest<{ ok: true }>("/api/auth/password-reset-request", {
        method: "POST",
        body: JSON.stringify({ email: normalizedEmail }),
      });
      return { ok: true as const };
    }
    const user = await this.users.findOne({ email: normalizedEmail });
    if (user && user.status === "active" && (user.role === "super_admin" || !!user.institutionId)) {
      await this.users.update(user.id, { passwordResetRequestedAt: new Date().toISOString() });
      this.events.emit({ collection: "users", type: "changed", id: user.id });
    }
    return { ok: true as const };
  }

  static homeFor(role: Role) {
    return role === "super_admin" ? "/platform" : "/app";
  }

  static passwordSetupFor(role: Role) {
    return role === "super_admin" ? "/platform/profile" : "/app/profile";
  }
}
