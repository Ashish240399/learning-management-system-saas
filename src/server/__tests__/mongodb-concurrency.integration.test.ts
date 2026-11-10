import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { vi } from "vitest";
import { ServiceContainer } from "@/core/container";
import { InMemoryStore } from "@/core/infrastructure/key-value-store";
import type { ModuleId } from "@/core/domain/types";
import { MongoClient } from "mongodb";
import { MongoRepositoryFactory } from "@/server/mongodb-repository";

vi.mock("server-only", () => ({}));

const testUri = process.env.MONGODB_TEST_URI;
const testDatabasePrefix = process.env.MONGODB_TEST_DATABASE;
const configured = Boolean(testUri && testDatabasePrefix);
const metrics: Array<{ name: string; wallMs: number; p50Ms: number; p95Ms: number; p99Ms: number; poolWaitP95Ms: number }> = [];
const poolWaits: number[] = [];
const pendingPoolCheckouts = new Map<string, number[]>();

function percentile(values: number[], p: number) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];
}

async function measured<T>(name: string, operations: Array<() => Promise<T>>) {
  const start = performance.now();
  const latencies: number[] = [];
  const results = await Promise.allSettled(operations.map(async (operation) => {
    const operationStart = performance.now();
    try {
      return await operation();
    } finally {
      latencies.push(performance.now() - operationStart);
    }
  }));
  const relevantPoolWaits = poolWaits.splice(0);
  metrics.push({
    name,
    wallMs: performance.now() - start,
    p50Ms: percentile(latencies, 0.50),
    p95Ms: percentile(latencies, 0.95),
    p99Ms: percentile(latencies, 0.99),
    poolWaitP95Ms: percentile(relevantPoolWaits, 0.95),
  });
  return results;
}

