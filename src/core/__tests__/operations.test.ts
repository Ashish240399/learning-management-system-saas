import { describe, expect, it } from "vitest";
import { AttendanceService } from "../services/academics.service";
import { addDays, isoDate } from "../infrastructure/dates";
import { FeeService } from "../services/operations.service";
import type { AttendanceRecord } from "../domain/types";
import { createInstitution, createSchool } from "./test-support";

describe("attendance", () => {
  it("upserts one register per class and date and rejects future attendance", async () => {
    const { c } = await createSchool();
    const cls = await c.classes.create({ name: "Grade 3", section: "A", grade: 3, capacity: 20 });
    const first = await c.attendance.mark(cls.id, isoDate(), { s1: "present", s2: "absent" }, "teacher-1");
    const updated = await c.attendance.mark(cls.id, isoDate(), { s1: "late" }, "teacher-2");

    expect(updated.id).toBe(first.id);
    expect(updated.entries).toEqual({ s1: "late" });
    expect(updated.markedBy).toBe("teacher-2");
    await expect(c.attendance.mark(cls.id, addDays(1), {}, "teacher-1")).rejects.toThrow(/future date/);
  });

  it("keeps one class/day attendance record when teachers mark concurrently", async () => {
    const { c } = await createSchool();
    const cls = await c.classes.create({ name: "Grade 3", section: "A", grade: 3, capacity: 20 });
    await Promise.all([
      c.attendance.mark(cls.id, isoDate(), { s1: "present" }, "teacher-1"),
      c.attendance.mark(cls.id, isoDate(), { s1: "late" }, "teacher-2"),
      c.attendance.mark(cls.id, isoDate(), { s2: "absent" }, "teacher-3"),
    ]);
    expect(await c.attendance.count({ classId: cls.id })).toBe(1);
  });

  it("summarizes every attendance status and safely handles empty registers", () => {
    const record = (id: string, entries: AttendanceRecord["entries"]): AttendanceRecord => ({
      id,
      institutionId: "school-1",
      classId: "class-1",
      date: "2026-11-01",
      entries,
      createdAt: "2026-11-01T00:00:00.000Z",
      updatedAt: "2026-11-01T00:00:00.000Z",
    });
    const records = [record("a", { s1: "present", s2: "absent" }), record("b", { s1: "late", s2: "excused" })];
    expect(AttendanceService.summarize(records)).toEqual({ present: 1, absent: 1, late: 1, excused: 1, total: 4, rate: 50 });
    expect(AttendanceService.summarize(records, "s1")).toMatchObject({ total: 2, rate: 100 });
    expect(AttendanceService.summarize(records, "missing")).toMatchObject({ total: 0, rate: 0 });
    expect(AttendanceService.summarize([])).toMatchObject({ total: 0, rate: 0 });
  });
});

