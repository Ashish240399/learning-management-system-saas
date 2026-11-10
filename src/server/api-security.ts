import "server-only";

import { z, type ZodRawShape } from "zod";
import { ForbiddenError, NotFoundError, ValidationError } from "@/core/domain/errors";
import { COLLECTIONS, type BaseRecord, type CollectionName, type User } from "@/core/domain/types";
import { ModuleCatalog } from "@/core/modules/catalog";
import { applyQuery, type IRepository, type Query } from "@/core/repositories/repository";
import type { RepositoryFactory } from "@/core/repositories/repository";
import type { AuthContext } from "@/server/auth-security";
import { deleteSessionsForUser, encryptTemporaryPassword, hashPassword, publicUser, TEMPORARY_PASSWORD_VALIDITY_MS } from "@/server/auth-security";
import { isoDate } from "@/core/infrastructure/dates";

type RecordValue = BaseRecord & Record<string, unknown>;
type Scope = {
  where: Record<string, unknown>;
  classIds?: string[];
  subjectIds?: string[];
  assignmentIds?: string[];
  examIds?: string[];
  studentIds?: string[];
  allowedUserIds?: string[];
};

const DEFAULT_QUERY_LIMIT = 10;

const TENANT_COLLECTIONS = COLLECTIONS.filter((name) => name !== "institutions" && name !== "users");
const MODULE_FOR_COLLECTION: Partial<Record<CollectionName, string>> = {
  users: "people", classes: "classes", subjectCatalog: "classes", subjects: "classes", attendance: "attendance", timetable: "timetable",
  units: "curriculum", assignments: "assignments", submissions: "assignments", exams: "exams", examResults: "exams",
  markCorrections: "exams", markHistory: "exams", notifications: "dashboard", portfolio: "portfolio", announcements: "announcements",
  messages: "messages", invoices: "fees", books: "library", loans: "library", admissions: "admissions",
};

const READ_ROLES: Partial<Record<CollectionName, string[]>> = {
  markCorrections: ["admin", "teacher"], markHistory: ["admin", "teacher"], admissions: ["admin"],
};
const WRITE_ROLES: Partial<Record<CollectionName, string[]>> = {
  classes: ["admin"], subjectCatalog: ["admin"], subjects: ["admin"], attendance: ["admin", "teacher"], timetable: ["admin"],
  units: ["admin", "teacher"], assignments: ["admin", "teacher"], submissions: ["admin", "teacher", "student"],
  exams: ["admin", "teacher"], examResults: ["admin", "teacher"], markCorrections: ["admin", "teacher"], markHistory: ["admin", "teacher"],
  notifications: ["admin", "teacher", "student", "parent"], portfolio: ["admin", "teacher", "student", "parent"], announcements: ["admin", "teacher"],
  messages: ["admin", "teacher", "student", "parent"], invoices: ["admin"], books: ["admin"], loans: ["admin"], admissions: ["admin"],
};

const field = {
  text: z.string().trim().max(20_000),
  short: z.string().trim().min(1).max(500),
  id: z.string().min(1).max(128),
  optionalText: z.string().trim().max(20_000).optional(),
  optionalId: z.string().min(1).max(128).optional(),
  date: z.string().min(8).max(40),
  boolean: z.boolean(),
  number: z.number().finite(),
  optionalNumber: z.number().finite().optional(),
  nullableNumber: z.number().finite().nullable(),
};
const schemas: Record<CollectionName, ZodRawShape> = {
  institutions: {
    name: z.string().trim().min(2).max(100), slug: z.string().trim().min(2).max(120), type: z.enum(["k12", "preschool", "coaching", "college", "custom"]),
    plan: z.enum(["starter", "growth", "enterprise"]), status: z.enum(["active", "trial", "suspended"]), enabledModules: z.array(z.string()).max(30),
    contactEmail: z.email().max(254), phone: field.optionalText, city: field.optionalText, country: field.optionalText, curriculum: field.optionalText,
    academicYear: field.short, logoColor: field.short, seatLimit: z.number().int().positive(), trialEndsAt: field.optionalText,
    demoExpiresAt: field.optionalText, demoConversionRequestedAt: field.optionalText,
  },
  users: {
    name: z.string().trim().min(2).max(100), email: z.email().max(254), role: z.enum(["admin", "teacher", "student", "parent"]),
    phone: field.optionalText, status: z.enum(["active", "inactive"]).optional(), classId: field.optionalId, rollNo: field.optionalText,
    admissionNo: field.optionalText, dateOfBirth: field.optionalText, gender: z.enum(["male", "female", "other"]).optional(),
    childIds: z.array(field.id).max(10).optional(), designation: field.optionalText, subjects: z.array(field.id).max(100).optional(),
    password: z.string().min(12).max(128).optional(),
  },
  classes: { name: field.short, section: field.short, grade: z.number().int().min(0).max(20), homeroomTeacherId: field.optionalId, room: field.optionalText, capacity: z.number().int().positive().max(100_000) },
  subjectCatalog: { name: field.short, code: field.short, color: field.short, description: field.optionalText },
  subjects: { name: field.short, code: field.short, classId: field.id, catalogId: field.optionalId, teacherId: field.optionalId, color: field.short, weeklyPeriods: z.number().int().min(0).max(100), archived: z.boolean().optional() },
  attendance: { classId: field.id, date: field.date, entries: z.record(z.string(), z.enum(["present", "absent", "late", "excused"])), markedBy: field.optionalId },
  timetable: { classId: field.id, day: z.number().int().min(1).max(6), period: z.number().int().positive().max(100), subjectId: field.id, room: field.optionalText },
  units: { subjectId: field.id, title: field.short, framework: field.short, centralIdea: field.optionalText, objectives: z.array(field.text).max(100), inquiryQuestions: z.array(field.text).max(100), assessmentPlan: field.optionalText, resources: field.optionalText, startDate: field.date, durationWeeks: z.number().int().min(1).max(104), status: z.enum(["draft", "in_progress", "published", "completed"]), ownerId: field.optionalId },
  assignments: { subjectId: field.id, classId: field.id, title: field.short, instructions: field.text, type: z.enum(["homework", "project", "quiz", "worksheet"]), dueDate: field.date, maxPoints: z.number().positive(), status: z.enum(["draft", "published", "closed"]), createdBy: field.optionalId },
  submissions: { assignmentId: field.id, studentId: field.id, content: z.string().trim().min(1).max(20_000), submittedAt: field.optionalText, status: z.enum(["pending", "submitted", "graded", "returned"]), score: field.optionalNumber, feedback: field.optionalText, gradedBy: field.optionalId },
  exams: { name: field.short, term: field.short, classId: field.id, subjectId: field.id, date: field.date, maxMarks: z.number().positive(), status: z.enum(["scheduled", "completed", "published"]), editUnlocked: z.boolean().optional() },
  examResults: { examId: field.id, studentId: field.id, marks: z.number().finite(), remarks: field.optionalText },
  markCorrections: { examId: field.id, studentId: field.id, oldMarks: field.nullableNumber, newMarks: z.number().finite(), reason: field.short, status: z.enum(["pending", "approved", "rejected"]), requestedBy: field.id, reviewedBy: field.optionalId, reviewedAt: field.optionalText, reviewNote: field.optionalText },
  markHistory: { examId: field.id, studentId: field.id, oldMarks: field.nullableNumber, newMarks: field.nullableNumber, reason: field.short, changedBy: field.id, source: z.enum(["correction", "unlocked_edit"]), correctionId: field.optionalId },
  notifications: { userId: field.id, title: field.short, body: field.text, link: field.optionalText, kind: z.enum(["result", "correction", "info"]), read: field.boolean },
  portfolio: { studentId: field.id, authorId: field.id, subjectId: field.optionalId, title: field.short, body: field.text, kind: z.enum(["note", "photo", "reflection", "achievement"]), tags: z.array(field.short).max(100), visibleToFamily: field.boolean, likes: z.number().int().min(0) },
  announcements: { title: field.short, body: field.text, audience: z.enum(["everyone", "teachers", "students", "parents"]), classId: field.optionalId, pinned: field.boolean, authorId: field.optionalId, publishedAt: field.date },
  messages: { threadId: field.id, fromId: field.id, toId: field.id, body: field.text, read: field.boolean },
  invoices: { studentId: field.id, title: field.short, category: z.enum(["tuition", "transport", "activity", "exam", "other"]), amount: z.number().positive(), paidAmount: z.number().nonnegative(), dueDate: field.date, status: z.enum(["unpaid", "partial", "paid", "overdue"]), paidAt: field.optionalText },
  books: { title: field.short, author: field.short, isbn: field.optionalText, category: field.short, totalCopies: z.number().int().nonnegative(), availableCopies: z.number().int().nonnegative() },
  loans: { bookId: field.id, borrowerId: field.id, issuedAt: field.date, dueAt: field.date, returnedAt: field.optionalText },
  admissions: { studentName: field.short, gradeApplying: field.short, guardianName: field.short, phone: field.short, email: z.email().optional(), source: z.enum(["website", "walk_in", "referral", "campaign"]), stage: z.enum(["enquiry", "applied", "assessment", "offered", "enrolled", "rejected"]), notes: field.optionalText },
};