describe.skipIf(!configured)("MongoDB concurrent staging checks", () => {
  let client: MongoClient;
  let repositories: MongoRepositoryFactory;
  let databaseName: string;

  beforeAll(async () => {
    if (!testDatabasePrefix || !/(test|staging)/i.test(testDatabasePrefix)) {
      throw new Error("MONGODB_TEST_DATABASE must name a dedicated test or staging database prefix.");
    }
    if (testDatabasePrefix === process.env.MONGODB_DATABASE) {
      throw new Error("MONGODB_TEST_DATABASE must differ from MONGODB_DATABASE.");
    }
    client = new MongoClient(testUri!, { maxPoolSize: 10, waitQueueTimeoutMS: 30_000 });
    client.on("connectionCheckOutStarted", (event) => {
      const queue = pendingPoolCheckouts.get(event.address) ?? [];
      queue.push(performance.now());
      pendingPoolCheckouts.set(event.address, queue);
    });
    client.on("connectionCheckedOut", (event) => {
      const queue = pendingPoolCheckouts.get(event.address);
      const start = queue?.shift();
      if (start !== undefined) poolWaits.push(performance.now() - start);
    });
    await client.connect();
    databaseName = `${testDatabasePrefix}_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
    repositories = new MongoRepositoryFactory(client.db(databaseName), client);
  }, 30_000);

  afterAll(async () => {
    if (client && databaseName) await client.db(databaseName).dropDatabase();
    if (client) await client.close();
    if (metrics.length) console.info("MongoDB concurrency measurements", JSON.stringify(metrics));
  }, 30_000);

  async function school(modules: ModuleId[] = ["assignments", "exams", "fees", "library", "portfolio"]) {
    const id = randomUUID();
    const institution = await repositories.get("institutions").create({
      name: `Concurrency ${id.slice(0, 8)}`,
      slug: `concurrency-${id}`,
      type: "k12",
      plan: "enterprise",
      status: "active",
      enabledModules: modules,
      contactEmail: `${id}@test.invalid`,
      academicYear: "2026-27",
      logoColor: "#000000",
      seatLimit: 500,
    });
    const container = new ServiceContainer(repositories, new InMemoryStore());
    container.tenant.set(institution.id);
    const cls = await container.classes.create({ name: "Grade 6", section: "A", grade: 6, capacity: 100 });
    const admin = await container.people.addPerson({ name: "Admin User", email: `admin-${id}@test.invalid`, role: "admin" });
    const teacher = await container.people.addPerson({ name: "Teacher User", email: `teacher-${id}@test.invalid`, role: "teacher" });
    const student = await container.people.addPerson({ name: "Student User", email: `student-${id}@test.invalid`, role: "student", classId: cls.id });
    const subject = await container.subjects.create({ name: "Mathematics", code: `M-${id.slice(0, 8)}`, classId: cls.id, teacherId: teacher.id, color: "#000000", weeklyPeriods: 4 });
    return { id, institution, container, cls, admin, teacher, student, subject };
  }

  function inTransaction<T>(collections: Parameters<NonNullable<typeof repositories.withTransaction>>[0], operation: (container: ServiceContainer) => Promise<T>) {
    return repositories.withTransaction(collections, async (txRepos) => operation(new ServiceContainer(txRepos, new InMemoryStore())));
  }

  it("records only one winning payment when concurrent requests compete for the remaining balance", async () => {
    const { container, student } = await school(["fees"]);
    const invoice = await container.fees.raise({ studentId: student.id, title: "Tuition", category: "tuition", amount: 100, dueDate: "2099-01-01" });
    const results = await measured("payments x 20", Array.from({ length: 20 }, () => () => container.fees.recordPayment(invoice.id, 60)));
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect((await container.fees.get(invoice.id)).paidAmount).toBe(60);
  });

  it("does not issue more loans than the last available copy", async () => {
    const { container, student } = await school(["library"]);
    const book = await container.library.addBook({ title: "One copy", author: "Author", category: "Test", totalCopies: 1 });
    const results = await measured("last-copy checkout x 20", Array.from({ length: 20 }, () => () =>
      inTransaction(["institutions", "books", "loans"], (tx) => {
        tx.tenant.set(container.tenant.require());
        return tx.library.issue(book.id, student.id);
      }),
    ));
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect((await container.library.get(book.id)).availableCopies).toBe(0);
    expect(await container.library.activeLoans()).toHaveLength(1);
  });

  it("keeps one submission per assignment/student and uses the natural-key query index", async () => {
    const { container, cls, student } = await school(["assignments"]);
    const assignment = await container.assignments.create({
      title: "Concurrent work", instructions: "Submit one answer", type: "homework", subjectId: "subject", classId: cls.id,
      dueDate: "2099-01-01", maxPoints: 10, status: "published",
    });
    const results = await measured("submissions x 20", Array.from({ length: 20 }, (_, index) => () =>
      container.assignments.submit(assignment.id, student.id, `Answer ${index}`),
    ));
    expect(results.every((result) => result.status === "fulfilled")).toBe(true);
    expect(await container.submissions.count({ assignmentId: assignment.id, studentId: student.id })).toBe(1);
    const plan = await client.db(databaseName).collection("submissions")
      .find({ institutionId: (await container.repos.get("assignments").findById(assignment.id))?.institutionId, assignmentId: assignment.id, studentId: student.id })
      .limit(1)
      .explain("executionStats");
    expect(JSON.stringify(plan.queryPlanner.winningPlan)).toContain("submission_assignment_student_unique");
    expect(plan.executionStats.totalDocsExamined).toBeLessThanOrEqual(1);
  });

  it("batch saves concurrent mark sheets without duplicate exam/student results", async () => {
    const { container, cls, subject, id, student } = await school(["exams"]);
    const exam = await container.exams.create({ name: "Concurrent exam", term: "T1", classId: cls.id, subjectId: subject.id, date: "2026-12-01", maxMarks: 100, status: "scheduled" });
    const additionalStudents = await Promise.all(Array.from({ length: 29 }, (_, index) =>
      container.people.addPerson({ name: `Student ${index + 2}`, email: `student-${id}-${index}@test.invalid`, role: "student", classId: cls.id }),
    ));
    const students = [student.id, ...additionalStudents.map((record) => record.id)];
    const results = await measured("mark sheets x 8, 30 marks each", Array.from({ length: 8 }, (_, sheet) => () =>
      inTransaction(["institutions", "exams", "examResults"], (tx) => {
        tx.tenant.set(container.tenant.require());
        return tx.exams.recordMarks(exam.id, Object.fromEntries(students.map((student, index) => [student, (sheet * 7 + index) % 100])));
      }),
    ));
    expect(results.every((result) => result.status === "fulfilled")).toBe(true);
    const finalResults = await container.exams.resultsFor(exam.id);
    expect(finalResults).toHaveLength(students.length);
    expect(new Set(finalResults.map((result) => result.studentId)).size).toBe(students.length);
  });

  it("commits only one approval, mark update, and audit row for concurrent correction reviews", async () => {
    const { container, cls, subject, admin, teacher, student } = await school(["exams"]);
    const exam = await container.exams.create({ name: "Correction exam", term: "T1", classId: cls.id, subjectId: subject.id, date: "2026-12-01", maxMarks: 100, status: "scheduled" });
    await container.exams.recordMarks(exam.id, { [student.id]: 70 });
    await container.results.publish(exam.id);
    const correction = await inTransaction(
      ["institutions", "users", "subjects", "exams", "examResults", "markCorrections", "markHistory", "notifications"],
      (tx) => {
        tx.tenant.set(container.tenant.require());
        return tx.results.requestCorrection({ examId: exam.id, studentId: student.id, newMarks: 85, reason: "Concurrent review" }, { id: teacher.id, role: "teacher" });
      },
    );
    const reviews = await measured("correction approval x 2", [0, 1].map(() => () => inTransaction(
      ["institutions", "users", "subjects", "exams", "examResults", "markCorrections", "markHistory", "notifications"],
      (tx) => {
        tx.tenant.set(container.tenant.require());
        return tx.results.reviewCorrection(correction.id, "approved", { id: admin.id, role: "admin" });
      },
    )));
    expect(reviews.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect((await container.exams.resultsFor(exam.id)).find((result) => result.studentId === student.id)?.marks).toBe(85);
    expect(await container.results.history.count({ examId: exam.id, correctionId: correction.id })).toBe(1);
    expect((await container.results.corrections.get(correction.id)).status).toBe("approved");
  });
});
