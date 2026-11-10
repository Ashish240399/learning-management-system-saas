import "server-only";
import type { ClientSession, Collection, Db, Document, Filter, MongoClient, Sort, UpdateFilter } from "mongodb";
import { NotFoundError } from "@/core/domain/errors";
import type { BaseRecord, CollectionMap, CollectionName, CreateInput, ID, UpdateInput } from "@/core/domain/types";
import { generateId } from "@/core/infrastructure/id";
import type { IRepository, Query, RepositoryFactory } from "@/core/repositories/repository";

function asFilter<T extends BaseRecord>(where?: Query<T>["where"]): Filter<Document> {
  const entries = Object.entries(where ?? {}).filter(([, value]) => value !== undefined);
  const filter = Object.fromEntries(entries.map(([field, value]) => [
    field,
    Array.isArray(value)
      ? { $in: value }
      : value === null
        ? { $eq: null, $exists: true }
        : value,
  ]));
  return filter as Filter<Document>;
}

function asExpectedFilter<T extends BaseRecord>(expected: Partial<T>): Filter<Document> {
  const filter = Object.fromEntries(Object.entries(expected).map(([field, value]) => [
    field,
    value === undefined
      ? { $exists: false }
      : value === null
        ? { $eq: null, $exists: true }
        : value,
  ]));
  return filter as Filter<Document>;
}

function asRecord<T extends BaseRecord>(document: Document): T {
  const { _id, ...record } = document;
  void _id;
  if (record.demoExpiresAt instanceof Date) record.demoExpiresAt = record.demoExpiresAt.toISOString();
  return record as T;
}

/** MongoDB implementation of the persistence-neutral repository contract. */
export class MongoRepository<T extends BaseRecord> implements IRepository<T> {
  private readonly documents: Collection<Document>;
  private indexesPromise?: Promise<void>;

  constructor(
    public readonly collection: CollectionName,
    private readonly database: Db,
    private readonly client: MongoClient,
    private readonly session?: ClientSession,
    private readonly indexesReady = false,
  ) {
    this.documents = database.collection<Document>(collection);
  }

  initialize() {
    return this.ensureIndexes();
  }

