import { z } from "zod";
import type { CatalogSubject, ID, SchoolClass, Subject } from "../domain/types";
import { ValidationError } from "../domain/errors";
import { TenantCrudService } from "./base.service";
import type { ClassService, CurriculumService, SubjectService, TimetableService } from "./academics.service";
import type { AssignmentService, ExamService, PortfolioService, SubmissionService } from "./assessment.service";
import type { ResultControlService } from "./result-control.service";

const COLORS = ["#6366f1", "#10b981", "#f59e0b", "#ec4899", "#0ea5e9", "#8b5cf6", "#14b8a6", "#ef4444", "#84cc16", "#f97316"];

export const normalizeSubjectName = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/** School-wide master list of subjects. */
export class SubjectCatalogService extends TenantCrudService<CatalogSubject> {
  protected readonly entityName = "Subject";
  protected readonly schema = z.object({
    name: z.string().trim().min(2, "Subject name is too short"),
    code: z.string().trim().min(2, "Code needs at least 2 characters").max(6, "Keep the code to 6 characters"),
  });

  async listSorted() {
    return (await this.list()).sort((a, b) => a.name.localeCompare(b.name));
  }

  private async assertUnique(name: string, code: string, exceptId?: ID) {
    const all = await this.list();
    const n = normalizeSubjectName(name);
    const clashName = all.find((c) => c.id !== exceptId && normalizeSubjectName(c.name) === n);
    if (clashName) throw new ValidationError(`“${clashName.name}” already exists in the subject list`);
    const clashCode = all.find((c) => c.id !== exceptId && c.code.toUpperCase() === code.trim().toUpperCase());
    if (clashCode) throw new ValidationError(`Code ${clashCode.code} is already used by ${clashCode.name}`);
  }

  async add(input: { name: string; code: string; color?: string; description?: string }) {
    await this.assertUnique(input.name, input.code);
    const count = await this.count();
    return this.create({
      name: input.name.trim().replace(/\s+/g, " "),
      code: input.code.trim().toUpperCase(),
      color: input.color ?? COLORS[count % COLORS.length],
      description: input.description?.trim() || undefined,
    });
  }

  async edit(id: ID, input: { name: string; code: string; color?: string; description?: string }) {
    await this.assertUnique(input.name, input.code, id);
    return this.update(id, { name: input.name.trim().replace(/\s+/g, " "), code: input.code.trim().toUpperCase(), color: input.color, description: input.description?.trim() || undefined });
  }
}

export interface SubjectImpact {
  timetableSlots: number;
  assignments: number;
  submissions: number;
  exams: number;
  examResults: number;
  units: number;
  portfolioPosts: number;
  /** True when deleting would lose student work, marks or plans. */
  hasRecords: boolean;
}

/**
 * Lifecycle of subjects across sections: the master list, adding a subject to
 * many sections at once, and removing it safely (impact preview, archive, or
 * cascading delete).
 */
export class SubjectManagementService {
  constructor(
    readonly catalog: SubjectCatalogService,
    private readonly subjects: SubjectService,
    private readonly classes: ClassService,
    private readonly timetable: TimetableService,
    private readonly assignments: AssignmentService,
    private readonly submissions: SubmissionService,
    private readonly exams: ExamService,
    private readonly results: ResultControlService,
    private readonly curriculum: CurriculumService,
    private readonly portfolio: PortfolioService,
  ) {}

  private static sectionCode(catalog: CatalogSubject, cls: SchoolClass) {
    return `${catalog.code}${cls.grade}${cls.section.replace(/\s+/g, "").slice(0, 1).toUpperCase()}`;
  }

  // ── Master list ─────────────────────────────────────────────────────

  /** Rename / recode a master subject and keep every section in sync. */
  async editCatalogSubject(id: ID, input: { name: string; code: string; color?: string; description?: string }) {
    const updated = await this.catalog.edit(id, input);
    const linked = await this.subjects.list({ where: { catalogId: id } });
    const classes = new Map((await this.classes.list()).map((c) => [c.id, c]));
    for (const s of linked) {
      const cls = classes.get(s.classId);
      await this.subjects.update(s.id, { name: updated.name, color: updated.color, code: cls ? SubjectManagementService.sectionCode(updated, cls) : s.code });
    }
    return updated;
  }

  async removeCatalogSubject(id: ID) {
    const used = await this.subjects.list({ where: { catalogId: id } });
    if (used.length) throw new ValidationError(`Still taught in ${used.length} section(s). Remove or archive it there first.`);
    await this.catalog.remove(id);
  }