function repoFor(repos: RepositoryFactory, collection: CollectionName) {
  return repos.get(collection) as unknown as IRepository<RecordValue>;
}

function effectiveRole(auth: AuthContext) {
  return auth.user.role;
}

async function buildScope(auth: AuthContext, collection: CollectionName, repos: RepositoryFactory): Promise<Scope> {
  const user = auth.user;
  if (collection === "institutions") {
    return { where: user.role === "super_admin" && !auth.impersonator ? {} : { id: auth.institution?.id ?? "__none__" } };
  }
  if (collection === "users") {
    if (user.role === "super_admin" && !auth.impersonator) return { where: {} };
    if (user.role === "admin") return { where: { institutionId: auth.institution!.id } };
    if (user.role === "teacher") {
      const institutionId = auth.institution!.id;
      const [classes, subjects] = await Promise.all([
        repoFor(repos, "classes").findAll({ where: { institutionId, homeroomTeacherId: user.id } }),
        repoFor(repos, "subjects").findAll({ where: { institutionId, teacherId: user.id } }),
      ]);
      const classIds = [...new Set([...classes.map((item) => item.id), ...subjects.map((item) => String(item.classId))])];
      const students = classIds.length
        ? await repoFor(repos, "users").findAll({ where: { institutionId, role: "student", classId: classIds } })
        : [];
      const studentIds = students.map((item) => item.id);
      const [staff, parents] = await Promise.all([
        repoFor(repos, "users").findAll({ where: { institutionId, role: ["admin", "teacher"] } }),
        studentIds.length
          ? repoFor(repos, "users").findAll({ where: { institutionId, role: "parent", childIds: studentIds } })
          : [],
      ]);
      const ids = new Set([user.id, ...staff.map((item) => item.id), ...studentIds, ...parents.map((item) => item.id)]);
      return { where: { institutionId: auth.institution!.id, id: [...ids] }, classIds, allowedUserIds: [...ids] };
    }
    const studentIds = user.role === "parent"
      ? (user.childIds?.length
        ? (await repoFor(repos, "users").findAll({ where: { institutionId: auth.institution!.id, role: "student", id: user.childIds }, limit: user.childIds.length })).map((item) => item.id)
        : [])
      : [user.id];
    const ids = [...new Set([user.id, ...studentIds])];
    return { where: { institutionId: auth.institution!.id, id: ids }, studentIds, allowedUserIds: ids };
  }

  if (!auth.institution?.id) return { where: { institutionId: "__none__" } };
  const where: Record<string, unknown> = { institutionId: auth.institution.id };
  let classIds: string[] | undefined;
  let subjectIds: string[] | undefined;
  let assignmentIds: string[] | undefined;
  let examIds: string[] | undefined;
  let studentIds: string[] | undefined;
  if (user.role === "admin") return { where };
  if (user.role === "teacher") {
    const [classes, subjects] = await Promise.all([
      repoFor(repos, "classes").findAll({ where: { institutionId: auth.institution.id, homeroomTeacherId: user.id } }),
      repoFor(repos, "subjects").findAll({ where: { institutionId: auth.institution.id, teacherId: user.id } }),
    ]);
    subjectIds = subjects.map((item) => item.id);
    classIds = [...new Set([...classes.map((item) => item.id), ...subjects.map((item) => String(item.classId))])];
    const needsStudentIds = ["users", "submissions", "examResults", "invoices", "loans", "portfolio"].includes(collection);
    if (needsStudentIds && classIds.length) {
      studentIds = (await repoFor(repos, "users").findAll({
        where: { institutionId: auth.institution.id, role: "student", classId: classIds },
      })).map((item) => item.id);
    } else if (needsStudentIds) {
      studentIds = [];
    }
    if (collection === "submissions" && subjectIds.length) {
      assignmentIds = (await repoFor(repos, "assignments").findAll({ where: { institutionId: auth.institution.id, subjectId: subjectIds } })).map((item) => item.id);
    }
    if (["examResults", "markCorrections", "markHistory"].includes(collection) && subjectIds.length) {
      examIds = (await repoFor(repos, "exams").findAll({ where: { institutionId: auth.institution.id, subjectId: subjectIds } })).map((item) => item.id);
    }
  } else if (user.role === "student") {
    classIds = user.classId ? [user.classId] : [];
    studentIds = [user.id];
  } else {
    const children = user.childIds?.length
      ? await repoFor(repos, "users").findAll({ where: { institutionId: auth.institution.id, role: "student", id: user.childIds }, limit: user.childIds.length })
      : [];
    studentIds = children.map((item) => item.id);
    classIds = [...new Set(children.flatMap((item) => item.classId ? [String(item.classId)] : []))];
  }

  if (["classes"].includes(collection)) where.id = classIds;
  if (["subjects", "timetable", "attendance", "assignments", "exams"].includes(collection)) where.classId = classIds;
  if (user.role === "teacher" && ["subjects", "units", "timetable", "assignments", "exams"].includes(collection)) where[collection === "subjects" ? "id" : "subjectId"] = subjectIds;
  if (["submissions", "examResults", "invoices"].includes(collection)) where.studentId = studentIds;
  if (user.role === "teacher" && collection === "submissions") where.assignmentId = assignmentIds;
  if (user.role === "teacher" && ["examResults", "markCorrections", "markHistory"].includes(collection)) where.examId = examIds;
  if (collection === "notifications") where.userId = user.id;
  if (collection === "messages") {
    // The route applies both participant conditions after reading within the tenant.
  }
  if (collection === "loans") where.borrowerId = user.role === "student" ? user.id : studentIds;
  if (collection === "portfolio") where.studentId = studentIds;
  if (collection === "assignments" && (user.role === "student" || user.role === "parent")) where.status = "published";
  if (collection === "announcements") where.audience = user.role === "teacher" ? ["everyone", "teachers"] : user.role === "student" ? ["everyone", "students"] : ["everyone", "parents"];
  return { where, classIds, subjectIds, assignmentIds, examIds, studentIds };
}