  private ensureIndexes() {
    if (this.indexesReady) return Promise.resolve();
    this.indexesPromise ??= (async () => {
      await this.documents.createIndex({ id: 1 }, { unique: true, name: "id_unique" });
      if (this.collection !== "institutions") {
        await this.documents.createIndex({ institutionId: 1 }, { sparse: true, name: "institutionId_idx" });
      }
      if (this.collection === "institutions") {
        await this.documents.createIndex({ slug: 1 }, { unique: true, name: "institution_slug_unique" });
      }
      if (this.collection === "users") {
        await this.documents.createIndex({ email: 1 }, { unique: true, name: "email_unique" });
        await this.documents.createIndex({ institutionId: 1, role: 1, classId: 1 }, { name: "users_tenant_role_class_idx" });
        await this.documents.createIndex({ institutionId: 1, role: 1, childIds: 1 }, { name: "users_parent_children_idx" });
        await this.documents.createIndex(
          { role: 1 },
          { unique: true, partialFilterExpression: { role: "super_admin" }, name: "single_platform_owner" },
        );
      }
      if (this.collection === "classes") {
        await this.documents.createIndex({ institutionId: 1, homeroomTeacherId: 1 }, { name: "classes_homeroom_teacher_idx" });
      }
      if (this.collection === "subjectCatalog") {
        await this.documents.createIndex({ institutionId: 1, code: 1 }, { unique: true, name: "subject_catalog_code_unique" });
      }
      if (this.collection === "subjects") {
        await this.documents.createIndex({ institutionId: 1, classId: 1, teacherId: 1 }, { name: "subjects_class_teacher_idx" });
        await this.documents.createIndex({ institutionId: 1, teacherId: 1, classId: 1 }, { name: "subjects_teacher_class_idx" });
      }
      if (this.collection === "attendance") {
        await this.documents.createIndex({ institutionId: 1, classId: 1, date: 1 }, { unique: true, name: "attendance_class_date_unique" });
      }
      if (this.collection === "timetable") {
        await this.documents.createIndex({ institutionId: 1, classId: 1, day: 1, period: 1 }, { name: "timetable_class_period_idx" });
      }
      if (this.collection === "assignments") {
        await this.documents.createIndex({ institutionId: 1, classId: 1, dueDate: -1 }, { name: "assignments_class_due_idx" });
      }
      if (this.collection === "submissions") {
        await this.documents.createIndex(
          { institutionId: 1, assignmentId: 1, studentId: 1 },
          { unique: true, name: "submission_assignment_student_unique" },
        );
      }
      if (this.collection === "exams") {
        await this.documents.createIndex({ institutionId: 1, classId: 1, date: -1 }, { name: "exams_class_date_idx" });
        await this.documents.createIndex({ institutionId: 1, classId: 1, status: 1 }, { name: "exams_class_status_idx" });
        await this.documents.createIndex(
          { institutionId: 1, classId: 1, term: 1, name: 1, date: 1 },
          { name: "exams_report_card_series_idx" },
        );
      }
      if (this.collection === "examResults") {
        await this.documents.createIndex(
          { institutionId: 1, examId: 1, studentId: 1 },
          { unique: true, name: "exam_result_student_unique" },
        );
      }
      if (this.collection === "markCorrections") {
        await this.documents.createIndex(
          { institutionId: 1, examId: 1, studentId: 1 },
          {
            unique: true,
            partialFilterExpression: { status: "pending" },
            name: "one_pending_correction_per_student_exam",
          },
        );
        await this.documents.createIndex(
          { institutionId: 1, status: 1, createdAt: -1 },
          { name: "corrections_status_created_idx" },
        );
      }
      if (this.collection === "markHistory") {
        await this.documents.createIndex({ institutionId: 1, examId: 1, createdAt: -1 }, { name: "mark_history_exam_created_idx" });
      }
      if (this.collection === "notifications") {
        await this.documents.createIndex({ institutionId: 1, userId: 1, createdAt: -1 }, { name: "notifications_user_created_idx" });
      }
      if (this.collection === "messages") {
        await this.documents.createIndex({ institutionId: 1, threadId: 1, createdAt: 1 }, { name: "messages_thread_created_idx" });
        await this.documents.createIndex({ institutionId: 1, fromId: 1, createdAt: -1 }, { name: "messages_sender_created_idx" });
        await this.documents.createIndex({ institutionId: 1, toId: 1, createdAt: -1 }, { name: "messages_recipient_created_idx" });
      }
      if (this.collection === "invoices") {
        await this.documents.createIndex({ institutionId: 1, studentId: 1, dueDate: -1 }, { name: "invoices_student_due_idx" });
      }
      if (this.collection === "loans") {
        await this.documents.createIndex({ institutionId: 1, borrowerId: 1, returnedAt: 1 }, { name: "loans_borrower_active_idx" });
      }
      if (this.collection === "portfolio") {
        await this.documents.createIndex({ institutionId: 1, createdAt: -1 }, { name: "portfolio_created_idx" });
      }
      if (this.collection === "announcements") {
        await this.documents.createIndex(
          { institutionId: 1, audience: 1, publishedAt: -1 },
          { name: "announcements_audience_published_idx" },
        );
      }
      // MongoDB TTL indexes only work with BSON dates. The repository writes
      // this field as a Date and exposes it to the domain as an ISO string.
      await this.documents.createIndex({ demoExpiresAt: 1 }, { expireAfterSeconds: 0, name: "demo_expiry_ttl" });
    })();
    return this.indexesPromise;
  }

  private async attachDemoExpiry(records: T[]) {
    const needsLookup = new Set<string>();
    for (const record of records) {
      const value = record as T & { institutionId?: unknown; demoExpiresAt?: unknown };
      if (this.collection !== "institutions" && !value.demoExpiresAt && typeof value.institutionId === "string") {
        needsLookup.add(value.institutionId);
      }
    }

    const expiryByInstitution = new Map<string, unknown>();
    if (needsLookup.size) {
      const institutions = await this.database.collection<Document>("institutions")
        .find({ id: { $in: [...needsLookup] } }, { projection: { id: 1, demoExpiresAt: 1 }, session: this.session })
        .toArray();
      for (const institution of institutions) {
        if (institution.demoExpiresAt) expiryByInstitution.set(String(institution.id), institution.demoExpiresAt);
      }
    }

    return records.map((record) => {
      const value = record as T & { institutionId?: unknown; demoExpiresAt?: unknown };
      const expiry = value.demoExpiresAt ?? (typeof value.institutionId === "string" ? expiryByInstitution.get(value.institutionId) : undefined);
      const date = expiry instanceof Date ? expiry : typeof expiry === "string" ? new Date(expiry) : undefined;
      return date && Number.isFinite(date.getTime()) ? { ...record, demoExpiresAt: date } as T : record;
    });
  }

