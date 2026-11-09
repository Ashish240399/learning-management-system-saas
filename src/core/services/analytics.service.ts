import type { Admission, AttendanceRecord, FeeInvoice, Institution, ModuleId, User } from "../domain/types";
import type { IRepository } from "../repositories/repository";
import { ModuleCatalog } from "../modules/catalog";
import type { TenantContext } from "./tenant-context";
import type { AssignmentService, ExamService, SubmissionService } from "./assessment.service";
import type { SubjectService } from "./academics.service";
import { AttendanceService } from "./academics.service";
import { FeeService } from "./operations.service";
import { isoDate } from "../infrastructure/dates";

/** Institution-level analytics composed from several modules. */
export class ReportService {
  constructor(
    private readonly tenant: TenantContext,
    private readonly users: IRepository<User>,
    private readonly attendance: IRepository<AttendanceRecord>,
    private readonly invoices: IRepository<FeeInvoice>,
    private readonly admissions: IRepository<Admission>,
    private readonly subjects: SubjectService,
    private readonly assignments: AssignmentService,
    private readonly submissions: SubmissionService,
    private readonly exams: ExamService,
  ) {}

  async headcount() {
    const users = await this.users.findAll({ where: { institutionId: this.tenant.require(), status: "active" } });
    const by = (r: User["role"]) => users.filter((u) => u.role === r).length;
    return { students: by("student"), teachers: by("teacher"), parents: by("parent"), admins: by("admin") };
  }

  async attendanceTrend(days = 14) {
    const records = await this.attendance.findAll({ where: { institutionId: this.tenant.require() } });
    const byDate = new Map<string, AttendanceRecord[]>();
    for (const r of records) byDate.set(r.date, [...(byDate.get(r.date) ?? []), r]);
    return [...byDate.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-days)
      .map(([date, recs]) => ({ date, rate: AttendanceService.summarize(recs).rate }));
  }

  async attendanceToday() {
    const today = isoDate();
    const recs = await this.attendance.findAll({ where: { institutionId: this.tenant.require(), date: today } });
    return { classesMarked: recs.length, ...AttendanceService.summarize(recs) };
  }

  async performanceBySubject() {
    const subjects = await this.subjects.list();
    const assignments = await this.assignments.list();
    const subs = (await this.submissions.list()).filter((s) => s.status === "graded" && s.score !== undefined);
    const results = await this.exams.results.list();
    const exams = await this.exams.list();
    const byName = new Map<string, { earned: number; possible: number }>();
    const add = (name: string, earned: number, possible: number) => {
      const cur = byName.get(name) ?? { earned: 0, possible: 0 };
      cur.earned += earned;
      cur.possible += possible;
      byName.set(name, cur);
    };
    const subjectName = new Map(subjects.map((s) => [s.id, s.name]));
    const aById = new Map(assignments.map((a) => [a.id, a]));
    for (const s of subs) {
      const a = aById.get(s.assignmentId);
      if (a) add(subjectName.get(a.subjectId) ?? "Other", s.score!, a.maxPoints);
    }
    const eById = new Map(exams.map((e) => [e.id, e]));
    for (const r of results) {
      const e = eById.get(r.examId);
      if (e) add(subjectName.get(e.subjectId) ?? "Other", r.marks, e.maxMarks);
    }
    return [...byName.entries()]
      .map(([subject, v]) => ({ subject, average: v.possible ? Math.round((v.earned / v.possible) * 100) : 0 }))
      .sort((a, b) => b.average - a.average);
  }

  async fees() {
    const invoices = await this.invoices.findAll({ where: { institutionId: this.tenant.require() } });
    const byCategory = new Map<string, { billed: number; collected: number }>();
    for (const i of invoices) {
      const c = byCategory.get(i.category) ?? { billed: 0, collected: 0 };
      c.billed += i.amount;
      c.collected += i.paidAmount;
      byCategory.set(i.category, c);
    }
    return { ...FeeService.stats(invoices), byCategory: [...byCategory.entries()].map(([category, v]) => ({ category, ...v })) };
  }

  async admissionsFunnel() {
    const list = await this.admissions.findAll({ where: { institutionId: this.tenant.require() } });
    const stages: Admission["stage"][] = ["enquiry", "applied", "assessment", "offered", "enrolled"];
    const rank = (s: Admission["stage"]) => stages.indexOf(s);
    // A record in a later stage has passed through every earlier stage.
    return stages.map((stage) => ({ stage, count: list.filter((a) => a.stage !== "rejected" && rank(a.stage) >= rank(stage)).length }));
  }
}

export interface InstitutionMetrics {
  institution: Institution;
  students: number;
  teachers: number;
  mrr: number;
}

/** Cross-tenant metrics for the platform owner. */
export class PlatformService {
  constructor(
    private readonly institutions: IRepository<Institution>,
    private readonly users: IRepository<User>,
  ) {}

  async metrics() {
    const [institutions, users] = await Promise.all([this.institutions.findAll({ orderBy: { field: "createdAt", direction: "desc" } }), this.users.findAll()]);
    const rows: InstitutionMetrics[] = institutions.map((institution) => {
      const mine = users.filter((u) => u.institutionId === institution.id);
      const students = mine.filter((u) => u.role === "student").length;
      const teachers = mine.filter((u) => u.role === "teacher").length;
      const mrr = institution.status === "active" ? students * ModuleCatalog.plan(institution.plan).pricePerStudent : 0;
      return { institution, students, teachers, mrr };
    });
    const adoption = new Map<ModuleId, number>();
    for (const i of institutions) for (const m of i.enabledModules) adoption.set(m, (adoption.get(m) ?? 0) + 1);
    return {
      rows,
      totals: {
        institutions: institutions.length,
        active: institutions.filter((i) => i.status === "active").length,
        trial: institutions.filter((i) => i.status === "trial").length,
        students: rows.reduce((s, r) => s + r.students, 0),
        teachers: rows.reduce((s, r) => s + r.teachers, 0),
        mrr: rows.reduce((s, r) => s + r.mrr, 0),
      },
      adoption: ModuleCatalog.all()
        .filter((m) => !m.core)
        .map((m) => ({ module: m.name, id: m.id, count: adoption.get(m.id) ?? 0 })),
      byPlan: (["starter", "growth", "enterprise"] as const).map((p) => ({ plan: ModuleCatalog.plan(p).name, count: institutions.filter((i) => i.plan === p).length })),
    };
  }
}