describe("fee invoices", () => {
  it("tracks unpaid, partial, and fully paid balances without overpayment", async () => {
    const { c } = await createSchool();
    const invoice = await c.fees.raise({ studentId: "student-1", title: "Tuition", category: "tuition", amount: 1000, dueDate: addDays(10) });
    expect(invoice.status).toBe("unpaid");
    const partial = await c.fees.recordPayment(invoice.id, 400);
    expect(partial).toMatchObject({ paidAmount: 400, status: "partial" });
    await expect(c.fees.recordPayment(invoice.id, 601)).rejects.toThrow(/exceeds the balance/);
    const paid = await c.fees.recordPayment(invoice.id, 600);
    expect(paid).toMatchObject({ paidAmount: 1000, status: "paid" });
    expect(paid.paidAt).toBeTruthy();
  });

  it("uses compare-and-set so concurrent payments cannot lose an accepted payment or overpay", async () => {
    const { c } = await createSchool();
    const invoice = await c.fees.raise({ studentId: "student-1", title: "Tuition", category: "tuition", amount: 100, dueDate: addDays(10) });
    const results = await Promise.allSettled([c.fees.recordPayment(invoice.id, 60), c.fees.recordPayment(invoice.id, 60)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect((await c.fees.get(invoice.id)).paidAmount).toBe(60);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])("rejects invalid payment amount %s", async (amount) => {
    const { c } = await createSchool();
    const invoice = await c.fees.raise({ studentId: "student-1", title: "Tuition", category: "tuition", amount: 100, dueDate: addDays(3) });
    await expect(c.fees.recordPayment(invoice.id, amount)).rejects.toThrow();
    expect((await c.fees.get(invoice.id)).paidAmount).toBe(0);
  });

  it("calculates zero-safe collection statistics and category totals", async () => {
    expect(FeeService.stats([])).toEqual({ billed: 0, collected: 0, outstanding: 0, overdueCount: 0, collectionRate: 0 });
    const { c } = await createSchool();
    await c.fees.raise({ studentId: "s1", title: "Tuition", category: "tuition", amount: 100, dueDate: addDays(-1) });
    await c.fees.raise({ studentId: "s2", title: "Activity", category: "activity", amount: 50, dueDate: addDays(2) });
    expect(await c.reports.fees()).toMatchObject({ billed: 150, collected: 0, outstanding: 150, overdueCount: 1, collectionRate: 0 });
  });
});

describe("library loans", () => {
  it("prevents issuing beyond the last copy and restores inventory only once", async () => {
    const { c } = await createSchool();
    const book = await c.library.addBook({ title: "The Little Prince", author: "Antoine de Saint-Exupéry", isbn: "9780156012195", category: "Fiction", totalCopies: 1 });
    const loan = await c.library.issue(book.id, "student-1", 7);
    expect((await c.library.get(book.id)).availableCopies).toBe(0);
    expect(await c.library.activeLoans("student-1")).toHaveLength(1);
    await expect(c.library.issue(book.id, "student-2")).rejects.toThrow(/No copies/);

    await c.library.returnLoan(loan.id);
    expect((await c.library.get(book.id)).availableCopies).toBe(1);
    expect(await c.library.activeLoans()).toHaveLength(0);
    await expect(c.library.returnLoan(loan.id)).rejects.toThrow(/Already returned/);
    await expect(c.library.remove(book.id)).rejects.toThrow(/loan history/);
    expect((await c.library.get(book.id)).availableCopies).toBe(1);
  });

  it("serializes concurrent checkout attempts against the last copy", async () => {
    const { c } = await createSchool();
    const book = await c.library.addBook({ title: "One copy", author: "Author", category: "Reference", totalCopies: 1 });
    const results = await Promise.allSettled([
      c.library.issue(book.id, "student-1"),
      c.library.issue(book.id, "student-2"),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect((await c.library.get(book.id)).availableCopies).toBe(0);
    expect(await c.library.activeLoans()).toHaveLength(1);
  });

  it("increments portfolio likes atomically under concurrent requests", async () => {
    const { c } = await createSchool();
    const post = await c.portfolio.create({ studentId: "student-1", authorId: "student-1", title: "Post", body: "A reflection", kind: "reflection", tags: [], visibleToFamily: true, likes: 0 });
    await Promise.all(Array.from({ length: 40 }, () => c.portfolio.like(post.id)));
    expect((await c.portfolio.get(post.id)).likes).toBe(40);
  });

  it.each([0, -1, 1.5, Number.NaN])("rejects invalid loan duration %s", async (days) => {
    const { c } = await createSchool();
    const book = await c.library.addBook({ title: "Book", author: "Author", category: "Reference", totalCopies: 1 });
    await expect(c.library.issue(book.id, "student-1", days)).rejects.toThrow();
    expect((await c.library.get(book.id)).availableCopies).toBe(1);
    expect(await c.library.activeLoans()).toHaveLength(0);
  });
});

describe("messages and announcements", () => {
  it("keeps conversations private to the two participants and counts only received unread messages", async () => {
    const { c } = await createSchool();
    await c.messages.send("teacher-1", "student-1", "  Please see me  ");
    await c.messages.send("student-1", "teacher-1", "I will");
    await c.messages.send("teacher-2", "student-1", "Separate conversation");

    expect((await c.messages.thread("student-1", "teacher-1")).map((m) => m.body)).toEqual(["Please see me", "I will"]);
    expect(await c.messages.conversations("student-1")).toEqual(expect.arrayContaining([
      expect.objectContaining({ otherId: "teacher-1", unread: 1 }),
      expect.objectContaining({ otherId: "teacher-2", unread: 1 }),
    ]));
    await c.messages.markThreadRead("student-1", "teacher-1");
    expect((await c.messages.conversations("student-1")).find((x) => x.otherId === "teacher-1")?.unread).toBe(0);
    expect((await c.messages.conversations("student-1")).find((x) => x.otherId === "teacher-2")?.unread).toBe(1);
    await expect(c.messages.send("a", "b", "  ")).rejects.toThrow(/empty/);
  });

  it("filters announcements by audience and keeps pinned items ahead of newer unpinned items", async () => {
    const { c } = await createSchool();
    const older = await c.announcements.create({ title: "Older pinned", body: "For everyone", audience: "everyone", pinned: true, publishedAt: "2026-01-01T00:00:00.000Z" });
    await c.announcements.create({ title: "Teacher only", body: "For teachers", audience: "teachers", pinned: false, publishedAt: "2026-02-01T00:00:00.000Z" });
    await c.announcements.create({ title: "Student only", body: "For students", audience: "students", pinned: false, publishedAt: "2026-03-01T00:00:00.000Z" });
    const teachers = await c.announcements.feed("teacher");
    expect(teachers.map((a) => a.id)).toEqual([older.id, expect.any(String)]);
    expect((await c.announcements.feed("student")).map((a) => a.title)).toEqual(["Older pinned", "Student only"]);
    await expect(c.messages.conversations("nobody")).resolves.toEqual([]);
  });
});

describe("admissions and tenant analytics", () => {
  it("updates admissions without changing unrelated records", async () => {
    const { c } = await createSchool();
    const admission = await c.admissions.create({ studentName: "Asha Rao", guardianName: "Meera Rao", phone: "1234567890", gradeApplying: "Grade 4", source: "website", stage: "enquiry" });
    const updated = await c.admissions.moveTo(admission.id, "offered");
    expect(updated.stage).toBe("offered");
    expect(await c.admissions.count({ stage: "enquiry" })).toBe(0);
    expect(await c.admissions.count({ stage: "offered" })).toBe(1);
  });

  it("keeps school analytics inside the active institution", async () => {
    const { c, institution } = await createSchool();
    const student = await c.people.addPerson({ name: "Local Student", email: "local@test.edu", role: "student" });
    const other = await createInstitution(c, "other");
    await c.repos.get("users").create({ institutionId: other.id, name: "Foreign Student", email: "foreign@test.edu", password: "secret1", role: "student", status: "active" });
    c.tenant.set(institution.id);
    expect(await c.reports.headcount()).toMatchObject({ students: 1, teachers: 0, parents: 0, admins: 0 });
    expect(await c.people.students()).toHaveLength(1);
    expect((await c.people.students())[0].id).toBe(student.id);
  });
});
