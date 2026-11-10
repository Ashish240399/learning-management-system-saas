import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  users: new Map<string, Record<string, unknown>>(),
  institutions: new Map<string, Record<string, unknown>>(),
  update: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/data-source", () => ({
  getServerRepositories: async () => ({
    get: (collection: string) => ({
      findById: async (id: string) => (collection === "users" ? state.users : state.institutions).get(id) ?? null,
      update: state.update,
    }),
  }),
}));
vi.mock("@/server/mongodb", () => ({ getMongoDatabase: vi.fn() }));

import { createServerSession, getAuthContext, replaceUserPassword, sessionCookieName, upgradeLegacyPassword } from "@/server/auth-security";
import type { User } from "@/core/domain/types";

function requestWithSession(token: string) {
  return new Request("http://localhost/api/auth/session", {
    headers: { cookie: `${sessionCookieName()}=${encodeURIComponent(token)}` },
  });
}

describe("server credential versioning", () => {
  beforeEach(() => {
    vi.stubEnv("MONGODB_URI", "");
    state.users.clear();
    state.institutions.clear();
    state.update.mockReset();
    state.update.mockImplementation(async (id: string, patch: Record<string, unknown>) => {
      const current = state.users.get(id);
      if (!current) throw new Error("missing user");
      const next = { ...current, ...patch };
      if (patch.password === undefined) delete next.password;
      state.users.set(id, next);
      return next;
    });
  });

  afterEach(() => vi.unstubAllEnvs());

  it("rejects sessions issued with a credential version that has since changed", async () => {
    const user = { id: "root", name: "Owner", email: "owner@test.edu", role: "super_admin", status: "active", authVersion: 1 };
    state.users.set(user.id, user);
    const staleToken = await createServerSession(user.id, undefined, undefined, 0);

    await expect(getAuthContext(requestWithSession(staleToken))).resolves.toBeNull();
  });

  it("rejects an impersonation session after the platform owner's credentials change", async () => {
    state.users.set("admin", { id: "admin", name: "Admin", email: "admin@test.edu", role: "admin", status: "active", institutionId: "school", authVersion: 0 });
    state.users.set("root", { id: "root", name: "Owner", email: "owner@test.edu", role: "super_admin", status: "active", authVersion: 1 });
    state.institutions.set("school", { id: "school", name: "School", status: "active" });
    const staleToken = await createServerSession("admin", "school", "root", 0, 0);

    await expect(getAuthContext(requestWithSession(staleToken))).resolves.toBeNull();
  });

  it("does not let legacy-password migration overwrite a newer credential", async () => {
    const staleUser = { id: "user-1", name: "User", email: "user@test.edu", role: "admin", status: "active", password: "old-password", authVersion: 0 } as User;
    state.users.set(staleUser.id, { ...staleUser, password: undefined, passwordHash: "new-password-hash", authVersion: 1 });

    await expect(upgradeLegacyPassword(staleUser, "old-password-hash")).resolves.toBe(false);
    expect(state.update).not.toHaveBeenCalled();
    await expect(replaceUserPassword(staleUser, "another-hash")).resolves.toBeNull();
  });

  it("migrates an unchanged legacy password and removes the plaintext value", async () => {
    const legacyUser = { id: "user-2", name: "User", email: "user2@test.edu", role: "admin", status: "active", password: "legacy-password", authVersion: 0 } as User;
    state.users.set(legacyUser.id, { ...legacyUser });

    await expect(upgradeLegacyPassword(legacyUser, "scrypt-hash")).resolves.toBe(true);
    expect(state.users.get(legacyUser.id)).toMatchObject({ passwordHash: "scrypt-hash", authVersion: 0 });
    expect(state.users.get(legacyUser.id)).not.toHaveProperty("password");
  });
});