function roleCanRead(auth: AuthContext, collection: CollectionName) {
  if (auth.user.role === "super_admin" && !auth.impersonator) return collection === "institutions" || collection === "users";
  if (collection === "institutions") return true;
  if (collection === "users") return true;
  if ((collection === "classes" || collection === "subjects") && (auth.user.role === "student" || auth.user.role === "parent")) {
    return !!auth.institution?.enabledModules.includes("classes");
  }
  const allowed = READ_ROLES[collection];
  if (allowed && !allowed.includes(effectiveRole(auth))) return false;
  const moduleId = MODULE_FOR_COLLECTION[collection];
  if (!moduleId) return false;
  if (!auth.institution?.enabledModules.includes(moduleId as never)) return false;
  return !!ModuleCatalog.get(moduleId as never)?.roles.includes(effectiveRole(auth));
}

function roleCanWrite(auth: AuthContext, collection: CollectionName) {
  if (auth.user.role === "super_admin" && !auth.impersonator) return collection === "institutions" || collection === "users";
  if (collection === "institutions") return auth.user.role === "admin";
  if (collection === "users") return ["admin", "teacher", "student", "parent"].includes(auth.user.role) && roleCanRead(auth, collection);
  const allowed = WRITE_ROLES[collection] ?? [];
  return allowed.includes(effectiveRole(auth)) && roleCanRead(auth, collection);
}

function assertCollectionAccess(auth: AuthContext, collection: CollectionName, write = false) {
  if (auth.user.mustChangePassword) throw new ForbiddenError("Change your temporary password before using the app");
  if (!(write ? roleCanWrite(auth, collection) : roleCanRead(auth, collection))) throw new ForbiddenError();
}

function parseInput(collection: CollectionName, input: unknown, partial = false) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ValidationError("A JSON object is required");
  const schema = z.object(schemas[collection]).strict();
  const validator = partial ? schema.partial() : schema;
  const parsed = validator.safeParse(input);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid data");
  return parsed.data as Record<string, unknown>;
}

function queryFromRequest(url: string): Query<RecordValue> {
  const raw = new URL(url).searchParams.get("q");
  if (!raw) return { limit: DEFAULT_QUERY_LIMIT, offset: 0 };
  if (raw.length > 8_192) throw new ValidationError("Query is too large");
  let query: unknown;
  try { query = JSON.parse(raw); } catch { throw new ValidationError("Invalid query JSON"); }
  if (!query || typeof query !== "object" || Array.isArray(query)) throw new ValidationError("Invalid query");
  const q = query as Record<string, unknown>;
  const where = q.where;
  if (where !== undefined && (!where || typeof where !== "object" || Array.isArray(where))) throw new ValidationError("Invalid query filter");
  const safeWhere: Record<string, unknown> = {};
  for (const [key, value] of Object.entries((where ?? {}) as Record<string, unknown>)) {
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(key) ||
      (Array.isArray(value) && (value.length > 500 || value.some((item) => item !== null && typeof item === "object"))) ||
      (value !== null && typeof value === "object" && !Array.isArray(value))) throw new ValidationError("Invalid query filter");
    safeWhere[key] = value;
  }
  const limit = q.limit === undefined ? DEFAULT_QUERY_LIMIT : Number(q.limit);
  const offset = q.offset === undefined ? 0 : Number(q.offset);
  if (!Number.isInteger(limit) || limit < 1 || limit > 500 || !Number.isInteger(offset) || offset < 0 || offset > 100_000) throw new ValidationError("Invalid query paging");
  let orderBy: Query<RecordValue>["orderBy"];
  if (q.orderBy !== undefined) {
    if (!q.orderBy || typeof q.orderBy !== "object") throw new ValidationError("Invalid sort order");
    const sort = q.orderBy as Record<string, unknown>;
    if (typeof sort.field !== "string" || !/^[A-Za-z][A-Za-z0-9]*$/.test(sort.field) || (sort.direction !== undefined && sort.direction !== "asc" && sort.direction !== "desc")) throw new ValidationError("Invalid sort order");
    orderBy = { field: sort.field, direction: sort.direction as "asc" | "desc" | undefined } as Query<RecordValue>["orderBy"];
  }
  return { where: safeWhere as Query<RecordValue>["where"], limit, offset, orderBy };
}

