import { beforeEach, describe, expect, it } from "vitest";
import { createContainer, type ServiceContainer } from "../container";
import { runMigrations } from "../seed/migrations";
import type { Weekday } from "../domain/types";

let c: ServiceContainer;
let g6a: string, g6b: string, g7a: string, teacher: string;

beforeEach(async () => {
  c = createContainer("memory");
  const inst = await c.repos.get("institutions").create({
    name: "Test School", slug: "test", type: "k12", plan: "enterprise", status: "active", enabledModules: [],
    contactEmail: "a@test.edu", academicYear: "2026-27", logoColor: "#000", seatLimit: 100,
  });
  c.tenant.set(inst.id);
  teacher = (await c.people.addPerson({ name: "Priya Sharma", email: "priya@test.edu", role: "teacher" })).id;
  g6a = (await c.classes.create({ name: "Grade 6", section: "A", grade: 6, capacity: 30 })).id;
  g6b = (await c.classes.create({ name: "Grade 6", section: "B", grade: 6, capacity: 30 })).id;
  g7a = (await c.classes.create({ name: "Grade 7", section: "A", grade: 7, capacity: 30 })).id;
});

describe("school-wide subject list", () => {
  it("rejects duplicate names regardless of case/spacing, and duplicate codes", async () => {
    await c.subjectAdmin.catalog.add({ name: "Mathematics", code: "mat" });
    await expect(c.subjectAdmin.catalog.add({ name: "  mathematics ", code: "MTH" })).rejects.toThrow(/already exists/);
    await expect(c.subjectAdmin.catalog.add({ name: "Maths Lab", code: "MAT" })).rejects.toThrow(/already used/);
  });

  it("renaming a subject renames it in every section", async () => {
    const m = await c.subjectAdmin.catalog.add({ name: "Maths", code: "MAT" });
    await c.subjectAdmin.addToSections(m.id, [g6a, g7a]);
    await c.subjectAdmin.editCatalogSubject(m.id, { name: "Mathematics", code: "MTH" });
    const subs = await c.subjects.list();
    expect(subs.map((s) => s.name)).toEqual(["Mathematics", "Mathematics"]);
    expect(subs.map((s) => s.code).sort()).toEqual(["MTH6A", "MTH7A"]);
  });

  it("can't delete a list entry that sections still use", async () => {
    const m = await c.subjectAdmin.catalog.add({ name: "Art", code: "ART" });
    await c.subjectAdmin.addToSections(m.id, [g6a]);
    await expect(c.subjectAdmin.removeCatalogSubject(m.id)).rejects.toThrow(/Still taught/);
  });
});

describe("adding to many sections", () => {
  it("creates one subject per ticked section with teacher and periods", async () => {
    const m = await c.subjectAdmin.catalog.add({ name: "Science", code: "SCI" });
    const { created, skipped } = await c.subjectAdmin.addToSections(m.id, [g6a, g6b, g7a], { teacherId: teacher, weeklyPeriods: 4 });
    expect(created).toHaveLength(3);
    expect(skipped).toHaveLength(0);
    expect(created.every((s) => s.teacherId === teacher && s.weeklyPeriods === 4 && s.catalogId === m.id)).toBe(true);
  });

  it("skips sections that already have it (no duplicates)", async () => {
    const m = await c.subjectAdmin.catalog.add({ name: "Science", code: "SCI" });
    await c.subjectAdmin.addToSections(m.id, [g6a]);
    const { created, skipped } = await c.subjectAdmin.addToSections(m.id, [g6a, g6b]);
    expect(created).toHaveLength(1);
    expect(skipped).toEqual([{ classId: g6a, reason: "already has this subject" }]);
    expect(await c.subjects.count({ classId: g6a })).toBe(1);
  });

  it("re-adding an archived subject restores it instead of duplicating", async () => {
    const m = await c.subjectAdmin.catalog.add({ name: "Hindi", code: "HIN" });
    const [s] = (await c.subjectAdmin.addToSections(m.id, [g6a])).created;
    await c.subjectAdmin.archive(s.id);
    const { created } = await c.subjectAdmin.addToSections(m.id, [g6a]);
    expect(created[0].id).toBe(s.id);
    expect(created[0].archived).toBe(false);
  });
});

