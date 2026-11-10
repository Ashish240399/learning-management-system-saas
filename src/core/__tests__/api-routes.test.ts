import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  enabled: false,
  getServerRepositories: vi.fn(),
}));

vi.mock("@/server/data-source", () => ({
  apiEnabled: () => state.enabled,
  errorResponse: (error: unknown) => Response.json({ error: String(error) }, { status: 500 }),
  getServerRepositories: state.getServerRepositories,
  isCollection: (name: string) => name === "users" || name === "classes",
}));

vi.mock("server-only", () => ({}));

import { GET as listGet, POST as listPost, DELETE as listDelete } from "../../app/api/v1/[collection]/route";
import { GET as itemGet, PATCH as itemPatch, DELETE as itemDelete } from "../../app/api/v1/[collection]/[id]/route";

describe("demo API exposure gate", () => {
  beforeEach(() => {
    state.enabled = false;
    state.getServerRepositories.mockReset();
  });

  it("keeps collection reads and writes unavailable until explicitly enabled", async () => {
    const collectionContext = { params: Promise.resolve({ collection: "users" }) } as RouteContext<"/api/v1/[collection]">;
    const itemContext = { params: Promise.resolve({ collection: "users", id: "user-1" }) } as RouteContext<"/api/v1/[collection]/[id]">;
    const responses = await Promise.all([
      listGet(new Request("http://localhost/api/v1/users"), collectionContext),
      listPost(new Request("http://localhost/api/v1/users", { method: "POST", body: "{}" }), collectionContext),
      listDelete(new Request("http://localhost/api/v1/users", { method: "DELETE" }), collectionContext),
      itemGet(new Request("http://localhost/api/v1/users/user-1"), itemContext),
      itemPatch(new Request("http://localhost/api/v1/users/user-1", { method: "PATCH", body: "{}" }), itemContext),
      itemDelete(new Request("http://localhost/api/v1/users/user-1", { method: "DELETE" }), itemContext),
    ]);

    expect(responses.map((r) => r.status)).toEqual([404, 404, 404, 404, 404, 404]);
    expect(state.getServerRepositories).not.toHaveBeenCalled();
  });

  it("does not expose unrecognized collection names even when the demo API is enabled", async () => {
    state.enabled = true;
    const response = await listGet(
      new Request("http://localhost/api/v1/unknown"),
      { params: Promise.resolve({ collection: "unknown" }) } as RouteContext<"/api/v1/[collection]">,
    );
    expect(response.status).toBe(404);
    expect(state.getServerRepositories).not.toHaveBeenCalled();
  });
});