async function visibleRecords(
  auth: AuthContext,
  collection: CollectionName,
  records: RecordValue[],
  scope: Scope,
  repos: RepositoryFactory,
  publishedExamIds?: Set<string>,
) {
  let visible = records;
  if (collection === "users" && scope.allowedUserIds) visible = visible.filter((item) => scope.allowedUserIds!.includes(item.id));
  if (collection === "messages") visible = visible.filter((item) => item.fromId === auth.user.id || item.toId === auth.user.id);
  if (collection === "announcements" && (auth.user.role === "student" || auth.user.role === "parent")) {
    visible = visible.filter((item) => item.audience === "everyone" || item.audience === (auth.user.role === "student" ? "students" : "parents"));
    visible = visible.filter((item) => !item.classId || scope.classIds?.includes(String(item.classId)));
  }
  if (collection === "portfolio" && auth.user.role === "parent") visible = visible.filter((item) => item.visibleToFamily === true);
  if (collection === "attendance" && (auth.user.role === "student" || auth.user.role === "parent")) {
    const ids = new Set(scope.studentIds ?? []);
    visible = visible.map((item) => ({ ...item, entries: Object.fromEntries(Object.entries((item.entries ?? {}) as Record<string, unknown>).filter(([id]) => ids.has(id))) }));
  }
  if (collection === "examResults" && (auth.user.role === "student" || auth.user.role === "parent")) {
    const published = publishedExamIds ?? new Set((await repoFor(repos, "exams").findAll({
      where: { institutionId: auth.institution!.id, classId: scope.classIds ?? [], status: "published" },
    })).map((exam) => exam.id));
    visible = visible.filter((item) => published.has(String(item.examId)));
  }
  return visible.map((item) => {
    if (collection !== "users") return item;
    if (auth.user.role === "student" || auth.user.role === "parent") {
      if (item.id === auth.user.id) return publicUser(item as unknown as User) as unknown as RecordValue;
      const { id, createdAt, updatedAt, institutionId, name, role, status, classId, childIds } = item;
      return { id, createdAt, updatedAt, institutionId, name, role, status, classId, childIds } as RecordValue;
    }
    if (auth.user.role === "teacher" && item.id !== auth.user.id) {
      const { id, createdAt, updatedAt, institutionId, name, role, status, classId, rollNo, admissionNo, childIds, designation } = item;
      const safeUser = { id, createdAt, updatedAt, institutionId, name, role, status, classId, rollNo, admissionNo, childIds, designation };
      return (role === "parent" ? { ...safeUser, email: item.email, phone: item.phone } : safeUser) as RecordValue;
    }
    return publicUser(item as unknown as User) as unknown as RecordValue;
  });
}

function restrictIn(where: Record<string, unknown>, field: string, allowed: unknown[]) {
  const requested = where[field];
  const requestedValues = requested === undefined ? allowed : Array.isArray(requested) ? requested : [requested];
  where[field] = allowed.filter((value) => requestedValues.some((candidate) => Object.is(candidate, value)));
}

async function authorizedQuery(auth: AuthContext, collection: CollectionName, query: Query<RecordValue>, repos: RepositoryFactory) {
  assertCollectionAccess(auth, collection);
  const scope = await buildScope(auth, collection, repos);
  const where = { ...(query.where ?? {}), ...scope.where } as Query<RecordValue>["where"];
  let records: RecordValue[];
  let publishedExamIds: Set<string> | undefined;
  if (collection === "announcements" && (auth.user.role === "student" || auth.user.role === "parent")) {
    restrictIn(where as Record<string, unknown>, "audience", ["everyone", auth.user.role === "student" ? "students" : "parents"]);
    restrictIn(where as Record<string, unknown>, "classId", [null, ...(scope.classIds ?? [])]);
  }
  if (collection === "portfolio" && auth.user.role === "parent") {
    restrictIn(where as Record<string, unknown>, "visibleToFamily", [true]);
  }
  if (collection === "examResults" && (auth.user.role === "student" || auth.user.role === "parent")) {
    const exams = await repoFor(repos, "exams").findAll({
      where: { institutionId: auth.institution!.id, classId: scope.classIds ?? [], status: "published" },
    });
    publishedExamIds = new Set(exams.map((exam) => exam.id));
    restrictIn(where as Record<string, unknown>, "examId", [...publishedExamIds]);
  }
  if (collection === "messages") {
    const repo = repoFor(repos, collection);
    const candidateLimit = (query.offset ?? 0) + (query.limit ?? DEFAULT_QUERY_LIMIT);
    const [sent, received] = await Promise.all([
      repo.findAll({ where: { ...where, fromId: auth.user.id }, orderBy: query.orderBy, limit: candidateLimit }),
      repo.findAll({ where: { ...where, toId: auth.user.id }, orderBy: query.orderBy, limit: candidateLimit }),
    ]);
    records = [...new Map([...sent, ...received].map((item) => [item.id, item])).values()];
    records = applyQuery(records, { where: query.where, orderBy: query.orderBy, limit: query.limit, offset: query.offset });
  } else {
    records = await repoFor(repos, collection).findAll({ where, orderBy: query.orderBy, limit: query.limit, offset: query.offset });
  }
  const filtered = await visibleRecords(auth, collection, records, scope, repos, publishedExamIds);
  return filtered;
}

export async function listAuthorized(auth: AuthContext, collection: CollectionName, url: string, repos: RepositoryFactory) {
  const query = queryFromRequest(url);
  return authorizedQuery(auth, collection, query, repos);
}

export async function countAuthorized(auth: AuthContext, collection: CollectionName, url: string, repos: RepositoryFactory) {
  const query = queryFromRequest(url);
  assertCollectionAccess(auth, collection);
  const scope = await buildScope(auth, collection, repos);
  const where = { ...(query.where ?? {}), ...scope.where } as Query<RecordValue>["where"];
  const repository = repoFor(repos, collection);

  if (collection === "messages") {
    const allowedByFilter = (value: unknown) => value === undefined || (Array.isArray(value) ? value.includes(auth.user.id) : value === auth.user.id);
    const { fromId: requestedFrom, toId: requestedTo, ...commonWhere } = where ?? {};
    const sent = allowedByFilter(requestedFrom)
      ? await repository.count({ ...commonWhere, ...(requestedTo === undefined ? {} : { toId: requestedTo }), fromId: auth.user.id })
      : 0;
    const received = allowedByFilter(requestedTo)
      ? await repository.count({ ...commonWhere, ...(requestedFrom === undefined ? {} : { fromId: requestedFrom }), toId: auth.user.id })
      : 0;
    const overlap = allowedByFilter(requestedFrom) && allowedByFilter(requestedTo)
      ? await repository.count({ ...commonWhere, fromId: auth.user.id, toId: auth.user.id })
      : 0;
    return sent + received - overlap;
  }

  if (collection === "announcements" && (auth.user.role === "student" || auth.user.role === "parent")) {
    restrictIn(where as Record<string, unknown>, "audience", ["everyone", auth.user.role === "student" ? "students" : "parents"]);
    restrictIn(where as Record<string, unknown>, "classId", [null, ...(scope.classIds ?? [])]);
    return repository.count(where);
  }

  if (collection === "portfolio" && auth.user.role === "parent") {
    const familyFilter = query.where?.visibleToFamily;
    if (familyFilter === false || (Array.isArray(familyFilter) && !familyFilter.includes(true))) return 0;
    return repository.count({ ...where, visibleToFamily: true });
  }

  if (collection === "examResults" && (auth.user.role === "student" || auth.user.role === "parent")) {
    const exams = await repoFor(repos, "exams").findAll({
      where: { institutionId: auth.institution!.id, classId: scope.classIds ?? [], status: "published" },
    });
    const publishedIds = exams.map((exam) => exam.id);
    const requestedIds = query.where?.examId;
    const examIds = requestedIds === undefined
      ? publishedIds
      : (Array.isArray(requestedIds) ? requestedIds : [requestedIds]).filter((id) => publishedIds.includes(String(id)));
    if (!examIds.length) return 0;
    return repository.count({ ...where, examId: examIds });
  }

  return repository.count(where);
}

