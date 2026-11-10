import "server-only";
import { COLLECTIONS, type CollectionName } from "@/core/domain/types";
import { DomainError } from "@/core/domain/errors";
import { InMemoryStore } from "@/core/infrastructure/key-value-store";
import { KeyValueRepositoryFactory } from "@/core/repositories/key-value-repository";
import type { RepositoryFactory } from "@/core/repositories/repository";
import { DemoSeeder } from "@/core/seed/demo-seeder";
import { runMigrations } from "@/core/seed/migrations";
import { cleanupExpiredDemoOrganizations } from "@/core/services/demo-organization.service";
import { getMongoClient, getMongoDatabase } from "@/server/mongodb";
import { MongoRepositoryFactory } from "@/server/mongodb-repository";

/**
 * Server-side composition root for the REST API.
 *
 * MongoDB is used when MONGODB_URI is configured. The in-memory store remains
 * available for tests and for running the demo without database credentials.
 */
const globalRef = globalThis as unknown as { __lmsRepos?: Promise<RepositoryFactory>; __lmsLastDemoCleanupAt?: number };

export function getServerRepositories(): Promise<RepositoryFactory> {
  globalRef.__lmsRepos ??= (async () => {
    const repos = process.env.MONGODB_URI
      ? new MongoRepositoryFactory(await getMongoDatabase(), await getMongoClient())
      : new KeyValueRepositoryFactory(new InMemoryStore(), "memory");
    const seeder = new DemoSeeder(repos);
    // Built-in quick-access accounts are seeded into each browser's isolated
    // demo store. Seed the shared database only when explicitly requested.
    const seedDemo = process.env.NODE_ENV !== "production" && process.env.MONGODB_SEED_DEMO === "true";
    if (seedDemo && await seeder.isEmpty()) await seeder.run();
    await runMigrations(repos);
    return repos;
  })();
  return globalRef.__lmsRepos.then(async (repos) => {
    // MongoDB's TTL indexes do the background deletion; this also handles
    // expired data when the API is using its in-memory fallback.
    if (!globalRef.__lmsLastDemoCleanupAt || Date.now() - globalRef.__lmsLastDemoCleanupAt > 60_000) {
      globalRef.__lmsLastDemoCleanupAt = Date.now();
      await cleanupExpiredDemoOrganizations(repos);
    }
    return repos;
  });
}

export function isCollection(name: string): name is CollectionName {
  return (COLLECTIONS as string[]).includes(name);
}

export function apiEnabled() {
  if (process.env.NODE_ENV !== "production") return process.env.NEXT_PUBLIC_DATA_DRIVER === "api";
  const appOrigin = process.env.APP_ORIGIN;
  let validHttpsOrigin = false;
  try {
    const parsed = new URL(appOrigin ?? "");
    validHttpsOrigin = parsed.protocol === "https:" && parsed.origin === appOrigin;
  } catch {
    validHttpsOrigin = false;
  }
  return process.env.NEXT_PUBLIC_DATA_DRIVER === "api" &&
    !!process.env.MONGODB_URI &&
    !!process.env.MONGODB_DATABASE &&
    validHttpsOrigin;
}

/** Public demo provisioning stays available only in development. */
export function demoApiEnabled() {
  return process.env.NODE_ENV !== "production" && apiEnabled();
}

export function errorResponse(e: unknown) {
  if (e && typeof e === "object" && "code" in e && (e as { code?: unknown }).code === 11000) {
    return Response.json({ error: "A record with these unique details already exists", code: "CONFLICT" }, { status: 409 });
  }
  if (!(e instanceof DomainError)) {
    return Response.json({ error: "An unexpected server error occurred.", code: "INTERNAL" }, { status: 500 });
  }
  const status = e.code === "NOT_FOUND" ? 404 : e.code === "VALIDATION" ? 422 : e.code === "FORBIDDEN" ? 403 : e.code === "AUTH" ? 401 : 400;
  return Response.json({ error: e.message, code: e.code }, { status });
}
