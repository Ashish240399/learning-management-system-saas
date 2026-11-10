import type { ID, MarkChange, MarkCorrection, Role, User } from "../domain/types";
import { ForbiddenError, ValidationError } from "../domain/errors";
import type { IRepository } from "../repositories/repository";
import { TenantCrudService } from "./base.service";
import type { ExamService } from "./assessment.service";
import type { SubjectService } from "./academics.service";
import type { NotificationService } from "./notification.service";
import type { TenantContext } from "./tenant-context";
import { remoteCommand } from "./remote-command";

export class MarkCorrectionService extends TenantCrudService<MarkCorrection> {
  protected readonly entityName = "Correction request";
}
export class MarkHistoryService extends TenantCrudService<MarkChange> {
  protected readonly entityName = "Mark change";
}

export interface Actor {
  id: ID;
  role: Role;
}

/**
 * Governs published exam results:
 *  1. Publishing locks marks (teachers can no longer edit them directly).
 *  2. Teachers request corrections; admins approve or reject them.
 *  3. Admins may unlock an exam; edits while unlocked need a reason.
 *  4. Every post-publish change is written to an audit history, and families
 *     can optionally be notified of updated results.
 */
export class ResultControlService {
  constructor(
    private readonly exams: ExamService,
    readonly corrections: MarkCorrectionService,
    readonly history: MarkHistoryService,
    private readonly notifications: NotificationService,
    private readonly users: IRepository<User>,
    private readonly tenant: TenantContext,
    private readonly subjects: SubjectService,
    private readonly remoteApi = false,
  ) {}

  private async apiCommand<T>(action: string, data: Record<string, unknown>): Promise<T> {
    return remoteCommand<T>("/api/assessment/results", action, data);
  }

  private requireAdmin(actor: Actor) {
    if (actor.role !== "admin") throw new ForbiddenError("Only an administrator can do this");
  }

  private async currentMarks(examId: ID) {
    const results = await this.exams.resultsFor(examId);
    return new Map(results.map((r) => [r.studentId, r.marks]));
  }

  /** e.g. "Mathematics — Unit Test 1" */
  private async examLabel(examId: ID) {
    const exam = await this.exams.get(examId);
    const subject = await this.subjects.find(exam.subjectId);
    return subject ? `${subject.name} — ${exam.name}` : exam.name;
  }

  private async admins() {
    const list = await this.users.findAll({ where: { institutionId: this.tenant.require(), role: "admin", status: "active" } });
    return list.map((u) => u.id);
  }

  /** Student + linked parents. */
  private async familyOf(studentId: ID) {
    const parents = await this.users.findAll({ where: { institutionId: this.tenant.require(), role: "parent" } });
    return [studentId, ...parents.filter((p) => p.childIds?.includes(studentId)).map((p) => p.id)];
  }

  private async notifyFamilies(examId: ID, studentIds: ID[]) {
    const name = await this.examLabel(examId);
    for (const studentId of studentIds) {
      await this.notifications.send(await this.familyOf(studentId), {
        kind: "result",
        title: "Updated exam result",
        body: `A mark in "${name}" has been revised. Open the report card to see the latest result.`,
        link: "/app/exams",
      });
    }
  }

  // ── Publishing & locking ──────────────────────────────────────────────

  async publish(examId: ID) {
    if (this.remoteApi) return this.apiCommand<Awaited<ReturnType<ExamService["get"]>>>("publish", { examId });
    const exam = await this.exams.get(examId);
    const updated = await this.exams.updateIf(examId, { status: exam.status, editUnlocked: exam.editUnlocked }, { status: "published", editUnlocked: false });
    if (!updated) throw new ValidationError("This exam changed while results were being published. Try again.");
    return updated;
  }

  async unlock(examId: ID, actor: Actor) {
    this.requireAdmin(actor);
    if (this.remoteApi) return this.apiCommand<Awaited<ReturnType<ExamService["get"]>>>("unlock", { examId });
    const exam = await this.exams.get(examId);
    if (exam.status !== "published") throw new ValidationError("Only published results are locked");
    const updated = await this.exams.updateIf(examId, { status: "published", editUnlocked: exam.editUnlocked }, { editUnlocked: true });
    if (!updated) throw new ValidationError("This exam changed while results were being unlocked. Try again.");
    return updated;
  }

  async lock(examId: ID, actor: Actor) {
    this.requireAdmin(actor);
    if (this.remoteApi) return this.apiCommand<Awaited<ReturnType<ExamService["get"]>>>("lock", { examId });
    const exam = await this.exams.get(examId);
    const updated = await this.exams.updateIf(examId, { status: exam.status, editUnlocked: exam.editUnlocked }, { editUnlocked: false });
    if (!updated) throw new ValidationError("This exam changed while results were being locked. Try again.");
    return updated;
  }

  // ── Editing ──────────────────────────────────────────────────────────