export async function listAuthorizedPage(auth: AuthContext, collection: CollectionName, url: string, repos: RepositoryFactory) {
  const params = new URL(url).searchParams;
  const page = Number(params.get("page") ?? 1);
  const pageSize = Number(params.get("pageSize") ?? DEFAULT_QUERY_LIMIT);
  if (!Number.isInteger(page) || page < 1 || page > 10_000 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100 || (page - 1) * pageSize > 100_000) {
    throw new ValidationError("Invalid page or page size");
  }
  const query = queryFromRequest(url);
  const total = await countAuthorized(auth, collection, url, repos);
  const items = await authorizedQuery(auth, collection, {
    ...query,
    orderBy: query.orderBy ?? { field: "id", direction: "asc" },
    limit: pageSize,
    offset: (page - 1) * pageSize,
  }, repos);
  return { items, page, pageSize, total, totalPages: Math.ceil(total / pageSize) };
}

export async function getAuthorized(auth: AuthContext, collection: CollectionName, id: string, repos: RepositoryFactory) {
  assertCollectionAccess(auth, collection);
  const record = await repoFor(repos, collection).findById(id);
  if (!record) return null;
  const scope = await buildScope(auth, collection, repos);
  const scoped = applyQuery([record], { where: scope.where as Query<RecordValue>["where"] });
  const visible = await visibleRecords(auth, collection, scoped, scope, repos);
  return visible[0] ?? null;
}

function assertTenantCreation(auth: AuthContext, collection: CollectionName, input: Record<string, unknown>) {
  if (collection === "institutions") {
    if (auth.user.role !== "super_admin" || auth.impersonator) throw new ForbiddenError();
    return;
  }
  if (collection === "users" && auth.user.role === "super_admin" && !auth.impersonator) {
    if (input.role !== "admin" || typeof input.institutionId !== "string") throw new ForbiddenError("Platform accounts can only create institution administrators");
    return;
  }
  if (!auth.institution?.id) throw new ForbiddenError();
  if (input.institutionId !== undefined && input.institutionId !== auth.institution.id) throw new ForbiddenError("Tenant cannot be changed");
}

function writableFields(auth: AuthContext, collection: CollectionName, input: Record<string, unknown>) {
  if (collection === "users") {
    const allowed = auth.user.role === "admin" || (auth.user.role === "super_admin" && !auth.impersonator)
      ? ["name", "email", "role", "phone", "status", "classId", "rollNo", "admissionNo", "dateOfBirth", "gender", "childIds", "designation", "subjects", "password"]
      : ["phone"];
    return Object.fromEntries(Object.entries(input).filter(([key]) => allowed.includes(key)));
  }
  if (collection === "institutions" && auth.user.role === "admin") {
    const allowed = ["name", "contactEmail", "phone", "city", "curriculum", "academicYear"];
    return Object.fromEntries(Object.entries(input).filter(([key]) => allowed.includes(key)));
  }
  if (auth.user.role === "teacher") {
    const teacherFields: Partial<Record<CollectionName, string[]>> = {
      attendance: ["classId", "date", "entries"], units: ["subjectId", "title", "framework", "centralIdea", "objectives", "inquiryQuestions", "assessmentPlan", "resources", "startDate", "durationWeeks", "status"],
      assignments: ["subjectId", "classId", "title", "instructions", "type", "dueDate", "maxPoints", "status"],
      submissions: ["assignmentId", "studentId", "content", "submittedAt", "status", "score", "feedback"],
      exams: ["name", "term", "classId", "subjectId", "date", "maxMarks", "status"], examResults: ["examId", "studentId", "marks", "remarks"],
      markCorrections: ["examId", "studentId", "oldMarks", "newMarks", "reason", "status"], markHistory: [],
      portfolio: ["studentId", "subjectId", "title", "body", "kind", "tags", "visibleToFamily", "likes"], announcements: ["title", "body", "audience", "classId"],
      messages: ["threadId", "toId", "body", "read"], notifications: ["userId", "title", "body", "link", "kind", "read"],
    };
    const allowed = teacherFields[collection] ?? [];
    return Object.fromEntries(Object.entries(input).filter(([key]) => allowed.includes(key)));
  }
  if (auth.user.role === "student") {
    const allowed: Partial<Record<CollectionName, string[]>> = { submissions: ["content"], portfolio: ["subjectId", "title", "body", "kind", "tags", "visibleToFamily", "likes"], messages: ["threadId", "toId", "body", "read"], notifications: ["read"], users: ["phone"] };
    return Object.fromEntries(Object.entries(input).filter(([key]) => (allowed[collection] ?? []).includes(key)));
  }
  if (auth.user.role === "parent") {
    const allowed: Partial<Record<CollectionName, string[]>> = { messages: ["threadId", "toId", "body", "read"], notifications: ["read"], portfolio: ["likes"], users: ["phone"] };
    return Object.fromEntries(Object.entries(input).filter(([key]) => (allowed[collection] ?? []).includes(key)));
  }
  return input;
}

