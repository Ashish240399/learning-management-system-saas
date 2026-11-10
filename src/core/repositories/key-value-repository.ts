import type { BaseRecord, CollectionMap, CollectionName, CreateInput, ID, UpdateInput } from "../domain/types";
import { NotFoundError } from "../domain/errors";
import type { KeyValueStore } from "../infrastructure/key-value-store";
import { generateId } from "../infrastructure/id";
import { applyQuery, type IRepository, type Query, type RepositoryFactory } from "./repository";

const PREFIX = "lms:v1:";

/**
 * Repository that persists a whole collection as one JSON document inside a
 * `KeyValueStore`. Backed by `localStorage` in the browser for the demo and by
 * an in-memory map on the server / in tests.
 */
export class KeyValueRepository<T extends BaseRecord> implements IRepository<T> {
  private cache: T[] | null = null;

  constructor(
    public readonly collection: CollectionName,
    private readonly store: KeyValueStore,
  ) {}

  private get key() {
    return `${PREFIX}${this.collection}`;
  }

  protected read(): T[] {
    if (this.cache) return this.cache;
    const raw = this.store.get(this.key);
    try {
      this.cache = raw ? (JSON.parse(raw) as T[]) : [];
    } catch {
      this.cache = [];
    }
    return this.cache;
  }

  protected write(items: T[]) {
    this.cache = items;
    this.store.set(this.key, JSON.stringify(items));
  }

  /** Drop the in-memory cache, e.g. when another browser tab changed storage. */
  invalidate() {
    this.cache = null;
  }

  async findAll(query?: Query<T>) {
    return structuredClone(applyQuery(this.read(), query));
  }

  async findById(id: ID) {
    const found = this.read().find((i) => i.id === id);
    return found ? structuredClone(found) : null;
  }

  async findOne(where: Query<T>["where"]) {
    const [found] = applyQuery(this.read(), { where, limit: 1 });
    return found ? structuredClone(found) : null;
  }

  async count(where?: Query<T>["where"]) {
    return applyQuery(this.read(), { where }).length;
  }

  private build(input: CreateInput<T>): T {
    const now = new Date().toISOString();
    return { ...input, id: input.id ?? generateId(), createdAt: now, updatedAt: now } as unknown as T;
  }

  async create(input: CreateInput<T>) {
    const record = this.build(input);
    this.write([...this.read(), record]);
    return structuredClone(record);
  }

  async createMany(inputs: CreateInput<T>[]) {
    const records = inputs.map((i) => this.build(i));
    this.write([...this.read(), ...records]);
    return structuredClone(records);
  }

  async update(id: ID, patch: UpdateInput<T>) {
    const items = this.read();
    const idx = items.findIndex((i) => i.id === id);
    if (idx === -1) throw new NotFoundError(this.collection, id);
    const updated = { ...items[idx], ...patch, id, updatedAt: new Date().toISOString() } as T;
    const next = [...items];
    next[idx] = updated;
    this.write(next);
    return structuredClone(updated);
  }

  async updateIf(id: ID, expected: Partial<T>, patch: UpdateInput<T>) {
    const items = this.read();
    const idx = items.findIndex((item) => item.id === id);
    if (idx === -1 || !matchesExpected(items[idx], expected)) return null;
    const updated = { ...items[idx], ...patch, id, updatedAt: new Date().toISOString() } as T;
    const next = [...items];
    next[idx] = updated;
    this.write(next);
    return structuredClone(updated);
  }

  async increment(id: ID, field: keyof T, amount: number, where?: Partial<T>) {
    const items = this.read();
    const idx = items.findIndex((item) => item.id === id);
    if (idx === -1 || !matchesExpected(items[idx], where ?? {})) return null;
    const value = items[idx][field];
    if (typeof value !== "number" || !Number.isFinite(amount)) throw new TypeError(`Cannot increment non-numeric field ${String(field)}`);
    const updated = { ...items[idx], [field]: value + amount, updatedAt: new Date().toISOString() } as T;
    const next = [...items];
    next[idx] = updated;
    this.write(next);
    return structuredClone(updated);
  }

  async upsertBy(where: Partial<T>, create: CreateInput<T>, patch: UpdateInput<T>) {
    const items = this.read();
    const idx = items.findIndex((item) => matchesExpected(item, where));
    if (idx !== -1) {
      const updated = { ...items[idx], ...patch, id: items[idx].id, updatedAt: new Date().toISOString() } as T;
      const next = [...items];
      next[idx] = updated;
      this.write(next);
      return structuredClone(updated);
    }
    const record = this.build({ ...create, ...where, ...patch } as CreateInput<T>);
    this.write([...items, record]);
    return structuredClone(record);
  }

  async bulkUpsertBy(fields: (keyof T)[], inputs: CreateInput<T>[]) {
    if (fields.length === 0) throw new TypeError("At least one natural key field is required");
    const next = [...this.read()];
    for (const input of inputs) {
      const idx = next.findIndex((item) => fields.every((field) => item[field] === input[field as keyof CreateInput<T>]));
      if (idx === -1) {
        next.push(this.build(input));
      } else {
        const existing = next[idx];
        next[idx] = { ...existing, ...input, id: existing.id, createdAt: existing.createdAt, updatedAt: new Date().toISOString() } as T;
      }
    }
    this.write(next);
  }

  async delete(id: ID) {
    this.write(this.read().filter((i) => i.id !== id));
  }

  async deleteWhere(where: Query<T>["where"]) {
    const items = this.read();
    const doomed = new Set(applyQuery(items, { where }).map((i) => i.id));
    this.write(items.filter((i) => !doomed.has(i.id)));
    return doomed.size;
  }
}

function matchesExpected<T extends BaseRecord>(record: T, expected: Partial<T>) {
  return Object.entries(expected).every(([field, value]) =>
    value === undefined ? !Object.prototype.hasOwnProperty.call(record, field) : Object.is(record[field as keyof T], value),
  );
}

export class KeyValueRepositoryFactory implements RepositoryFactory {
  private readonly repos = new Map<CollectionName, KeyValueRepository<BaseRecord>>();

  constructor(
    private readonly store: KeyValueStore,
    public readonly driver = "local",
  ) {}

  get<K extends CollectionName>(collection: K): IRepository<CollectionMap[K]> {
    if (!this.repos.has(collection)) this.repos.set(collection, new KeyValueRepository(collection, this.store));
    return this.repos.get(collection) as unknown as IRepository<CollectionMap[K]>;
  }

  invalidateAll() {
    this.repos.forEach((r) => r.invalidate());
  }

  /** Remove every collection written by this factory (used by "Reset demo data"). */
  clear() {
    this.store.keys().filter((k) => k.startsWith(PREFIX)).forEach((k) => this.store.remove(k));
    this.invalidateAll();
  }
}
