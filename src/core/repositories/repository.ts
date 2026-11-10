import type { BaseRecord, CollectionMap, CollectionName, CreateInput, ID, UpdateInput } from "../domain/types";

export interface OrderBy<T> {
  field: keyof T;
  direction?: "asc" | "desc";
}

/**
 * Persistence-neutral query. Only equality filters are supported so that the
 * same query can be translated to SQL, a REST querystring or Mongo filters.
 * Array values mean "IN".
 */
export interface Query<T> {
  where?: { [K in keyof T]?: T[K] | T[K][] };
  orderBy?: OrderBy<T>;
  limit?: number;
  offset?: number;
}

/** The contract every storage driver must fulfil. Services depend only on this. */
export interface IRepository<T extends BaseRecord> {
  readonly collection: CollectionName;
  findAll(query?: Query<T>): Promise<T[]>;
  findById(id: ID): Promise<T | null>;
  findOne(where: Query<T>["where"]): Promise<T | null>;
  count(where?: Query<T>["where"]): Promise<number>;
  create(input: CreateInput<T>): Promise<T>;
  createMany(inputs: CreateInput<T>[]): Promise<T[]>;
  update(id: ID, patch: UpdateInput<T>): Promise<T>;
  /** Compare-and-set update. `undefined` in expected means the field is absent. */
  updateIf?(id: ID, expected: Partial<T>, patch: UpdateInput<T>): Promise<T | null>;
  /** Atomic numeric change, optionally limited to records matching `where`. */
  increment?(id: ID, field: keyof T, amount: number, where?: Partial<T>): Promise<T | null>;
  /** Atomically update an existing natural key or insert its initial record. */
  upsertBy?(where: Partial<T>, create: CreateInput<T>, patch: UpdateInput<T>): Promise<T>;
  /** Batch upsert records using the supplied natural key fields. */
  bulkUpsertBy?(fields: (keyof T)[], inputs: CreateInput<T>[]): Promise<void>;
  delete(id: ID): Promise<void>;
  deleteWhere(where: Query<T>["where"]): Promise<number>;
}

/** Abstract factory: one per storage driver (local, http, prisma…). */
export interface RepositoryFactory {
  readonly driver: string;
  get<K extends CollectionName>(collection: K): IRepository<CollectionMap[K]>;
  /** Run several repository operations in one database transaction when supported. */
  withTransaction?<T>(
    collections: CollectionName[],
    operation: (repositories: RepositoryFactory) => Promise<T>,
  ): Promise<T>;
}

/** Shared in-memory query evaluation used by drivers that cannot push queries down. */
export function applyQuery<T>(items: T[], query: Query<T> = {}): T[] {
  let out = items;
  if (query.where) {
    const entries = Object.entries(query.where).filter(([, v]) => v !== undefined) as [keyof T, unknown][];
    out = out.filter((item) =>
      entries.every(([k, v]) => (Array.isArray(v)
        ? Array.isArray(item[k])
          ? (item[k] as unknown[]).some((value) => (v as unknown[]).includes(value))
          : (v as unknown[]).includes(item[k]) || (item[k] === undefined && (v as unknown[]).includes(null))
        : item[k] === v)),
    );
  }
  if (query.orderBy) {
    const { field, direction = "asc" } = query.orderBy;
    const dir = direction === "asc" ? 1 : -1;
    out = [...out].sort((a, b) => {
      const av = a[field] as unknown as string | number;
      const bv = b[field] as unknown as string | number;
      if (av === bv) return 0;
      if (av === undefined || av === null) return 1;
      if (bv === undefined || bv === null) return -1;
      return av > bv ? dir : -dir;
    });
  }
  const offset = query.offset ?? 0;
  if (offset || query.limit !== undefined) out = out.slice(offset, query.limit !== undefined ? offset + query.limit : undefined);
  return out;
}