  async findAll(query: Query<T> = {}) {
    await this.ensureIndexes();
    let cursor = this.documents.find(asFilter(query.where), { session: this.session });
    if (query.orderBy) {
      const sort: Sort = { [String(query.orderBy.field)]: query.orderBy.direction === "desc" ? -1 : 1 };
      cursor = cursor.sort(sort);
    }
    if (query.offset) cursor = cursor.skip(query.offset);
    if (query.limit !== undefined) cursor = cursor.limit(query.limit);
    return (await cursor.toArray()).map((document) => asRecord<T>(document));
  }

  async findById(id: ID) {
    await this.ensureIndexes();
    const document = await this.documents.findOne({ id }, { session: this.session });
    return document ? asRecord<T>(document) : null;
  }

  async findOne(where: Query<T>["where"]) {
    await this.ensureIndexes();
    const document = await this.documents.findOne(asFilter(where), { session: this.session });
    return document ? asRecord<T>(document) : null;
  }

  async count(where?: Query<T>["where"]) {
    await this.ensureIndexes();
    return this.documents.countDocuments(asFilter(where), { session: this.session });
  }

  async create(input: CreateInput<T>) {
    await this.ensureIndexes();
    const now = new Date().toISOString();
    const record = { ...input, id: input.id ?? generateId(), createdAt: now, updatedAt: now } as T;
    const [stored] = await this.attachDemoExpiry([record]);
    await this.documents.insertOne(stored as Document, { session: this.session });
    return asRecord<T>(stored as Document);
  }

  async createMany(inputs: CreateInput<T>[]) {
    if (inputs.length === 0) return [];
    await this.ensureIndexes();
    const records = inputs.map((input) => {
      const now = new Date().toISOString();
      return { ...input, id: input.id ?? generateId(), createdAt: now, updatedAt: now } as T;
    });
    const stored = await this.attachDemoExpiry(records);
    await this.documents.insertMany(stored as Document[], { session: this.session });
    return stored.map((record) => asRecord<T>(record as Document));
  }

  async update(id: ID, patch: UpdateInput<T>) {
    await this.ensureIndexes();
    const set: Document = { updatedAt: new Date().toISOString() };
    const unset: Document = {};
    for (const [field, value] of Object.entries(patch)) {
      if (field === "id" || field === "createdAt" || field === "updatedAt") continue;
      if (value === undefined) unset[field] = "";
      else set[field] = value;
    }
    const update: UpdateFilter<Document> = { $set: set };
    if (Object.keys(unset).length) update.$unset = unset;

    const result = await this.documents.updateOne({ id }, update, { session: this.session });
    if (result.matchedCount === 0) throw new NotFoundError(this.collection, id);
    const updated = await this.findById(id);
    if (!updated) throw new NotFoundError(this.collection, id);
    return updated;
  }

  async updateIf(id: ID, expected: Partial<T>, patch: UpdateInput<T>) {
    await this.ensureIndexes();
    const set: Document = { updatedAt: new Date().toISOString() };
    const unset: Document = {};
    for (const [field, value] of Object.entries(patch)) {
      if (field === "id" || field === "createdAt" || field === "updatedAt") continue;
      if (value === undefined) unset[field] = "";
      else set[field] = value;
    }
    const update: UpdateFilter<Document> = { $set: set };
    if (Object.keys(unset).length) update.$unset = unset;
    const result = await this.documents.updateOne(
      { id, ...asExpectedFilter(expected) },
      update,
      { session: this.session },
    );
    if (result.matchedCount === 0) return null;
    return this.findById(id);
  }

  async increment(id: ID, field: keyof T, amount: number, where?: Partial<T>) {
    await this.ensureIndexes();
    if (!Number.isFinite(amount) || field === "id" || field === "createdAt" || field === "updatedAt") {
      throw new TypeError(`Invalid numeric update for ${String(field)}`);
    }
    const result = await this.documents.updateOne(
      { id, ...asExpectedFilter(where ?? {}) },
      { $inc: { [String(field)]: amount }, $set: { updatedAt: new Date().toISOString() } },
      { session: this.session },
    );
    return result.matchedCount === 0 ? null : this.findById(id);
  }