  /**
   * Save a marks sheet. Before publishing this is a plain save. After
   * publishing it only works while an admin has unlocked the exam, requires a
   * reason, and logs every changed mark.
   */
  async saveMarks(examId: ID, marks: Record<ID, number | null>, actor: Actor, opts: { reason?: string; notifyFamilies?: boolean } = {}) {
    if (this.remoteApi) return this.apiCommand<void>("saveMarks", { examId, marks, reason: opts.reason, notifyFamilies: opts.notifyFamilies });
    const exam = await this.exams.get(examId);
    if (exam.status !== "published") return this.exams.recordMarks(examId, marks);
    if (!exam.editUnlocked) throw new ValidationError("Results are published and locked. Request a correction instead.");
    const reason = opts.reason?.trim();
    if (!reason) throw new ValidationError("Give a reason for changing published marks");

    const stillUnlocked = await this.exams.updateIf(examId, { status: "published", editUnlocked: true }, { editUnlocked: true });
    if (!stillUnlocked) throw new ValidationError("Results were locked while marks were being saved. Try again.");

    const before = await this.currentMarks(examId);
    const changed = Object.entries(marks).filter(([sid, v]) => (before.get(sid) ?? null) !== v);
    if (!changed.length) return;
    await this.exams.recordMarks(examId, marks);
    for (const [studentId, newMarks] of changed) {
      await this.history.create({ examId, studentId, oldMarks: before.get(studentId) ?? null, newMarks, reason, changedBy: actor.id, source: "unlocked_edit" });
    }
    if (opts.notifyFamilies) await this.notifyFamilies(examId, changed.map(([sid]) => sid));
  }

  // ── Corrections ──────────────────────────────────────────────────────

  async requestCorrection(input: { examId: ID; studentId: ID; newMarks: number; reason: string }, actor: Actor) {
    if (this.remoteApi) return this.apiCommand<MarkCorrection>("requestCorrection", input);
    const exam = await this.exams.get(input.examId);
    if (exam.status !== "published") throw new ValidationError("This exam isn't published yet — just edit the marks");
    if (Number.isNaN(input.newMarks) || input.newMarks < 0 || input.newMarks > exam.maxMarks) throw new ValidationError(`Marks must be between 0 and ${exam.maxMarks}`);
    if (!input.reason.trim()) throw new ValidationError("Explain why the mark should change");
    const oldMarks = (await this.currentMarks(input.examId)).get(input.studentId) ?? null;
    if (oldMarks === input.newMarks) throw new ValidationError("The new mark is the same as the current one");
    const [pending] = await this.corrections.list({ where: { examId: input.examId, studentId: input.studentId, status: "pending" }, limit: 1 });
    if (pending) throw new ValidationError("A correction for this student is already waiting for approval");

    let created: MarkCorrection;
    try {
      created = await this.corrections.create({ ...input, reason: input.reason.trim(), oldMarks, status: "pending", requestedBy: actor.id });
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) throw new ValidationError("A correction for this student is already waiting for approval");
      throw error;
    }
    const requester = await this.users.findById(actor.id);
    const label = await this.examLabel(input.examId);
    await this.notifications.send(await this.admins(), {
      kind: "correction",
      title: "Mark correction requested",
      body: `${requester?.name ?? "A teacher"} asked to change a mark in "${label}" (${oldMarks ?? "—"} → ${input.newMarks}).`,
      link: "/app/exams",
    });
    return created;
  }

  async reviewCorrection(id: ID, decision: "approved" | "rejected", actor: Actor, opts: { note?: string; notifyFamily?: boolean } = {}) {
    if (this.remoteApi) return this.apiCommand<MarkCorrection>("reviewCorrection", { id, decision, note: opts.note, notifyFamily: opts.notifyFamily });
    this.requireAdmin(actor);
    const c = await this.corrections.get(id);
    if (c.status !== "pending") throw new ValidationError("This request has already been reviewed");
    const label = await this.examLabel(c.examId);

    const updated = await this.corrections.updateIf(id, { status: "pending" }, {
      status: decision,
      reviewedBy: actor.id,
      reviewedAt: new Date().toISOString(),
      reviewNote: opts.note?.trim() || undefined,
    });
    if (!updated) throw new ValidationError("This request has already been reviewed");

    if (decision === "approved") {
      const current = (await this.currentMarks(c.examId)).get(c.studentId) ?? null;
      await this.exams.recordMarks(c.examId, { [c.studentId]: c.newMarks }, { bypassLock: true });
      await this.history.create({
        examId: c.examId, studentId: c.studentId, oldMarks: current, newMarks: c.newMarks,
        reason: c.reason, changedBy: actor.id, source: "correction", correctionId: c.id,
      });
      if (opts.notifyFamily) await this.notifyFamilies(c.examId, [c.studentId]);
    }
    await this.notifications.send([c.requestedBy], {
      kind: "correction",
      title: `Correction ${decision}`,
      body: `Your request for "${label}" (${c.oldMarks ?? "—"} → ${c.newMarks}) was ${decision}${opts.note ? `: ${opts.note}` : "."}`,
      link: "/app/exams",
    });
    return updated;
  }

  pending() {
    return this.corrections.list({ where: { status: "pending" }, orderBy: { field: "createdAt" } });
  }

  forExam(examId: ID) {
    return (async () => {
      const corrections = await this.corrections.list({ where: { examId }, orderBy: { field: "createdAt", direction: "desc" } });
      const history = await this.history.list({ where: { examId }, orderBy: { field: "createdAt", direction: "desc" } });
      return { corrections, history };
    })();
  }

  /** Remove an exam with its results, corrections and history. */
  async removeExam(examId: ID) {
    if (this.remoteApi) {
      await this.apiCommand<void>("removeExam", { examId });
      return;
    }
    const { corrections, history } = await this.forExam(examId);
    for (const c of corrections) await this.corrections.remove(c.id);
    for (const h of history) await this.history.remove(h.id);
    await this.exams.remove(examId);
  }
}
