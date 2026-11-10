import "server-only";

import { createHash } from "node:crypto";
import type { Db, Document } from "mongodb";
import { getMongoDatabase } from "@/server/mongodb";

type Bucket = { count: number; resetAt: number };
type GlobalRateLimit = typeof globalThis & {
  __campuslyRateLimits?: Map<string, Bucket>;
  __campuslyRateLimitIndexes?: Promise<void>;
};

function globalStore() {
  const target = globalThis as GlobalRateLimit;
  target.__campuslyRateLimits ??= new Map();
  return target;
}

async function collection() {
  if (!process.env.MONGODB_URI) return null;
  const db: Db = await getMongoDatabase();
  const target = globalStore();
  target.__campuslyRateLimitIndexes ??= Promise.all([
    db.collection("auth_rate_limits").createIndex({ key: 1 }, { unique: true, name: "rate_limit_key_unique" }),
    db.collection("auth_rate_limits").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: "rate_limit_expiry_ttl" }),
  ]).then(() => undefined);
  await target.__campuslyRateLimitIndexes;
  return db.collection("auth_rate_limits");
}

/** Atomic fixed-window counter shared between production app instances. */
export async function consumeRateLimit(key: string, maximum: number, windowMs: number) {
  const digest = createHash("sha256").update(key).digest("hex");
  const now = new Date();
  const resetAt = new Date(now.getTime() + windowMs);
  const buckets = await collection();
  if (!buckets) {
    const memory = globalStore().__campuslyRateLimits!;
    const bucket = memory.get(digest);
    const current = !bucket || bucket.resetAt <= now.getTime()
      ? { count: 1, resetAt: resetAt.getTime() }
      : { count: bucket.count + 1, resetAt: bucket.resetAt };
    memory.set(digest, current);
    return current.count <= maximum;
  }

  const keepWindow = { $gt: ["$resetAt", now] };
  try {
    await buckets.updateOne(
      { key: digest },
      [{ $set: {
        count: { $cond: [keepWindow, { $add: [{ $ifNull: ["$count", 0] }, 1] }, 1] },
        resetAt: { $cond: [keepWindow, "$resetAt", resetAt] },
        expiresAt: { $cond: [keepWindow, "$expiresAt", resetAt] },
      } }],
      { upsert: true },
    );
  } catch (error) {
    // A simultaneous first request can race to create this bucket. Retry as an update.
    if ((error as { code?: number })?.code !== 11000) throw error;
    await buckets.updateOne(
      { key: digest },
      [{ $set: {
        count: { $cond: [keepWindow, { $add: [{ $ifNull: ["$count", 0] }, 1] }, 1] },
        resetAt: { $cond: [keepWindow, "$resetAt", resetAt] },
        expiresAt: { $cond: [keepWindow, "$expiresAt", resetAt] },
      } }],
    );
  }
  const bucket = await buckets.findOne({ key: digest }) as (Document & { count?: number }) | null;
  return (bucket?.count ?? maximum + 1) <= maximum;
}

/** Client address supplied by the configured trusted proxy. */
export function rateLimitAddress(request: Request) {
  const forwardedFor = request.headers.get("x-forwarded-for")?.split(",").map((value) => value.trim()).filter(Boolean);
  return request.headers.get("cf-connecting-ip")?.trim() || request.headers.get("x-real-ip")?.trim() || forwardedFor?.at(-1) || null;
}

export function loginRateLimitKeys(email: string, address: string) {
  return {
    email: `login:email:${email}:address:${address}`,
    address: `login:address:${address}`,
  };
}

export function bootstrapRateLimitKey(address: string) {
  return `bootstrap:first-platform-admin:${address}`;
}
