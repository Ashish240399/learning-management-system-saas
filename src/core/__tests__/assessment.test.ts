import { describe, expect, it } from "vitest";
import { ValidationError, ForbiddenError } from "../domain/errors";
import { GradebookService } from "../services/assessment.service";
import { createSchool } from "./test-support";

async function assessmentFixture() {
  const { c } = await createSchool();
  const cls = await c.classes.create({ name: "Grade 8", section: "A", grade: 8, capacity: 30 });
  const subject = await c.subjects.create({ name: "Science", code: "SCI", classId: cls.id, color: "#123456", weeklyPeriods: 4 });
  const assignment = (status: "draft" | "published" | "closed" = "published", title = "Lab report") =>
    c.assignments.create({ subjectId: subject.id, classId: cls.id, title, instructions: "Show your work", type: "project", dueDate: "2026-12-20", maxPoints: 20, status });
  return { c, cls, subject, assignment };
}

describe("assignment submissions and grading", () => {
  it("accepts submissions only for published work and rejects blank content", async () => {
    const { c, assignment } = await assessmentFixture();
    const draft = await assignment("draft");
    const closed = await assignment("closed", "Closed assignment");
    await expect(c.assignments.submit(draft.id, "student-1", "Answer")).rejects.toThrow(/not accepting/);
    await expect(c.assignments.submit(closed.id, "student-1", "Answer")).rejects.toThrow(/not accepting/);
    const published = await assignment();
    await expect(c.assignments.submit(published.id, "student-1", " \n ")).rejects.toThrow(/Write something/);
  });

  it("updates an existing student's submission instead of duplicating it", async () => {
    const { c, assignment } = await assessmentFixture();
    const task = await assignment();
    const first = await c.assignments.submit(task.id, "student-1", "First answer");
    const second = await c.assignments.submit(task.id, "student-1", "Revised answer");
    expect(second.id).toBe(first.id);
    expect(second.content).toBe("Revised answer");
    expect(await c.submissions.count({ assignmentId: task.id })).toBe(1);
  });

  it("keeps one natural-key submission when the student submits concurrently", async () => {
    const { c, assignment } = await assessmentFixture();
    const task = await assignment();
    await Promise.all([
      c.assignments.submit(task.id, "student-1", "Answer A"),
      c.assignments.submit(task.id, "student-1", "Answer B"),
      c.assignments.submit(task.id, "student-1", "Answer C"),
    ]);
    expect(await c.submissions.count({ assignmentId: task.id, studentId: "student-1" })).toBe(1);
    expect(["Answer A", "Answer B", "Answer C"]).toContain((await c.submissions.list({ where: { assignmentId: task.id, studentId: "student-1" } }))[0].content);
  });

  it("accepts exact score boundaries and rejects out-of-range or non-finite scores", async () => {
    const { c, assignment } = await assessmentFixture();
    const task = await assignment();
    const sub = await c.assignments.submit(task.id, "student-1", "Answer");
    expect((await c.assignments.grade(sub.id, 0, "Try again")).score).toBe(0);
    expect((await c.assignments.grade(sub.id, 20, "Excellent")).score).toBe(20);
    for (const score of [-1, 21, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(c.assignments.grade(sub.id, score, "Feedback")).rejects.toBeInstanceOf(ValidationError);
    }
    expect((await c.submissions.get(sub.id)).score).toBe(20);
  });

  it("gradebook ignores ungraded work and other students or classes", async () => {
    const { c, cls, subject, assignment } = await assessmentFixture();
    const taskA = await assignment("published", "Task A");
    const taskB = await assignment("published", "Task B");
    const graded = await c.assignments.submit(taskA.id, "student-1", "Done");
    await c.assignments.grade(graded.id, 15, "Good");
    await c.assignments.submit(taskB.id, "student-1", "Pending");
    const otherStudent = await c.assignments.submit(taskA.id, "student-2", "Other");
    await c.assignments.grade(otherStudent.id, 20, "Good");
    const row = (await c.gradebook.forClass(cls.id, ["student-1", "student-3"], [subject]))[0];
    expect(row).toMatchObject({ studentId: "student-1", bySubject: { [subject.id]: 75 }, overall: 75 });
    expect((await c.gradebook.forClass(cls.id, ["student-3"], [subject]))[0].overall).toBeNull();
  });

  it("uses the expected inclusive letter-grade thresholds", async () => {
    expect([-1, 49, 50, 59, 60, 69, 70, 79, 80, 89, 90, 100].map(GradebookService.letter)).toEqual([
      "E", "E", "D", "D", "C", "C", "B", "B", "A", "A", "A+", "A+",
    ]);
    expect(GradebookService.letter(undefined)).toBe("—");
  });
});

describe("exam marks and published-result controls", () => {
  it("validates an entire marks sheet before saving and supports clearing a mark", async () => {
    const { c, cls, subject } = await assessmentFixture();
    const exam = await c.exams.create({ name: "Unit Test", term: "T1", classId: cls.id, subjectId: subject.id, date: "2026-12-01", maxMarks: 50, status: "scheduled" });
    await expect(c.exams.recordMarks(exam.id, { s1: 40, s2: Number.NaN })).rejects.toBeInstanceOf(ValidationError);
    expect(await c.exams.resultsFor(exam.id)).toHaveLength(0);
    await c.exams.recordMarks(exam.id, { s1: 0, s2: 50 });
    expect((await c.exams.resultsFor(exam.id)).map((r) => r.marks).sort((a, b) => a - b)).toEqual([0, 50]);
    await c.exams.recordMarks(exam.id, { s1: null });
    expect((await c.exams.resultsFor(exam.id)).map((r) => r.studentId)).toEqual(["s2"]);
    expect((await c.exams.get(exam.id)).status).toBe("completed");
  });

  it("bulk upserts concurrent marks without creating duplicate exam/student results", async () => {
    const { c, cls, subject } = await assessmentFixture();
    const exam = await c.exams.create({ name: "Unit Test", term: "T1", classId: cls.id, subjectId: subject.id, date: "2026-12-01", maxMarks: 100, status: "scheduled" });
    await Promise.all([
      c.exams.recordMarks(exam.id, { s1: 40, s2: 50 }),
      c.exams.recordMarks(exam.id, { s1: 60, s2: 70 }),
      c.exams.recordMarks(exam.id, { s1: 80, s2: 90 }),
    ]);
    const results = await c.exams.resultsFor(exam.id);
    expect(results).toHaveLength(2);
    expect(new Set(results.map((result) => result.studentId)).size).toBe(2);
    expect([40, 60, 80]).toContain(results.find((result) => result.studentId === "s1")?.marks);
  });

  it("rejects marks below zero, above the maximum, NaN, and infinity", async () => {
    const { c, cls, subject } = await assessmentFixture();
    const exam = await c.exams.create({ name: "Unit Test", term: "T1", classId: cls.id, subjectId: subject.id, date: "2026-12-01", maxMarks: 50, status: "scheduled" });
    for (const marks of [-1, 51, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(c.exams.recordMarks(exam.id, { s1: marks })).rejects.toBeInstanceOf(ValidationError);
    }
    expect(await c.exams.resultsFor(exam.id)).toHaveLength(0);
  });

  it("locks published marks until an administrator unlocks them and audits edits", async () => {
    const { c, cls, subject } = await assessmentFixture();
    const admin = await c.people.addPerson({ name: "School Admin", email: "admin@test.edu", role: "admin" });
    const teacher = await c.people.addPerson({ name: "Teacher One", email: "teacher@test.edu", role: "teacher" });
    const exam = await c.exams.create({ name: "Unit Test", term: "T1", classId: cls.id, subjectId: subject.id, date: "2026-12-01", maxMarks: 50, status: "scheduled" });
    await c.exams.recordMarks(exam.id, { s1: 40 });
    await c.results.publish(exam.id);
    await expect(c.results.unlock(exam.id, { id: teacher.id, role: "teacher" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(c.results.saveMarks(exam.id, { s1: 45 }, { id: teacher.id, role: "teacher" })).rejects.toThrow(/locked/);

    await c.results.unlock(exam.id, { id: admin.id, role: "admin" });
    await expect(c.results.saveMarks(exam.id, { s1: 45 }, { id: admin.id, role: "admin" })).rejects.toThrow(/reason/);
    await c.results.saveMarks(exam.id, { s1: 45 }, { id: admin.id, role: "admin" }, { reason: "Rechecked paper" });
    expect((await c.exams.resultsFor(exam.id))[0].marks).toBe(45);
    expect(await c.results.history.count({ examId: exam.id })).toBe(1);
    await c.results.lock(exam.id, { id: admin.id, role: "admin" });
    await expect(c.exams.recordMarks(exam.id, { s1: 46 })).rejects.toThrow(/locked/);
  });

  it("prevents duplicate correction requests and records the approval history", async () => {
    const { c, cls, subject } = await assessmentFixture();
    const admin = await c.people.addPerson({ name: "School Admin", email: "admin@test.edu", role: "admin" });
    const teacher = await c.people.addPerson({ name: "Teacher One", email: "teacher@test.edu", role: "teacher" });
    const student = await c.people.addPerson({ name: "Student One", email: "student@test.edu", role: "student", classId: cls.id });
    const parent = await c.people.addPerson({ name: "Parent One", email: "parent@test.edu", role: "parent", childIds: [student.id] });
    const exam = await c.exams.create({ name: "Unit Test", term: "T1", classId: cls.id, subjectId: subject.id, date: "2026-12-01", maxMarks: 50, status: "scheduled" });
    await c.exams.recordMarks(exam.id, { [student.id]: 40 });
    await c.results.publish(exam.id);

    await expect(c.results.requestCorrection({ examId: exam.id, studentId: student.id, newMarks: 51, reason: "Recheck" }, { id: teacher.id, role: "teacher" })).rejects.toThrow(/between 0 and 50/);
    await expect(c.results.requestCorrection({ examId: exam.id, studentId: student.id, newMarks: 40, reason: "Same mark" }, { id: teacher.id, role: "teacher" })).rejects.toThrow(/same/);
    const request = await c.results.requestCorrection({ examId: exam.id, studentId: student.id, newMarks: 45, reason: "  Addition error  " }, { id: teacher.id, role: "teacher" });
    expect(request.reason).toBe("Addition error");
    await expect(c.results.requestCorrection({ examId: exam.id, studentId: student.id, newMarks: 46, reason: "Second request" }, { id: teacher.id, role: "teacher" })).rejects.toThrow(/already waiting/);
    expect(await c.notifications.forUser(admin.id)).toHaveLength(1);

    const approved = await c.results.reviewCorrection(request.id, "approved", { id: admin.id, role: "admin" }, { notifyFamily: true });
    expect(approved.status).toBe("approved");
    expect((await c.exams.resultsFor(exam.id))[0].marks).toBe(45);
    expect(await c.results.history.count({ examId: exam.id })).toBe(1);
    expect((await c.notifications.forUser(parent.id)).some((n) => n.kind === "result")).toBe(true);
    await expect(c.results.reviewCorrection(request.id, "approved", { id: admin.id, role: "admin" })).rejects.toThrow(/already been reviewed/);
  });

  it("lets administrators reject a correction without changing marks", async () => {
    const { c, cls, subject } = await assessmentFixture();
    const admin = await c.people.addPerson({ name: "School Admin", email: "admin@test.edu", role: "admin" });
    const teacher = await c.people.addPerson({ name: "Teacher One", email: "teacher@test.edu", role: "teacher" });
    const exam = await c.exams.create({ name: "Unit Test", term: "T1", classId: cls.id, subjectId: subject.id, date: "2026-12-01", maxMarks: 50, status: "scheduled" });
    await c.exams.recordMarks(exam.id, { s1: 40 });
    await c.results.publish(exam.id);
    const request = await c.results.requestCorrection({ examId: exam.id, studentId: "s1", newMarks: 30, reason: "Possible grading error" }, { id: teacher.id, role: "teacher" });
    await expect(c.results.reviewCorrection(request.id, "rejected", { id: teacher.id, role: "teacher" })).rejects.toBeInstanceOf(ForbiddenError);
    await c.results.reviewCorrection(request.id, "rejected", { id: admin.id, role: "admin" }, { note: "  Mark is correct  " });
    expect((await c.exams.resultsFor(exam.id))[0].marks).toBe(40);
    expect((await c.results.corrections.get(request.id)).reviewNote).toBe("Mark is correct");
    expect(await c.results.history.count({ examId: exam.id })).toBe(0);
  });
});
