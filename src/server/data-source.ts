import "server-only";
import { COLLECTIONS, type CollectionName } from "@/core/domain/types";
import { InMemoryStore } from "@/core/infrastructure/key-value-store";
import { KeyValueRepositoryFactory } from "@/core/repositories/key-value-repository";
import type { RepositoryFactory } from "@/core/repositories/repository";
import { DemoSeeder } from "@/core/seed/demo-seeder";
import { runMigrations } from "@/core/seed/migrations";

/**
 * Server-side composition root for the REST API.
 *
 * Today it uses an in-memory store (data resets when the server restarts).
 * To move to a real database implement `RepositoryFactory` with Prisma /
 * Drizzle / Mongo (e.g. `new PrismaRepositoryFactory(prisma)`) and return it
 * here — route handlers, services and UI stay untouched.
 */
const globalRef = globalThis as unknown as { __lmsRepos?: Promise<RepositoryFactory> };

export function getServerRepositories(): Promise<RepositoryFactory> {
  globalRef.__lmsRepos ??= (async () => {
    const repos = new KeyValueRepositoryFactory(new InMemoryStore(), "memory");
    const seeder = new DemoSeeder(repos);
    if (await seeder.isEmpty()) await seeder.run();
    await runMigrations(repos);
    return repos;
  })();
  return globalRef.__lmsRepos;
}

export function isCollection(name: string): name is CollectionName {
  return (COLLECTIONS as string[]).includes(name);
}

/** The demo API has no server-side auth yet, so it is opt-in. */
export function apiEnabled() {
  return process.env.NEXT_PUBLIC_DATA_DRIVER === "api" || process.env.ENABLE_DEMO_API === "true";
}

export function errorResponse(e: unknown) {
  const err = e as { message?: string; code?: string };
  const status = err.code === "NOT_FOUND" ? 404 : err.code === "VALIDATION" ? 422 : 500;
  return Response.json({ error: err.message ?? "Server error", code: err.code }, { status });
}
