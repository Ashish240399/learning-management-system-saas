import { beforeEach, describe, expect, it } from "vitest";
import { createContainer, type ServiceContainer } from "../container";
import type { Subject, Weekday } from "../domain/types";

/**
 * Teacher double-booking rules for the timetable.
 * All periods share one bell schedule, so "same day + same period number"
 * means "same time" across every section.
 */

let c: ServiceContainer;
let ids: { priya: string; rahul: string; g6a: string; g6b: string; g7a: string };
let sub: Record<string, Subject>;

const MON = 1 as Weekday;
const TUE = 2 as Weekday;

beforeEach(async () => {
  c = createContainer("memory");
  const inst = await c.repos.get("institutions").create({
    name: "Test School", slug: "test", type: "k12", plan: "enterprise", status: "active", enabledModules: [],
    contactEmail: "a@test.edu", academicYear: "2026-27", logoColor: "#000", seatLimit: 100,
  });
  c.tenant.set(inst.id);
  const priya = await c.people.addPerson({ name: "Priya Sharma", email: "priya@test.edu", role: "teacher" });
  const rahul = await c.people.addPerson({ name: "Rahul Verma", email: "rahul@test.edu", role: "teacher" });
  const mk = (name: string, section: string, grade: number) => c.classes.create({ name, section, grade, capacity: 30 });
  const [g6a, g6b, g7a] = await Promise.all([mk("Grade 6", "A", 6), mk("Grade 6", "B", 6), mk("Grade 7", "A", 7)]);
  ids = { priya: priya.id, rahul: rahul.id, g6a: g6a.id, g6b: g6b.id, g7a: g7a.id };

  const subject = (name: string, classId: string, teacherId?: string) =>
    c.subjects.create({ name, code: name.slice(0, 3), classId, teacherId, color: "#000", weeklyPeriods: 5 });
  sub = {
    math6a: await subject("Mathematics", g6a.id, priya.id),
    math6b: await subject("Mathematics", g6b.id, priya.id),
    sci6a: await subject("Science", g6a.id, rahul.id),
    sci6b: await subject("Science", g6b.id, rahul.id),
    sci7a: await subject("Science", g7a.id, priya.id), // Priya teaches two subjects
    art6b: await subject("Art", g6b.id), // no teacher yet
  };
});

describe("placing a subject in a period", () => {
  it("rejects a teacher who is already teaching another section at that time", async () => {
    await c.scheduling.setSlot(ids.g6a, MON, 1, sub.math6a.id);
    await expect(c.scheduling.setSlot(ids.g6b, MON, 1, sub.math6b.id)).rejects.toThrow(/already teaching another class in Mon P1/);
  });

  it("catches the clash even when the teacher's other class is a different subject", async () => {
    await c.scheduling.setSlot(ids.g7a, MON, 2, sub.sci7a.id); // Priya, Science, Grade 7
    await expect(c.scheduling.setSlot(ids.g6a, MON, 2, sub.math6a.id)).rejects.toThrow(); // Priya, Maths, Grade 6
  });

  it("allows the same teacher in a different period or on a different day", async () => {
    await c.scheduling.setSlot(ids.g6a, MON, 1, sub.math6a.id);
    await expect(c.scheduling.setSlot(ids.g6b, MON, 2, sub.math6b.id)).resolves.toBeTruthy();
    await expect(c.scheduling.setSlot(ids.g6b, TUE, 1, sub.math6b.id)).resolves.toBeTruthy();
  });

  it("allows a different teacher in the same period", async () => {
    await c.scheduling.setSlot(ids.g6a, MON, 1, sub.math6a.id);
    await expect(c.scheduling.setSlot(ids.g6b, MON, 1, sub.sci6b.id)).resolves.toBeTruthy();
  });

  it("changing a period in the same section never clashes with the subject it replaces", async () => {
    await c.scheduling.setSlot(ids.g6a, MON, 1, sub.math6a.id);
    await expect(c.scheduling.setSlot(ids.g6a, MON, 1, sub.sci6a.id)).resolves.toBeTruthy(); // Maths → Science
    await expect(c.scheduling.setSlot(ids.g6a, MON, 1, sub.math6a.id)).resolves.toBeTruthy(); // and back
    expect((await c.timetable.forClass(ids.g6a)).length).toBe(1);
  });

  it("re-saving the same subject in the same cell is allowed", async () => {
    await c.scheduling.setSlot(ids.g6a, MON, 1, sub.math6a.id);
    await expect(c.scheduling.setSlot(ids.g6a, MON, 1, sub.math6a.id)).resolves.toBeTruthy();
  });

  it("frees the teacher once their other period is cleared or changed", async () => {
    await c.scheduling.setSlot(ids.g6a, MON, 1, sub.math6a.id);
    await expect(c.scheduling.setSlot(ids.g6b, MON, 1, sub.math6b.id)).rejects.toThrow();
    await c.scheduling.setSlot(ids.g6a, MON, 1, sub.sci6a.id); // Grade 6 A now has Science (Rahul)
    await expect(c.scheduling.setSlot(ids.g6b, MON, 1, sub.math6b.id)).resolves.toBeTruthy();
  });

  it("clearing a period is always allowed", async () => {
    await c.scheduling.setSlot(ids.g6a, MON, 1, sub.math6a.id);
    await expect(c.scheduling.setSlot(ids.g6a, MON, 1, null)).resolves.toBeNull();
  });

  it("a subject without a teacher can go anywhere", async () => {
    await c.scheduling.setSlot(ids.g6a, MON, 1, sub.math6a.id);
    await expect(c.scheduling.setSlot(ids.g6b, MON, 1, sub.art6b.id)).resolves.toBeTruthy();
  });

  it("swapping two periods: the move is refused if the teacher is busy at the new time", async () => {
    // Grade 6 A: Maths P1, Science P2. Rahul (Science) also teaches Grade 6 B in P1.
    await c.scheduling.setSlot(ids.g6a, MON, 1, sub.math6a.id);
    await c.scheduling.setSlot(ids.g6a, MON, 2, sub.sci6a.id);
    await c.scheduling.setSlot(ids.g6b, MON, 1, sub.sci6b.id);
    // Moving Science into Grade 6 A P1 would put Rahul in two rooms at once.
    await expect(c.scheduling.setSlot(ids.g6a, MON, 1, sub.sci6a.id)).rejects.toThrow(/Science/);
    // The refused change left the timetable untouched.
    const p1 = (await c.timetable.forClass(ids.g6a)).find((s) => s.day === MON && s.period === 1);
    expect(p1?.subjectId).toBe(sub.math6a.id);
  });

  it("re-checks against fresh data, so a stale screen in another tab can't double-book", async () => {
    // Tab 1 loaded the timetable while Mon P1 was free everywhere…
    const staleSlots = await c.timetable.list();
    // …meanwhile tab 2 puts Priya in Grade 6 B at Mon P1.
    await c.scheduling.setSlot(ids.g6b, MON, 1, sub.math6b.id);
    expect(staleSlots).toHaveLength(0);
    // Tab 1 now tries to give Priya Grade 6 A at the same time.
    await expect(c.scheduling.setSlot(ids.g6a, MON, 1, sub.math6a.id)).rejects.toThrow();
  });
});

