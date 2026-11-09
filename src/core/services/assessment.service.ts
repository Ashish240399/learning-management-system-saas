import { z } from "zod";
import type { Assignment, Exam, ExamResult, ID, PortfolioPost, Subject, Submission } from "../domain/types";
import { ValidationError } from "../domain/errors";
import type { IRepository } from "../repositories/repository";
import type { EventBus } from "../infrastructure/event-bus";
import type { TenantContext } from "./tenant-context";
import { TenantCrudService } from "./base.service";

export class SubmissionService extends TenantCrudService<Submission> {
  protected readonly entityName = "Submission";

  forAssignment(assignmentId: ID) {
    return this.list({ where: { assignmentId } });
  }
  forStudent(studentId: ID) {
    return this.list({ where: { studentId } });
  }
}

export class AssignmentService extends TenantCrudService<Assignment> {
  protected readonly entityName = "Assignment";
  protected readonly schema = z.object({
    title: z.string().trim().min(3, "Title is too short"),
    subjectId: z.string().min(1, "Choose a subject"),
    classId: z.string().min(1, "Choose a class"),
    dueDate: z.string().min(1, "Due date is required"),
    maxPoints: z.number().positive("Points must be positive"),
  });

  constructor(
    repo: IRepository<Assignment>,
    events: EventBus,
    tenant: TenantContext,
    private readonly submissions: SubmissionService,
  ) {
    super(repo, events, tenant);
  }

  forClass(classId: ID) {
    return this.list({ where: { classId }, orderBy: { field: "dueDate", direction: "desc" } });
  }

  async submit(assignmentId: ID, studentId: ID, content: string) {
    const assignment = await this.get(assignmentId);
    if (assignment.status !== "published") throw new ValidationError("This assignment is not accepting submissions");
    if (!content.trim()) throw new ValidationError("Write something before submitting");
    const [existing] = await this.submissions.list({ where: { assignmentId, studentId }, limit: 1 });
    const patch = { content, status: "submitted" as const, submittedAt: new Date().toISOString() };
    return existing ? this.submissions.update(existing.id, patch) : this.submissions.create({ assignmentId, studentId, ...patch });
  }

  async grade(submissionId: ID, score: number, feedback: string, gradedBy?: ID) {
    const sub = await this.submissions.get(submissionId);
    const assignment = await this.get(sub.assignmentId);
    if (score < 0 || score > assignment.maxPoints) throw new ValidationError(`Score must be between 0 and ${assignment.maxPoints}`);
    return this.submissions.update(submissionId, { score, feedback, gradedBy, status: "graded" });
  }

  async remove(id: ID) {
    const subs = await this.submissions.forAssignment(id);
    for (const s of subs) await this.submissions.remove(s.id);
    await super.remove(id);
  }
}

export interface GradeRow {
  studentId: ID;
  bySubject: Record<ID, number | null>; // percentage
  overall: number | null;
}

/** Read-only aggregate across assignments + submissions. */
export class GradebookService {
  constructor(
    private readonly assignments: AssignmentService,
    private readonly submissions: SubmissionService,
  ) {}

  static letter(pct: number | null | undefined) {
    if (pct === null || pct === undefined) return "—";
    if (pct >= 90) return "A+";
    if (pct >= 80) return "A";
    if (pct >= 70) return "B";
    if (pct >= 60) return "C";
    if (pct >= 50) return "D";
    return "E";
  }