async function validateOwnership(auth: AuthContext, collection: CollectionName, input: Record<string, unknown>, existing: RecordValue | null, repos: RepositoryFactory) {
  const scope = await buildScope(auth, collection, repos);
  if (existing) {
    const scoped = await getAuthorized(auth, collection, existing.id, repos);
    if (!scoped) throw new NotFoundError(collection, existing.id);
  }
  const role = auth.user.role;
  if (role === "teacher") {
    if (["attendance", "timetable", "assignments", "exams"].includes(collection) && !scope.classIds?.includes(String(input.classId ?? existing?.classId))) throw new ForbiddenError();
    if (["submissions", "examResults", "markCorrections", "markHistory", "portfolio"].includes(collection) && !scope.studentIds?.includes(String(input.studentId ?? existing?.studentId))) throw new ForbiddenError();
    const subjectId = input.subjectId ?? existing?.subjectId;
    if (["units", "timetable", "assignments", "exams"].includes(collection)) {
      if (typeof subjectId !== "string" || !scope.subjectIds?.includes(subjectId)) throw new ForbiddenError();
    }
    if (collection === "submissions") {
      const assignmentId = input.assignmentId ?? existing?.assignmentId;
      if (typeof assignmentId !== "string" || !scope.assignmentIds?.includes(assignmentId)) throw new ForbiddenError();
    }
    if (["examResults", "markCorrections", "markHistory"].includes(collection)) {
      const examId = input.examId ?? existing?.examId;
      if (typeof examId !== "string" || !scope.examIds?.includes(examId)) throw new ForbiddenError();
    }
    if (["announcements", "portfolio"].includes(collection) && existing && existing.authorId !== auth.user.id) throw new ForbiddenError();
    if (collection === "announcements") {
      const classId = input.classId ?? existing?.classId;
      if (classId && !scope.classIds?.includes(String(classId))) throw new ForbiddenError();
    }
    if (collection === "messages" && existing && existing.fromId !== auth.user.id && existing.toId !== auth.user.id) throw new ForbiddenError();
  }
  if (role === "student") {
    if (collection === "submissions" && (input.studentId ?? existing?.studentId) !== auth.user.id) throw new ForbiddenError();
    if (collection === "portfolio" && (input.studentId ?? existing?.studentId) !== auth.user.id) throw new ForbiddenError();
    if (collection === "portfolio" && existing && existing.authorId !== auth.user.id) throw new ForbiddenError();
    if (collection === "messages" && existing && existing.fromId !== auth.user.id && existing.toId !== auth.user.id) throw new ForbiddenError();
  }
  if (role === "parent" && collection === "messages" && existing && existing.fromId !== auth.user.id && existing.toId !== auth.user.id) throw new ForbiddenError();
  if (collection === "messages" && typeof input.toId === "string") {
    const recipient = await repoFor(repos, "users").findById(input.toId);
    if (!recipient || recipient.institutionId !== auth.institution?.id) throw new ForbiddenError();
    if ((role === "student" || role === "parent") && !["admin", "teacher"].includes(String(recipient.role))) throw new ForbiddenError();
    if (!existing && input.threadId !== [auth.user.id, input.toId].sort().join("__")) throw new ValidationError("Invalid conversation thread");
  }
  if (collection === "submissions" && typeof input.assignmentId === "string") {
    const assignment = await repoFor(repos, "assignments").findById(input.assignmentId);
    if (!assignment || assignment.institutionId !== auth.institution?.id || (role === "student" && assignment.status !== "published")) throw new ForbiddenError();
  }
}

async function validateReferences(auth: AuthContext, collection: CollectionName, input: Record<string, unknown>, repos: RepositoryFactory) {
  const institutionId = auth.institution?.id;
  const tenantMatch = async (name: CollectionName, id: unknown) => {
    if (typeof id !== "string") return null;
    const record = await repoFor(repos, name).findById(id);
    return record?.institutionId === institutionId ? record : null;
  };
  const userMatch = async (id: unknown) => {
    if (typeof id !== "string") return null;
    const user = await repoFor(repos, "users").findById(id);
    return user?.institutionId === institutionId ? user : null;
  };
  const requireTenant = async (name: CollectionName, id: unknown) => {
    if (id !== undefined && !(await tenantMatch(name, id))) throw new ValidationError(`Invalid ${name} reference`);
  };
  const requireUser = async (id: unknown, role?: User["role"]) => {
    if (id === undefined) return null;
    const user = await userMatch(id);
    if (!user || (role && user.role !== role)) throw new ValidationError("Invalid user reference");
    return user;
  };

  if (collection === "users") {
    await requireTenant("classes", input.classId);
    const childIds = Array.isArray(input.childIds) ? input.childIds : [];
    if (childIds.length) {
      if (input.role !== "parent") throw new ValidationError("Only parent accounts can be linked to students");
      for (const childId of childIds) await requireUser(childId, "student");
    }
  }
  if (collection === "subjects") {
    await requireTenant("classes", input.classId);
    await requireUser(input.teacherId, "teacher");
    await requireTenant("subjectCatalog", input.catalogId);
  }
  if (collection === "classes") await requireUser(input.homeroomTeacherId, "teacher");
  if (collection === "timetable" || collection === "attendance") await requireTenant("classes", input.classId);
  if (collection === "timetable") {
    const subject = await tenantMatch("subjects", input.subjectId);
    if (!subject || subject.classId !== input.classId) throw new ValidationError("Subject must belong to the selected class");
  }
  if (collection === "assignments" || collection === "exams") {
    const subject = await tenantMatch("subjects", input.subjectId);
    if (!subject || subject.classId !== input.classId) throw new ValidationError("Subject must belong to the selected class");
    await requireTenant("classes", input.classId);
  }
  if (collection === "units") await requireTenant("subjects", input.subjectId);
  if (collection === "submissions") {
    const assignment = await tenantMatch("assignments", input.assignmentId);
    if (!assignment) throw new ValidationError("Invalid assignment reference");
    const student = await requireUser(input.studentId, "student");
    if (!student || student.classId !== assignment.classId) throw new ValidationError("Student must belong to the assignment class");
    await requireUser(input.gradedBy, "teacher");
    if (typeof input.score === "number") {
      const maxPoints = typeof assignment.maxPoints === "number" ? assignment.maxPoints : Number.NaN;
      if (!Number.isFinite(maxPoints) || input.score < 0 || input.score > maxPoints) throw new ValidationError("Score is outside the assignment's allowed range");
    }
  }
  if (collection === "examResults" || collection === "markCorrections" || collection === "markHistory") {
    const exam = await tenantMatch("exams", input.examId);
    const student = await requireUser(input.studentId, "student");
    if (!exam || !student || student.classId !== exam.classId) throw new ValidationError("Student must belong to the exam class");
    if (collection === "examResults" && exam.status === "published" && !exam.editUnlocked) throw new ForbiddenError("Published results are locked");
  }
  if (collection === "portfolio" || collection === "invoices" || collection === "loans") {
    const studentId = collection === "portfolio" ? input.studentId : collection === "invoices" ? input.studentId : input.borrowerId;
    const student = await requireUser(studentId, "student");
    if (collection === "portfolio" && input.subjectId !== undefined) {
      const subject = await tenantMatch("subjects", input.subjectId);
      if (!subject || subject.classId !== student?.classId) throw new ValidationError("Portfolio subject must belong to the student's class");
    }
    if (collection === "loans") await requireTenant("books", input.bookId);
  }
  if (collection === "attendance" && input.entries && typeof input.entries === "object") {
    const classRecord = await tenantMatch("classes", input.classId);
    const entries = input.entries as Record<string, unknown>;
    const students = await repoFor(repos, "users").findAll({ where: { institutionId, role: "student", classId: classRecord?.id } });
    const allowed = new Set(students.map((student) => student.id));
    if (Object.keys(entries).some((id) => !allowed.has(id))) throw new ValidationError("Attendance may only include students in the selected class");
  }
  if (collection === "announcements") await requireTenant("classes", input.classId);
  if (collection === "notifications") await requireUser(input.userId);
  if (collection === "messages") await requireUser(input.toId);
}