  // ── Adding to sections ──────────────────────────────────────────────

  /** Offer a master subject to many sections at once. Sections that already have it are skipped. */
  async addToSections(catalogId: ID, classIds: ID[], opts: { teacherId?: ID; weeklyPeriods?: number } = {}) {
    if (!classIds.length) throw new ValidationError("Choose at least one section");
    const weeklyPeriods = opts.weeklyPeriods ?? 5;
    if (!Number.isInteger(weeklyPeriods) || weeklyPeriods < 0 || weeklyPeriods > 40) throw new ValidationError("Periods per week must be between 0 and 40");
    const entry = await this.catalog.get(catalogId);
    const classes = new Map((await this.classes.list()).map((c) => [c.id, c]));
    const existing = await this.subjects.list({ where: { classId: classIds } });

    const created: Subject[] = [];
    const skipped: { classId: ID; reason: string }[] = [];
    for (const classId of [...new Set(classIds)]) {
      const cls = classes.get(classId);
      if (!cls) throw new ValidationError("Section not found");
      const already = existing.find((s) => s.classId === classId && (s.catalogId === catalogId || normalizeSubjectName(s.name) === normalizeSubjectName(entry.name)));
      if (already) {
        if (already.archived) {
          // Re-offering an archived subject simply restores it.
          created.push(await this.subjects.update(already.id, { archived: false, teacherId: opts.teacherId ?? already.teacherId, weeklyPeriods, catalogId }));
        } else skipped.push({ classId, reason: "already has this subject" });
        continue;
      }
      created.push(
        await this.subjects.create({
          name: entry.name, code: SubjectManagementService.sectionCode(entry, cls), classId, catalogId,
          color: entry.color, teacherId: opts.teacherId, weeklyPeriods,
        }),
      );
    }
    return { created, skipped };
  }

  // ── Removing ────────────────────────────────────────────────────────

  async impact(subjectId: ID): Promise<SubjectImpact> {
    const [slots, assignments, exams, units, posts] = await Promise.all([
      this.timetable.list({ where: { subjectId } }),
      this.assignments.list({ where: { subjectId } }),
      this.exams.list({ where: { subjectId } }),
      this.curriculum.list({ where: { subjectId } }),
      this.portfolio.list({ where: { subjectId } }),
    ]);
    const [submissions, examResults] = await Promise.all([
      assignments.length ? this.submissions.list({ where: { assignmentId: assignments.map((a) => a.id) } }) : [],
      exams.length ? this.exams.results.list({ where: { examId: exams.map((e) => e.id) } }) : [],
    ]);
    return {
      timetableSlots: slots.length,
      assignments: assignments.length,
      submissions: submissions.length,
      exams: exams.length,
      examResults: examResults.length,
      units: units.length,
      portfolioPosts: posts.length,
      hasRecords: assignments.length + exams.length + units.length + posts.length > 0,
    };
  }

  private async clearTimetable(subjectId: ID) {
    for (const slot of await this.timetable.list({ where: { subjectId } })) await this.timetable.remove(slot.id);
  }

  /** Stop teaching a subject in this section but keep its history. Frees its timetable periods. */
  async archive(subjectId: ID) {
    await this.subjects.get(subjectId);
    await this.clearTimetable(subjectId);
    return this.subjects.update(subjectId, { archived: true });
  }

  async restore(subjectId: ID) {
    return this.subjects.update(subjectId, { archived: false });
  }

  /**
   * Remove a subject from a section. Refuses when it has student records
   * unless `deleteRecords` is set, in which case everything linked is removed.
   */
  async remove(subjectId: ID, opts: { deleteRecords?: boolean } = {}) {
    await this.subjects.get(subjectId);
    const impact = await this.impact(subjectId);
    if (impact.hasRecords && !opts.deleteRecords) {
      throw new ValidationError("This subject has assignments, exams, unit plans or portfolio posts. Archive it, or confirm deleting those records too.");
    }
    await this.clearTimetable(subjectId);
    for (const a of await this.assignments.list({ where: { subjectId } })) await this.assignments.remove(a.id); // also removes submissions
    for (const e of await this.exams.list({ where: { subjectId } })) await this.results.removeExam(e.id); // results, corrections, history
    for (const u of await this.curriculum.list({ where: { subjectId } })) await this.curriculum.remove(u.id);
    for (const p of await this.portfolio.list({ where: { subjectId } })) await this.portfolio.update(p.id, { subjectId: undefined }); // keep the student's post
    await this.subjects.remove(subjectId);
  }
}