describe("removing a subject from a section", () => {
  let subjectId: string;
  beforeEach(async () => {
    const m = await c.subjectAdmin.catalog.add({ name: "English", code: "ENG" });
    subjectId = (await c.subjectAdmin.addToSections(m.id, [g6a], { teacherId: teacher })).created[0].id;
    await c.scheduling.setSlot(g6a, 1 as Weekday, 1, subjectId);
  });

  it("a subject used only in the timetable can be removed; its periods are freed", async () => {
    const impact = await c.subjectAdmin.impact(subjectId);
    expect(impact).toMatchObject({ timetableSlots: 1, hasRecords: false });
    await c.subjectAdmin.remove(subjectId);
    expect(await c.subjects.find(subjectId)).toBeNull();
    expect(await c.timetable.count()).toBe(0);
  });

  it("refuses to delete a subject with student records unless confirmed", async () => {
    const a = await c.assignments.create({ subjectId, classId: g6a, title: "Essay", instructions: "", type: "homework", dueDate: "2026-12-01", maxPoints: 10, status: "published" });
    await c.submissions.create({ assignmentId: a.id, studentId: "s1", content: "x", status: "submitted" });
    const e = await c.exams.create({ name: "Unit Test", term: "T1", classId: g6a, subjectId, date: "2026-12-01", maxMarks: 50, status: "scheduled" });
    await c.exams.recordMarks(e.id, { s1: 40 });

    const impact = await c.subjectAdmin.impact(subjectId);
    expect(impact).toMatchObject({ assignments: 1, submissions: 1, exams: 1, examResults: 1, hasRecords: true });
    await expect(c.subjectAdmin.remove(subjectId)).rejects.toThrow(/Archive it/);
    expect(await c.subjects.find(subjectId)).not.toBeNull();

    await c.subjectAdmin.remove(subjectId, { deleteRecords: true });
    expect(await c.subjects.find(subjectId)).toBeNull();
    expect(await c.assignments.count()).toBe(0);
    expect(await c.submissions.count()).toBe(0);
    expect(await c.exams.count()).toBe(0);
    expect(await c.exams.results.count()).toBe(0);
  });

  it("archiving keeps history but frees the timetable", async () => {
    await c.assignments.create({ subjectId, classId: g6a, title: "Essay", instructions: "", type: "homework", dueDate: "2026-12-01", maxPoints: 10, status: "published" });
    await c.subjectAdmin.archive(subjectId);
    expect((await c.subjects.get(subjectId)).archived).toBe(true);
    expect(await c.assignments.count()).toBe(1);
    expect(await c.timetable.count()).toBe(0);
    await c.subjectAdmin.restore(subjectId);
    expect((await c.subjects.get(subjectId)).archived).toBe(false);
  });
});

describe("migration of older data", () => {
  it("links existing section subjects to one list entry per name", async () => {
    const raw = (name: string, classId: string) => c.subjects.create({ name, code: "X", classId, color: "#000", weeklyPeriods: 5 });
    await raw("Mathematics", g6a);
    await raw("mathematics ", g6b);
    await raw("Science", g6a);
    await runMigrations(c.repos);
    await runMigrations(c.repos); // idempotent
    const catalog = await c.subjectAdmin.catalog.list();
    expect(catalog.map((x) => x.name).sort()).toEqual(["Mathematics", "Science"]);
    const subs = await c.subjects.list();
    expect(subs.every((s) => s.catalogId)).toBe(true);
    expect(new Set(subs.filter((s) => s.name === "Mathematics").map((s) => s.catalogId)).size).toBe(1);
  });
});
