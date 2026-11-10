import type { z } from "zod";
import type { BaseRecord, CreateInput, ID, TenantCreateInput, TenantRecord, UpdateInput } from "../domain/types";
import { ForbiddenError, NotFoundError, ValidationError } from "../domain/errors";
import type { IRepository, Query } from "../repositories/repository";
import type { EventBus } from "../infrastructure/event-bus";
import type { TenantContext } from "./tenant-context";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyObjectSchema = z.ZodObject<any>;

/**
 * Generic CRUD service. Holds business rules (validation, events) and depends
 * only on the `IRepository` abstraction — never on a concrete storage driver.
 */
export abstract class CrudService<T extends BaseRecord> {
  protected abstract readonly entityName: string;
  protected readonly schema?: AnyObjectSchema;

  constructor(
    protected readonly repo: IRepository<T>,
    protected readonly events: EventBus,
  ) {}

  protected validate<I>(input: I, partial = false): I {
    if (!this.schema) return input;
    const schema = partial ? this.schema.partial() : this.schema;
    const result = schema.safeParse(input);
    if (!result.success) {
      const issues: Record<string, string> = {};
      for (const issue of result.error.issues) issues[issue.path.join(".") || "_"] = issue.message;
      const first = result.error.issues[0];
      throw new ValidationError(`${first?.path.join(".") || this.entityName}: ${first?.message}`, issues);
    }
    return { ...input, ...(result.data as object) } as I;
  }

  protected notify(type: "created" | "updated" | "deleted" | "changed", id?: ID) {
    this.events.emit({ collection: this.repo.collection, type, id });
  }

  list(query?: Query<T>) {
    return this.repo.findAll(query);
  }

  async get(id: ID): Promise<T> {
    const found = await this.repo.findById(id);
    if (!found) throw new NotFoundError(this.entityName, id);
    return found;
  }

  find(id: ID) {
    return this.repo.findById(id);
  }

  async create(input: CreateInput<T>): Promise<T> {
    const created = await this.repo.create(this.validate(input));
    this.notify("created", created.id);
    return created;
  }

  async update(id: ID, patch: UpdateInput<T>): Promise<T> {
    const updated = await this.repo.update(id, this.validate(patch, true));
    this.notify("updated", id);
    return updated;
  }

  async updateIf(id: ID, expected: Partial<T>, patch: UpdateInput<T>): Promise<T | null> {
    if (this.repo.updateIf) {
      const updated = await this.repo.updateIf(id, expected, this.validate(patch, true));
      if (updated) this.notify("updated", id);
      return updated;
    }
    const current = await this.find(id);
    if (!current || !Object.entries(expected).every(([field, value]) =>
      value === undefined ? !Object.prototype.hasOwnProperty.call(current, field) : Object.is(current[field as keyof T], value),
    )) return null;
    return this.update(id, patch);
  }

  async remove(id: ID): Promise<void> {
    await this.repo.delete(id);
    this.notify("deleted", id);
  }

  async deleteWhere(where?: Query<T>["where"]) {
    const count = await this.repo.deleteWhere(where);
    if (count) this.notify("changed");
    return count;
  }
}

/**
 * CRUD service for records owned by an institution. Every read is scoped to
 * the active tenant and every write is stamped with it, so modules can never
 * leak data between schools.
 */
export abstract class TenantCrudService<T extends TenantRecord> extends CrudService<T> {
  constructor(
    repo: IRepository<T>,
    events: EventBus,
    protected readonly tenant: TenantContext,
  ) {
    super(repo, events);
  }

  protected scope(where?: Query<T>["where"]): Query<T>["where"] {
    return { ...(where ?? {}), institutionId: this.tenant.require() } as Query<T>["where"];
  }

  list(query: Query<T> = {}) {
    return this.repo.findAll({ ...query, where: this.scope(query.where) });
  }

  count(where?: Query<T>["where"]) {
    return this.repo.count(this.scope(where));
  }

  async find(id: ID) {
    const found = await this.repo.findById(id);
    return found && found.institutionId === this.tenant.require() ? found : null;
  }

  async get(id: ID): Promise<T> {
    const found = await this.repo.findById(id);
    if (!found) throw new NotFoundError(this.entityName, id);
    if (found.institutionId !== this.tenant.require()) throw new ForbiddenError();
    return found;
  }

  // Overload signature widens the accepted input to omit institutionId.
  async create(input: TenantCreateInput<T> | CreateInput<T>): Promise<T> {
    const scoped = { ...input, institutionId: this.tenant.require() } as CreateInput<T>;
    return super.create(scoped);
  }

  async update(id: ID, patch: UpdateInput<T>): Promise<T> {
    await this.get(id);
    const { institutionId: _ignored, ...rest } = patch as UpdateInput<T> & { institutionId?: ID };
    void _ignored;
    return super.update(id, rest as unknown as UpdateInput<T>);
  }

  async updateIf(id: ID, expected: Partial<T>, patch: UpdateInput<T>): Promise<T | null> {
    await this.get(id);
    const { institutionId: _expectedInstitution, ...expectedRest } = expected as Partial<T> & { institutionId?: ID };
    const { institutionId: _ignored, ...rest } = patch as UpdateInput<T> & { institutionId?: ID };
    void _expectedInstitution;
    void _ignored;
    return super.updateIf(
      id,
      { ...expectedRest, institutionId: this.tenant.require() } as Partial<T>,
      rest as unknown as UpdateInput<T>,
    );
  }

  async remove(id: ID): Promise<void> {
    await this.get(id);
    return super.remove(id);
  }

  async deleteWhere(where?: Query<T>["where"]) {
    const count = await this.repo.deleteWhere(this.scope(where));
    if (count) this.notify("changed");
    return count;
  }
}
