import type { BaseRecord, CollectionMap, CollectionName, CreateInput, ID, UpdateInput } from "../domain/types";
import { DomainError, NotFoundError } from "../domain/errors";
import type { IRepository, Query, RepositoryFactory } from "./repository";

export interface RepositoryPage<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/**
 * Repository that talks to the Next.js REST API (`/api/v1/:collection`).
 * Selecting this driver moves persistence to the server (and later to a real
 * database) without touching a single service or UI component.
 */
export class HttpRepository<T extends BaseRecord> implements IRepository<T> {
  constructor(
    public readonly collection: CollectionName,
    private readonly baseUrl: string,
  ) {}

  private url(path = "", query?: Query<T>) {
    const params = new URLSearchParams();
    // Internal service queries still need their complete result set. Direct API
    // reads default to 10 records; browser-side list pages can request offsets.
    params.set("q", JSON.stringify({ ...query, limit: query?.limit ?? 500, offset: query?.offset ?? 0 }));
    const qs = params.toString();
    return `${this.baseUrl}/${this.collection}${path}${qs ? `?${qs}` : ""}`;
  }

  private async request<R>(url: string, init?: RequestInit): Promise<R> {
    const res = await fetch(url, {
      ...init,
      credentials: "same-origin",
      cache: "no-store",
      headers: { "content-type": "application/json", ...init?.headers },
    });
    if (res.status === 404) throw new NotFoundError(this.collection, url);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new DomainError(body.error ?? `Request failed (${res.status})`, body.code);
    }
    return res.status === 204 ? (undefined as R) : ((await res.json()) as R);
  }

  findAll(query?: Query<T>) {
    return this.request<T[]>(this.url("", query));
  }
  findPage(query: Query<T> = {}, page = 1, pageSize = 10) {
    const requestUrl = this.url("", { ...query, limit: pageSize, offset: 0 });
    return this.request<RepositoryPage<T>>(`${requestUrl}&page=${page}&pageSize=${pageSize}`);
  }
  async findById(id: ID) {
    try {
      return await this.request<T>(this.url(`/${id}`));
    } catch (e) {
      if (e instanceof NotFoundError) return null;
      throw e;
    }
  }
  async findOne(where: Query<T>["where"]) {
    const [first] = await this.findAll({ where, limit: 1 });
    return first ?? null;
  }
  async count(where?: Query<T>["where"]) {
    const res = await this.request<{ count: number }>(this.url("/count", { where }));
    return res.count;
  }
  create(input: CreateInput<T>) {
    return this.request<T>(this.url(), { method: "POST", body: JSON.stringify(input) });
  }
  createMany(inputs: CreateInput<T>[]) {
    return this.request<T[]>(this.url(), { method: "POST", body: JSON.stringify(inputs) });
  }
  update(id: ID, patch: UpdateInput<T>) {
    return this.request<T>(this.url(`/${id}`), { method: "PATCH", body: JSON.stringify(patch) });
  }
  async delete(id: ID) {
    await this.request<void>(this.url(`/${id}`), { method: "DELETE" });
  }
  async deleteWhere(where: Query<T>["where"]) {
    const res = await this.request<{ deleted: number }>(this.url("", { where }), { method: "DELETE" });
    return res.deleted;
  }
}

export class HttpRepositoryFactory implements RepositoryFactory {
  readonly driver = "api";
  private readonly repos = new Map<CollectionName, HttpRepository<BaseRecord>>();
  constructor(private readonly baseUrl = "/api/v1") {}

  get<K extends CollectionName>(collection: K): IRepository<CollectionMap[K]> {
    if (!this.repos.has(collection)) this.repos.set(collection, new HttpRepository(collection, this.baseUrl));
    return this.repos.get(collection) as unknown as IRepository<CollectionMap[K]>;
  }
}