function stampSystemFields(auth: AuthContext, collection: CollectionName, input: Record<string, unknown>, existing: RecordValue | null) {
  const output = { ...input };
  delete output.institutionId;
  delete output.id;
  delete output.createdAt;
  delete output.updatedAt;
  if (collection !== "institutions" && collection !== "users") output.institutionId = auth.institution!.id;
  if (collection === "users" && auth.user.role !== "super_admin") output.institutionId = auth.institution!.id;
  if (collection === "users" && !existing) output.status ??= "active";
  if (collection === "submissions" && auth.user.role === "student") {
    output.studentId = auth.user.id;
    output.status = "submitted";
    output.submittedAt = new Date().toISOString();
  }
  if (collection === "submissions" && auth.user.role === "teacher" && (output.score !== undefined || output.status === "graded")) {
    output.gradedBy = auth.user.id;
  }
  if (collection === "portfolio" && !existing) {
    output.authorId = auth.user.id;
    if (auth.user.role === "student") output.studentId = auth.user.id;
  }
  if (collection === "messages" && !existing) {
    output.fromId = auth.user.id;
    output.read = false;
  }
  if (collection === "announcements" && !existing) output.authorId = auth.user.id;
  if (collection === "assignments" && !existing) output.createdBy = auth.user.id;
  if (collection === "attendance") output.markedBy = auth.user.id;
  if (collection === "markCorrections" && !existing) {
    output.requestedBy = auth.user.id;
    output.status = "pending";
  }
  if (collection === "markHistory" && !existing) output.changedBy = auth.user.id;
  if (collection === "notifications" && auth.user.role !== "admin" && auth.user.role !== "teacher") output.userId = auth.user.id;
  return output;
}

export async function createAuthorized(auth: AuthContext, collection: CollectionName, rawInput: unknown, repos: RepositoryFactory) {
  assertCollectionAccess(auth, collection, true);
  if (collection === "loans") throw new ForbiddenError("Use the library checkout workflow");
  if (["examResults", "markCorrections", "markHistory"].includes(collection)) throw new ForbiddenError("Use the results workflow for this operation");
  if (collection === "institutions" && auth.user.role === "admin") throw new ForbiddenError();
  if (collection === "users" && auth.user.role !== "admin" && auth.user.role !== "super_admin") throw new ForbiddenError();
  const raw = rawInput as Record<string, unknown>;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ValidationError("A JSON object is required");
  assertTenantCreation(auth, collection, raw);
  let input = writableFields(auth, collection, raw);
  if (collection === "exams") delete input.editUnlocked;
  if (collection === "invoices") {
    input.paidAmount = 0;
    input.status = typeof input.dueDate === "string" && input.dueDate < isoDate() ? "overdue" : "unpaid";
    delete input.paidAt;
  }
  if (collection === "books") input.availableCopies = input.totalCopies;
  if (collection === "portfolio") input.likes = 0;
  input = Object.fromEntries(Object.entries(input).filter(([key]) => !["id", "createdAt", "updatedAt", "institutionId"].includes(key)));
  if (collection === "users" && typeof input.email === "string") input.email = input.email.trim().toLowerCase();
  if (collection === "institutions" && typeof input.contactEmail === "string") input.contactEmail = input.contactEmail.trim().toLowerCase();
  if (collection === "submissions" && auth.user.role === "student") input = { ...input, studentId: auth.user.id, status: "submitted", submittedAt: new Date().toISOString() };
  if (collection === "portfolio" && auth.user.role === "student") input = { ...input, studentId: auth.user.id, authorId: auth.user.id, likes: 0 };
  if (collection === "messages") input = { ...input, fromId: auth.user.id, read: false };
  if (collection === "announcements") input = { ...input, authorId: auth.user.id, publishedAt: new Date().toISOString() };
  if (collection === "assignments") input = { ...input, createdBy: auth.user.id };
  if (collection === "attendance") input = { ...input, markedBy: auth.user.id };
  if (collection === "markCorrections") input = { ...input, requestedBy: auth.user.id, status: "pending" };
  if (collection === "markHistory") input = { ...input, changedBy: auth.user.id };

  const parsed = parseInput(collection, input);
  if (collection === "users") {
    const password = parsed.password;
    delete parsed.password;
    if (typeof password !== "string" || password.length < 12) throw new ValidationError("New users need a password with at least 12 characters");
    parsed.passwordHash = await hashPassword(password);
    parsed.temporaryPasswordCiphertext = encryptTemporaryPassword(password);
    if (parsed.role === "super_admin") throw new ForbiddenError("Platform accounts are provisioned outside the public API");
    parsed.mustChangePassword = true;
    parsed.temporaryPasswordExpiresAt = new Date(Date.now() + TEMPORARY_PASSWORD_VALIDITY_MS).toISOString();
    const targetInstitutionId = auth.user.role === "super_admin" ? raw.institutionId : auth.institution?.id;
    if (typeof targetInstitutionId !== "string" || !await repoFor(repos, "institutions").findById(targetInstitutionId)) throw new ValidationError("A valid institution is required");
    parsed.institutionId = targetInstitutionId;
  }
  const stamped = stampSystemFields(auth, collection, parsed, null);
  if (collection === "submissions" && auth.user.role === "student") {
    const duplicate = await repoFor(repos, "submissions").findOne({
      institutionId: auth.institution!.id,
      assignmentId: stamped.assignmentId as string,
      studentId: auth.user.id,
    });
    if (duplicate) throw new ValidationError("A submission already exists for this assignment");
  }
  await validateOwnership(auth, collection, stamped, null, repos);
  await validateReferences(auth, collection, stamped, repos);
  if (collection === "markCorrections") {
    const exam = await repoFor(repos, "exams").findById(String(stamped.examId));
    if (auth.user.role !== "teacher" || !exam || exam.institutionId !== auth.institution?.id || exam.status !== "published") {
      throw new ForbiddenError("Corrections can only be requested by a teacher for a published exam");
    }
  }
  if (collection === "notifications" && auth.user.role !== "admin" && auth.user.role !== "teacher") throw new ForbiddenError();
  const created = await repoFor(repos, collection).create(stamped as never);
  if (collection === "users") return publicUser(created as unknown as User);
  return created;
}

