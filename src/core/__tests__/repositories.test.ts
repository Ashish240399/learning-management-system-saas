import { beforeEach, describe, expect, it } from "vitest";
import { InMemoryStore } from "../infrastructure/key-value-store";
import { KeyValueRepository, KeyValueRepositoryFactory } from "../repositories/key-value-repository";
import { applyQuery } from "../repositories/repository";

describe("repository query semantics", () => {
  const rows = [
    { id: "a", name: "Beta", rank: 2, optional: undefined },
    { id: "b", name: "Alpha", rank: 1, optional: null },
    { id: "c", name: "Gamma", rank: 3, optional: "x" },
  ];

  it("supports equality, IN filters, and ignores undefined filters", () => {
    expect(applyQuery(rows, { where: { rank: [1, 3], optional: undefined } }).map((r) => r.id)).toEqual(["b", "c"]);
    expect(applyQuery(rows, { where: { rank: [] } })).toEqual([]);
  });

  it("matches IN filters against elements of array-valued fields", () => {
    const parents = [
      { id: "p1", childIds: ["student-1", "student-2"] },
      { id: "p2", childIds: ["student-3"] },
    ];
    expect(applyQuery(parents, { where: { childIds: ["student-2"] } }).map((parent) => parent.id)).toEqual(["p1"]);
  });

  it("sorts both directions and applies offset and limit after sorting", () => {
    expect(applyQuery(rows, { orderBy: { field: "name" }, offset: 1, limit: 1 }).map((r) => r.name)).toEqual(["Beta"]);
    expect(applyQuery(rows, { orderBy: { field: "rank", direction: "desc" }, limit: 2 }).map((r) => r.rank)).toEqual([3, 2]);
  });
});

describe("key-value repository", () => {
  let store: InMemoryStore;
  let repo: KeyValueRepository<{ id: string; createdAt: string; updatedAt: string; value: number }>;

  beforeEach(() => {
    store = new InMemoryStore();
    repo = new KeyValueRepository("classes", store);
  });

  it("generates timestamps and returns detached values", async () => {
    const created = await repo.create({ value: 1 });
    expect(created.id).toBeTruthy();
    expect(Number.isNaN(Date.parse(created.createdAt))).toBe(false);
    expect(created.updatedAt).toBe(created.createdAt);

    created.value = 9;
    expect((await repo.findById(created.id))?.value).toBe(1);
    const listed = await repo.findAll();
    listed[0].value = 12;
    expect((await repo.findById(created.id))?.value).toBe(1);
  });

  it("preserves identity on update and rejects updates to unknown ids", async () => {
    const created = await repo.create({ id: "stable", value: 1 });
    const updated = await repo.update(created.id, { id: "ignored", value: 2 } as never);
    expect(updated.id).toBe("stable");
    expect(updated.value).toBe(2);
    expect(Date.parse(updated.updatedAt)).toBeGreaterThanOrEqual(Date.parse(created.updatedAt));
    await expect(repo.update("missing", { value: 2 })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("supports compare-and-set updates, atomic increments, and natural-key upserts", async () => {
    const created = await repo.create({ id: "cas", value: 1 });
    const first = await repo.updateIf(created.id, { value: 1 }, { value: 2 });
    const stale = await repo.updateIf(created.id, { value: 1 }, { value: 3 });
    expect(first?.value).toBe(2);
    expect(stale).toBeNull();
    expect((await repo.increment(created.id, "value", 4))?.value).toBe(6);

    const record = await repo.upsertBy({ id: "natural" }, { id: "natural", value: 5 }, { value: 6 });
    const updated = await repo.upsertBy({ id: "natural" }, { id: "natural", value: 5 }, { value: 7 });
    expect(updated.id).toBe(record.id);
    expect(updated.value).toBe(7);
  });

  it("bulk upserts once per natural key", async () => {
    await repo.bulkUpsertBy(["id"], [{ id: "a", value: 1 }, { id: "b", value: 2 }]);
    await repo.bulkUpsertBy(["id"], [{ id: "a", value: 3 }, { id: "b", value: 4 }]);
    expect(await repo.count()).toBe(2);
    expect((await repo.findAll()).map((record) => record.value).sort()).toEqual([3, 4]);
  });

  it("deletes only matching records and reports the exact count", async () => {
    await repo.createMany([{ id: "one", value: 1 }, { id: "two", value: 2 }, { id: "three", value: 1 }]);
    expect(await repo.deleteWhere({ value: 1 })).toBe(2);
    expect((await repo.findAll()).map((r) => r.id)).toEqual(["two"]);
    expect(await repo.deleteWhere({ value: 4 })).toBe(0);
  });

  it("recovers from malformed stored JSON and can invalidate stale cached data", async () => {
    store.set("lms:v1:classes", "not-json");
    expect(await repo.findAll()).toEqual([]);
    await repo.create({ id: "local", value: 1 });
    store.set("lms:v1:classes", JSON.stringify([{ id: "external", createdAt: "x", updatedAt: "x", value: 2 }]));
    repo.invalidate();
    expect((await repo.findAll()).map((r) => r.id)).toEqual(["external"]);
  });

  it("factory clear removes only this app's prefixed keys", async () => {
    const factory = new KeyValueRepositoryFactory(store, "memory");
    await factory.get("classes").create({ id: "class-1", institutionId: "school-1", name: "Grade 1", section: "A", grade: 1, capacity: 10 });
    store.set("other-app:data", "keep");
    factory.clear();
    expect(await factory.get("classes").count()).toBe(0);
    expect(store.get("other-app:data")).toBe("keep");
  });
});
