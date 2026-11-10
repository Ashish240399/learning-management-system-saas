import { z } from "zod";
import type { Assignment, Exam, ExamResult, ID, PortfolioPost, Subject, Submission } from "../domain/types";
import { ValidationError } from "../domain/errors";
import type { IRepository } from "../repositories/repository";
import type { EventBus } from "../infrastructure/event-bus";
import type { TenantContext } from "./tenant-context";
import { TenantCrudService } from "./base.service";
import { remoteCommand } from "./remote-command";

export class SubmissionService extends TenantCrudService<Submission> {
  protected readonly entityName = "Submission";

  forAssignment(assignmentId: ID) {
    return this.list({ where: { assignmentId } });
  }
  forStudent(studentId: ID) {
    return this.list({ where: { studentId } });
  }

  upsertForStudent(assignmentId: ID, studentId: ID, patch: Pick<Submission, "content" | "status" | "submittedAt">) {
    const where = { institutionId: this.tenant.require(), assignmentId, studentId };
    const create = { ...where, ...patch };
    if (this.repo.upsertBy) return this.repo.upsertBy(where, create, patch);
    return this.list({ where: { assignmentId, studentId }, limit: 1 }).then(async ([existing]) =>
      existing ? this.update(existing.id, patch) : this.create({ assignmentId, studentId, ...patch }),
    );
  }
}

export class AssignmentService extends TenantCrudService<Assignment> {
  protected readonly entityName = "Assignment";
  protected readonly schema = z.object({
    title: z.string().trim().min(3, "Title is too short"),
    subjectId: z.string().min(1, "Choose a subject"),
    classId: z.string().min(1, "Choose a class"),
    dueDate: z.string().min(1, "Due date is required"),
    maxPoints: z.number().finite().positive("Points must be positive"),
  });

  constructor(
    repo: IRepository<Assignment>,
    events: EventBus,
    tenant: TenantContext,
    private readonly submissions: SubmissionService,
    private readonly remoteApi = false,
  ) {
    super(repo, events, tenant);
  }

  forClass(classId: ID) {
    return this.list({ where: { classId }, orderBy: { field: "dueDate", direction: "desc" } });
  }

  async update(id: ID, patch: import("../domain/types").UpdateInput<Assignment>) {
    if (patch.status !== undefined) {
      if (this.remoteApi) return remoteCommand<Assignment>("/api/operations", "setAssignmentStatus", { id, status: patch.status });
      const current = await this.get(id);
      const updated = await this.updateIf(id, { status: current.status }, patch);
      if (!updated) throw new ValidationError("This assignment changed while its status was being updated. Try again.");
      return updated;
    }
    return super.update(id, patch);
  }

  async submit(assignmentId: ID, studentId: ID, content: string) {
    if (this.remoteApi) return remoteCommand<Submission>("/api/operations", "submitAssignment", { assignmentId, content });
    const assignment = await this.get(assignmentId);
    if (assignment.status !== "published") throw new ValidationError("This assignment is not accepting submissions");
    if (!content.trim()) throw new ValidationError("Write something before submitting");
    const patch = { content, status: "submitted" as const, submittedAt: new Date().toISOString() };
    return this.submissions.upsertForStudent(assignmentId, studentId, patch);
  }

  async grade(submissionId: ID, score: number, feedback: string, gradedBy?: ID) {
    const sub = await this.submissions.get(submissionId);
    const assignment = await this.get(sub.assignmentId);
    if (!Number.isFinite(score) || score < 0 || score > assignment.maxPoints) throw new ValidationError(`Score must be between 0 and ${assignment.maxPoints}`);
    return this.submissions.update(submissionId, { score, feedback, gradedBy, status: "graded" });
  }

  async remove(id: ID) {
    if (this.remoteApi) {
      await remoteCommand<void>("/api/operations", "removeAssignment", { id });
      return;
    }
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

  async upsertMarks(examId: ID, marks: Record<ID, number>) {
    const institutionId = this.tenant.require();
    const inputs = Object.entries(marks).map(([studentId, value]) => ({ institutionId, examId, studentId, marks: value }));
    if (!inputs.length) return;
    if (this.repo.bulkUpsertBy) {
      await this.repo.bulkUpsertBy(["institutionId", "examId", "studentId"], inputs);
      return;
    }
    for (const input of inputs) {
      const [existing] = await this.list({ where: { examId, studentId: input.studentId }, limit: 1 });
      if (existing) await this.update(existing.id, { marks: input.marks });
      else await this.create({ examId, studentId: input.studentId, marks: input.marks });
    }
  }
}

export class ExamService extends TenantCrudService<Exam> {
  protected readonly entityName = "Exam";
  protected readonly schema = z.object({
    name: z.string().trim().min(2, "Exam name is required"),
    classId: z.string().min(1, "Choose a class"),
    subjectId: z.string().min(1, "Choose a subject"),
    date: z.string().min(1, "Date is required"),
    maxMarks: z.number().finite().positive(),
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
      if (value !== null && (!Number.isFinite(value) || value < 0 || value > exam.maxMarks)) throw new ValidationError(`Marks must be between 0 and ${exam.maxMarks}`);
    }
    const entries = Object.entries(marks);
    const removeIds = entries.filter(([, value]) => value === null).map(([studentId]) => studentId);
    const save = Object.fromEntries(entries.filter((entry): entry is [string, number] => entry[1] !== null));
    await this.results.upsertMarks(examId, save);
    if (removeIds.length) await this.results.deleteWhere({ examId, studentId: removeIds });
    if (exam.status === "scheduled") await this.updateIf(examId, { status: "scheduled" }, { status: "completed" });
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

  constructor(repo: IRepository<PortfolioPost>, events: EventBus, tenant: TenantContext, private readonly remoteApi = false) {
    super(repo, events, tenant);
  }

  feed(studentIds?: ID[]) {
    return this.list({ where: studentIds ? { studentId: studentIds } : {}, orderBy: { field: "createdAt", direction: "desc" } });
  }

  async like(id: ID) {
    if (this.remoteApi) return remoteCommand<PortfolioPost>("/api/operations", "likePortfolioPost", { id });
    await this.get(id);
    if (this.repo.increment) {
      const updated = await this.repo.increment(id, "likes", 1, { institutionId: this.tenant.require() });
      if (!updated) throw new ValidationError("Portfolio post is no longer available");
      return updated;
    }
    const post = await this.get(id);
    return this.update(id, { likes: post.likes + 1 });
  }
}
