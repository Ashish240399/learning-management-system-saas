import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { listAuthorized } from "@/server/api-security";
import type { AuthContext } from "@/server/auth-security";
import type { RepositoryFactory } from "@/core/repositories/repository";

describe("authorized API listing", () => {
  it("caps collection reads when the request has no explicit query", async () => {
    const records = Array.from({ length: 501 }, (_, index) => ({
      id: `institution-${index}`,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    }));
    const findAll = vi.fn(async (query?: { limit?: number }) => records.slice(0, query?.limit));
    const repos = {
      get: () => ({ findAll }),
    } as unknown as RepositoryFactory;
    const auth = {
      user: { id: "root", role: "super_admin" },
      institution: null,
      impersonator: null,
    } as AuthContext;

    const result = await listAuthorized(auth, "institutions", "https://example.test/api/v1/institutions", repos);

    expect(findAll).toHaveBeenCalledWith({ where: {}, orderBy: undefined, limit: 10, offset: 0 });
    expect(result).toHaveLength(10);
  });

  it("rejects a zero limit that MongoDB would treat as unbounded", async () => {
    const findAll = vi.fn(async () => []);
    const repos = {
      get: () => ({ findAll }),
    } as unknown as RepositoryFactory;
    const auth = {
      user: { id: "root", role: "super_admin" },
      institution: null,
      impersonator: null,
    } as AuthContext;
    const url = new URL("https://example.test/api/v1/institutions");
    url.searchParams.set("q", JSON.stringify({ limit: 0 }));

    await expect(listAuthorized(auth, "institutions", url.toString(), repos)).rejects.toThrow("Invalid query paging");
    expect(findAll).not.toHaveBeenCalled();
  });
});