  async upsertBy(where: Partial<T>, create: CreateInput<T>, patch: UpdateInput<T>) {
    await this.ensureIndexes();
    const now = new Date().toISOString();
    const id = create.id ?? generateId();
    const insert = await this.attachDemoExpiry([{
      ...create,
      ...where,
      ...patch,
      id,
      createdAt: now,
      updatedAt: now,
    } as T]).then(([record]) => record as Document);
    const set: Document = { updatedAt: now };
    const unset: Document = {};
    for (const [field, value] of Object.entries(patch)) {
      if (field === "id" || field === "createdAt" || field === "updatedAt") continue;
      if (value === undefined) unset[field] = "";
      else set[field] = value;
    }
    const setOnInsert = { ...insert };
    for (const field of [...Object.keys(set), ...Object.keys(unset)]) delete setOnInsert[field];
    const update: UpdateFilter<Document> = { $set: set, $setOnInsert: setOnInsert };
    if (Object.keys(unset).length) update.$unset = unset;
    const filter = asExpectedFilter(where);
    try {
      await this.documents.updateOne(filter, update, { upsert: true, session: this.session });
    } catch (error) {
      if ((error as { code?: number })?.code !== 11000 || this.session) throw error;
      await this.documents.updateOne(filter, update, { session: this.session });
    }
    const record = await this.documents.findOne(filter, { session: this.session });
    if (!record) throw new Error(`Upsert did not produce a ${this.collection} record`);
    return asRecord<T>(record);
  }

  async bulkUpsertBy(fields: (keyof T)[], inputs: CreateInput<T>[]) {
    await this.ensureIndexes();
    if (!fields.length) throw new TypeError("At least one natural key field is required");
    if (!inputs.length) return;
    const now = new Date().toISOString();
    const records = await this.attachDemoExpiry(inputs.map((input) => ({
      ...input,
      id: input.id ?? generateId(),
      createdAt: now,
      updatedAt: now,
    } as T)));
    const operations = records.map((record) => {
      const filter: Document = {};
      for (const field of fields) {
        const value = record[field];
        if (value === undefined) throw new TypeError(`Natural key field ${String(field)} is required`);
        filter[String(field)] = value;
      }
      const set: Document = { updatedAt: now };
      for (const [field, value] of Object.entries(record)) {
        if (field !== "id" && field !== "createdAt" && field !== "updatedAt") set[field] = value;
      }
      return {
        updateOne: {
          filter,
          update: { $set: set, $setOnInsert: { id: record.id, createdAt: record.createdAt } },
          upsert: true,
        },
      };
    });
    await this.documents.bulkWrite(operations, { ordered: false, session: this.session });
  }

  async delete(id: ID) {
    await this.ensureIndexes();
    await this.documents.deleteOne({ id }, { session: this.session });
  }

  async deleteWhere(where: Query<T>["where"]) {
    await this.ensureIndexes();
    const result = await this.documents.deleteMany(asFilter(where), { session: this.session });
    return result.deletedCount;
  }
}

export class MongoRepositoryFactory implements RepositoryFactory {
  readonly driver = "mongodb";
  private readonly repositories = new Map<CollectionName, MongoRepository<BaseRecord>>();

  constructor(
    private readonly database: Db,
    private readonly client: MongoClient,
    private readonly session?: ClientSession,
    private readonly indexesReady = false,
  ) {}

  async withTransaction<T>(
    collections: CollectionName[],
    operation: (repositories: RepositoryFactory) => Promise<T>,
  ): Promise<T> {
    await Promise.all([...new Set(collections)].map((name) => this.repository(name).initialize()));
    for (let attempt = 0; ; attempt++) {
      const session = this.client.startSession();
      try {
        const result: T | undefined = await session.withTransaction<T>(
          async () => operation(new MongoRepositoryFactory(this.database, this.client, session, true)),
          {
            readConcern: { level: "snapshot" },
            writeConcern: { w: "majority" },
            readPreference: "primary",
          },
        );
        return result as T;
      } catch (error) {
        // Concurrent natural-key upserts can surface E11000 instead of a
        // transient transaction label. The failed transaction is rolled back,
        // so retrying the callback is safe for these DB-only operations.
        if ((error as { code?: number })?.code !== 11000 || attempt >= 2) throw error;
      } finally {
        await session.endSession();
      }
    }
  }

  private repository(collection: CollectionName) {
    if (!this.repositories.has(collection)) {
      this.repositories.set(collection, new MongoRepository(collection, this.database, this.client, this.session, this.indexesReady));
    }
    return this.repositories.get(collection)!;
  }

  get<K extends CollectionName>(collection: K): IRepository<CollectionMap[K]> {
    return this.repository(collection) as unknown as IRepository<CollectionMap[K]>;
  }
}
