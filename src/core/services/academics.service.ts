import { z } from "zod";
import type { AttendanceRecord, AttendanceStatus, ID, ISODate, SchoolClass, Subject, TimetableSlot, UnitPlan, Weekday } from "../domain/types";
import { ValidationError } from "../domain/errors";
import { TenantCrudService } from "./base.service";
import { isoDate } from "../infrastructure/dates";
import { remoteCommand } from "./remote-command";
import type { IRepository } from "../repositories/repository";
import type { EventBus } from "../infrastructure/event-bus";
import type { TenantContext } from "./tenant-context";

export class ClassService extends TenantCrudService<SchoolClass> {
  protected readonly entityName = "Class";
  protected readonly schema = z.object({
    name: z.string().trim().min(1, "Class name is required"),
    section: z.string().trim().min(1, "Section is required"),
    grade: z.number().int().min(0).max(20),
    capacity: z.number().int().positive(),
  });

  label(c: Pick<SchoolClass, "name" | "section">) {
    return `${c.name} – ${c.section}`;
  }

  async listSorted() {
    const list = await this.list();
    return list.sort((a, b) => a.grade - b.grade || a.section.localeCompare(b.section));
  }
}

export class SubjectService extends TenantCrudService<Subject> {
  protected readonly entityName = "Subject";
  protected readonly schema = z.object({
    name: z.string().trim().min(1, "Subject name is required"),
    code: z.string().trim().min(1, "Code is required"),
    classId: z.string().min(1, "Choose a class"),
    weeklyPeriods: z.number().int().min(0).max(40),
  });

  forClass(classId: ID) {
    return this.list({ where: { classId }, orderBy: { field: "name" } });
  }
  forTeacher(teacherId: ID) {
    return this.list({ where: { teacherId } });
  }
}

export interface AttendanceSummary {
  present: number;
  absent: number;
  late: number;
  excused: number;
  total: number;
  rate: number; // 0..100
}

export class AttendanceService extends TenantCrudService<AttendanceRecord> {
  protected readonly entityName = "Attendance";

  constructor(repo: IRepository<AttendanceRecord>, events: EventBus, tenant: TenantContext, private readonly remoteApi = false) {
    super(repo, events, tenant);
  }

  async forClassOnDate(classId: ID, date: ISODate) {
    const [rec] = await this.list({ where: { classId, date }, limit: 1 });
    return rec ?? null;
  }

  /** Upsert the register for a class/day. */
  async mark(classId: ID, date: ISODate, entries: Record<ID, AttendanceStatus>, markedBy?: ID) {
    if (this.remoteApi) return remoteCommand<AttendanceRecord>("/api/operations", "markAttendance", { classId, date, entries });
    if (date > isoDate()) throw new ValidationError("Attendance cannot be marked for a future date");
    const where = { institutionId: this.tenant.require(), classId, date };
    const patch = { entries, markedBy };
    if (this.repo.upsertBy) return this.repo.upsertBy(where, { ...where, ...patch }, patch);
    const existing = await this.forClassOnDate(classId, date);
    if (existing) return this.update(existing.id, patch);
    return this.create({ classId, date, ...patch });
  }

  static summarize(records: AttendanceRecord[], studentId?: ID): AttendanceSummary {
    const s = { present: 0, absent: 0, late: 0, excused: 0, total: 0, rate: 0 };
    for (const r of records) {
      const values = studentId ? [r.entries[studentId]].filter(Boolean) : Object.values(r.entries);
      for (const v of values) {
        s[v as AttendanceStatus]++;
        s.total++;
      }
    }
    s.rate = s.total ? Math.round(((s.present + s.late) / s.total) * 100) : 0;
    return s;
  }

  async studentSummary(studentId: ID, classId: ID) {
    return AttendanceService.summarize(await this.list({ where: { classId } }), studentId);
  }

  async history(classId?: ID) {
    return this.list({ where: classId ? { classId } : {}, orderBy: { field: "date", direction: "desc" } });
  }
}

export const WEEKDAYS: { id: Weekday; short: string; label: string }[] = [
  { id: 1, short: "Mon", label: "Monday" },
  { id: 2, short: "Tue", label: "Tuesday" },
  { id: 3, short: "Wed", label: "Wednesday" },
  { id: 4, short: "Thu", label: "Thursday" },
  { id: 5, short: "Fri", label: "Friday" },
  { id: 6, short: "Sat", label: "Saturday" },
];
export const PERIODS = [
  { period: 1, time: "08:30" },
  { period: 2, time: "09:20" },
  { period: 3, time: "10:10" },
  { period: 4, time: "11:15" },
  { period: 5, time: "12:05" },
  { period: 6, time: "13:30" },
  { period: 7, time: "14:20" },
];

export class TimetableService extends TenantCrudService<TimetableSlot> {
  protected readonly entityName = "Timetable slot";

  forClass(classId: ID) {
    return this.list({ where: { classId } });
  }

  /** Set (or clear when subjectId is null) one cell of the grid. */
  async setSlot(classId: ID, day: Weekday, period: number, subjectId: ID | null, room?: string) {
    const [existing] = await this.list({ where: { classId, day, period }, limit: 1 });
    if (!subjectId) {
      if (existing) await this.remove(existing.id);
      return null;
    }
    if (existing) return this.update(existing.id, { subjectId, room });
    return this.create({ classId, day, period, subjectId, room });
  }
}

export class CurriculumService extends TenantCrudService<UnitPlan> {
  protected readonly entityName = "Unit plan";
  protected readonly schema = z.object({
    title: z.string().trim().min(3, "Title is too short"),
    subjectId: z.string().min(1, "Choose a subject"),
    durationWeeks: z.number().int().min(1).max(40),
    startDate: z.string().min(1, "Start date is required"),
  });

  advance(id: ID, status: UnitPlan["status"]) {
    return this.update(id, { status });
  }
}