export async function updateAuthorized(auth: AuthContext, collection: CollectionName, id: string, rawInput: unknown, repos: RepositoryFactory) {
  assertCollectionAccess(auth, collection, true);
  if (collection === "loans") throw new ForbiddenError("Use the library return workflow");
  if (["examResults", "markCorrections", "markHistory"].includes(collection)) throw new ForbiddenError("Use the results workflow for this operation");
  const repo = repoFor(repos, collection);
  const existing = await repo.findById(id);
  if (!existing) throw new NotFoundError(collection, id);
  const scoped = await getAuthorized(auth, collection, id, repos);
  if (!scoped) throw new NotFoundError(collection, id);
  const raw = rawInput as Record<string, unknown>;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ValidationError("A JSON object is required");
  if (raw.institutionId !== undefined && raw.institutionId !== auth.institution?.id) throw new ForbiddenError("Tenant cannot be changed");
  let input = writableFields(auth, collection, raw);
  if (collection === "exams") delete input.editUnlocked;
  if ((collection === "assignments" || collection === "exams") && "status" in input) {
    throw new ForbiddenError("Use the dedicated status workflow for this change");
  }
  if (collection === "invoices" && ["paidAmount", "status", "paidAt"].some((field) => field in input)) {
    throw new ForbiddenError("Payments must be recorded through the payment workflow");
  }
  if (collection === "books" && ["availableCopies", "totalCopies"].some((field) => field in input)) {
    throw new ForbiddenError("Library inventory changes must use the inventory workflow");
  }
  if (collection === "portfolio" && "likes" in input) {
    throw new ForbiddenError("Likes can only be changed through the like action");
  }
  if (collection === "submissions" && auth.user.role === "student" && existing.status === "graded") {
    throw new ForbiddenError("A graded submission cannot be changed");
  }
  if (collection === "messages") {
    const allowed = existing.fromId === auth.user.id ? ["body"] : existing.toId === auth.user.id ? ["read"] : [];
    input = Object.fromEntries(Object.entries(input).filter(([key]) => allowed.includes(key)));
  }
  if (collection === "users" && typeof input.email === "string") input.email = input.email.trim().toLowerCase();
  const parsed = parseInput(collection, input, true);
  if (collection === "invoices") {
    const amount = typeof parsed.amount === "number" ? parsed.amount : Number(existing.amount);
    const dueDate = typeof parsed.dueDate === "string" ? parsed.dueDate : String(existing.dueDate);
    const paidAmount = Number(existing.paidAmount);
    parsed.status = paidAmount >= amount ? "paid" : dueDate < isoDate() ? "overdue" : paidAmount > 0 ? "partial" : "unpaid";
  }
  if (collection === "users") {
    if (parsed.password !== undefined) throw new ValidationError("Use the password change endpoint");
    if (parsed.role === "super_admin") throw new ForbiddenError("Platform accounts cannot be created or assigned through this route");
    if (auth.user.role !== "admin" && id !== auth.user.id) throw new ForbiddenError();
  }
  await validateOwnership(auth, collection, parsed, existing, repos);
  if (collection === "messages" && existing.fromId !== auth.user.id && existing.toId !== auth.user.id) throw new ForbiddenError();
  if (collection === "markCorrections") {
    if (auth.user.role !== "admin" || existing.status !== "pending" || !["approved", "rejected"].includes(String(parsed.status))) throw new ForbiddenError();
    parsed.reviewedBy = auth.user.id;
    parsed.reviewedAt = new Date().toISOString();
  }
  if (collection === "markCorrections" && auth.user.role === "teacher") throw new ForbiddenError("Teachers may request corrections but cannot review them");
  if (collection === "examResults") {
    const examId = parsed.examId ?? existing.examId;
    const exam = typeof examId === "string" ? await repoFor(repos, "exams").findById(examId) : null;
    if (!exam || exam.institutionId !== auth.institution?.id || (exam.status === "published" && !exam.editUnlocked)) throw new ForbiddenError("Published results are locked");
  }
  await validateReferences(auth, collection, { ...existing, ...parsed }, repos);
  const stamped = stampSystemFields(auth, collection, parsed, existing);
  const updated = await repo.update(id, stamped as never);
  if (collection === "institutions" && updated.status === "suspended") {
    const institutionUsers = await repoFor(repos, "users").findAll({ where: { institutionId: id } });
    await Promise.all(institutionUsers.map((user) => deleteSessionsForUser(user.id)));
  }
  if (collection === "users") {
    if (updated.status === "inactive") await deleteSessionsForUser(id);
    return publicUser(updated as unknown as User);
  }
  return updated;
}

export async function deleteAuthorized(auth: AuthContext, collection: CollectionName, id: string, repos: RepositoryFactory) {
  assertCollectionAccess(auth, collection, true);
  if (collection === "loans") throw new ForbiddenError("Loans cannot be deleted through the collection API");
  if (collection === "books") throw new ForbiddenError("Use the library workflow to remove a book");
  if (["exams", "examResults", "markCorrections", "markHistory"].includes(collection)) throw new ForbiddenError("Use the results workflow for this operation");
  if (collection === "messages") throw new ForbiddenError("Messages cannot be deleted through the collection API");
  if (collection === "institutions") throw new ForbiddenError("Use the institution deletion operation");
  if (collection === "users" && auth.user.role !== "admin" && auth.user.role !== "super_admin") throw new ForbiddenError();
  const record = await getAuthorized(auth, collection, id, repos);
  if (!record) throw new NotFoundError(collection, id);
  if (collection === "submissions" && auth.user.role === "student") throw new ForbiddenError("Students cannot delete submitted work");
  if (["announcements", "portfolio"].includes(collection) && auth.user.role !== "admin" && record.authorId !== auth.user.id) throw new ForbiddenError();
  if (collection === "users" && auth.user.id === id) throw new ForbiddenError("You cannot delete your own account");
  if (collection === "users") await deleteSessionsForUser(id);
  await repoFor(repos, collection).delete(id);
}

export async function readJsonBody(request: Request, maxBytes = 1_048_576): Promise<unknown> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > maxBytes) throw new ValidationError("Request body is too large");
  if (!request.body) throw new ValidationError("Invalid JSON body");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw new ValidationError("Request body is too large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const text = new TextDecoder().decode(body);
  try { return JSON.parse(text) as unknown; } catch { throw new ValidationError("Invalid JSON body"); }
}

export function isTenantCollection(collection: CollectionName) {
  return TENANT_COLLECTIONS.includes(collection as never);
}