describe("changing a subject's teacher", () => {
  beforeEach(async () => {
    await c.scheduling.setSlot(ids.g6a, MON, 1, sub.math6a.id); // Priya
    await c.scheduling.setSlot(ids.g6b, MON, 1, sub.sci6b.id); // Rahul
    await c.scheduling.setSlot(ids.g6b, MON, 3, sub.art6b.id); // unassigned
  });

  it("rejects a teacher who is busy in one of the subject's periods", async () => {
    // Giving Grade 6 A Maths to Rahul clashes with his Grade 6 B Science at Mon P1.
    await expect(c.scheduling.assignTeacher(sub.math6a.id, ids.rahul)).rejects.toThrow(/Mon P1/);
    expect((await c.subjects.get(sub.math6a.id)).teacherId).toBe(ids.priya);
  });

  it("allows a teacher who is free in all of the subject's periods", async () => {
    await expect(c.scheduling.assignTeacher(sub.art6b.id, ids.priya)).resolves.toBeTruthy();
  });

  it("keeping the same teacher is allowed", async () => {
    await expect(c.scheduling.assignTeacher(sub.math6a.id, ids.priya)).resolves.toBeTruthy();
  });

  it("removing the teacher is allowed", async () => {
    await expect(c.scheduling.assignTeacher(sub.math6a.id, undefined)).resolves.toBeTruthy();
  });

  it("after a teacher change, that teacher's new periods are protected too", async () => {
    await c.scheduling.assignTeacher(sub.art6b.id, ids.priya); // Priya now has Art in 6 B at Mon P3
    await expect(c.scheduling.setSlot(ids.g7a, MON, 3, sub.sci7a.id)).rejects.toThrow(); // Priya's Grade 7 Science
  });
});

describe("existing clashes (legacy data)", () => {
  it("are detected so the timetable can highlight them", async () => {
    // Bypass the rule by writing raw slots, as old data might.
    await c.timetable.create({ classId: ids.g6a, day: MON, period: 4, subjectId: sub.math6a.id });
    await c.timetable.create({ classId: ids.g6b, day: MON, period: 4, subjectId: sub.math6b.id });
    const subjects = new Map((await c.subjects.list()).map((s) => [s.id, s]));
    const { SchedulingService } = await import("../services/scheduling.service");
    expect(SchedulingService.existingClashes(await c.timetable.list(), subjects).size).toBe(2);
  });
});