  async forClass(classId: ID, studentIds: ID[], subjects: Subject[]): Promise<GradeRow[]> {
    const assignments = await this.assignments.forClass(classId);
    const subs = await this.submissions.list({ where: { assignmentId: assignments.map((a) => a.id) } });
    const byId = new Map(assignments.map((a) => [a.id, a]));
    return studentIds.map((studentId) => {
      const bySubject: Record<ID, number | null> = {};
      const all: number[] = [];
      for (const subject of subjects) {
        let earned = 0;
        let possible = 0;
        for (const s of subs) {
          const a = byId.get(s.assignmentId);
          if (s.studentId !== studentId || !a || a.subjectId !== subject.id || s.score === undefined || s.status !== "graded") continue;
          earned += s.score;
          possible += a.maxPoints;
        }
        const pct = possible ? Math.round((earned / possible) * 100) : null;
        bySubject[subject.id] = pct;
        if (pct !== null) all.push(pct);
      }
      return { studentId, bySubject, overall: all.length ? Math.round(all.reduce((a, b) => a + b, 0) / all.length) : null };
    });
  }
}

export class ExamResultService extends TenantCrudService<ExamResult> {
  protected readonly entityName = "Exam result";
}

export class ExamService extends TenantCrudService<Exam> {
  protected readonly entityName = "Exam";
  protected readonly schema = z.object({
    name: z.string().trim().min(2, "Exam name is required"),
    classId: z.string().min(1, "Choose a class"),
    subjectId: z.string().min(1, "Choose a subject"),
    date: z.string().min(1, "Date is required"),
    maxMarks: z.number().positive(),
  });

  constructor(
    repo: IRepository<Exam>,
    events: EventBus,
    tenant: TenantContext,
    readonly results: ExamResultService,
  ) {
    super(repo, events, tenant);
  }

  resultsFor(examId: ID) {
    return this.results.list({ where: { examId } });
  }

  /**
   * Save marks for many students at once. Published exams are locked unless an
   * admin unlocked them; `bypassLock` is reserved for ResultControlService
   * (approved corrections), which records an audit entry for every change.
   */
  async recordMarks(examId: ID, marks: Record<ID, number | null>, opts: { bypassLock?: boolean } = {}) {
    const exam = await this.get(examId);
    if (exam.status === "published" && !exam.editUnlocked && !opts.bypassLock) {
      throw new ValidationError("Results are published and locked. Request a correction instead.");
    }
    // Validate everything first so a bad value never leaves a half-saved sheet.
    for (const value of Object.values(marks)) {
      if (value !== null && (Number.isNaN(value) || value < 0 || value > exam.maxMarks)) throw new ValidationError(`Marks must be between 0 and ${exam.maxMarks}`);
    }
    const existing = await this.resultsFor(examId);
    for (const [studentId, value] of Object.entries(marks)) {
      const current = existing.find((r) => r.studentId === studentId);
      if (value === null) {
        if (current) await this.results.remove(current.id);
        continue;
      }
      if (current) {
        if (current.marks !== value) await this.results.update(current.id, { marks: value });
      } else await this.results.create({ examId, studentId, marks: value });
    }
    if (exam.status === "scheduled") await this.update(examId, { status: "completed" });
  }

  async reportCard(studentId: ID, classId: ID) {
    const exams = await this.list({ where: { classId } });
    const results = await this.results.list({ where: { studentId } });
    return exams
      .filter((e) => e.status === "published")
      .map((exam) => {
        const r = results.find((x) => x.examId === exam.id);
        return { exam, marks: r?.marks ?? null, pct: r ? Math.round((r.marks / exam.maxMarks) * 100) : null };
      });
  }

  async remove(id: ID) {
    for (const r of await this.resultsFor(id)) await this.results.remove(r.id);
    await super.remove(id);
  }
}

export class PortfolioService extends TenantCrudService<PortfolioPost> {
  protected readonly entityName = "Portfolio post";
  protected readonly schema = z.object({
    title: z.string().trim().min(2, "Give the post a title"),
    body: z.string().trim().min(2, "Write a short description"),
    studentId: z.string().min(1, "Choose a student"),
  });

  feed(studentIds?: ID[]) {
    return this.list({ where: studentIds ? { studentId: studentIds } : {}, orderBy: { field: "createdAt", direction: "desc" } });
  }

  async like(id: ID) {
    const post = await this.get(id);
    return this.update(id, { likes: post.likes + 1 });
  }
}
