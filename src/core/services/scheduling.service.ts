import type { ID, Subject, TimetableSlot, Weekday } from "../domain/types";
import { ValidationError } from "../domain/errors";
import type { SubjectService, TimetableService } from "./academics.service";

/** Another class the teacher is already timetabled in at the same day/period. */
export interface Clash {
  day: Weekday;
  period: number;
  classId: ID;
  subjectId: ID;
  teacherId: ID;
}

const DAY_SHORT = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * Teacher availability rules: a teacher can't be timetabled in two classes in
 * the same period. Pure static helpers work on already-loaded data (used by the
 * UI to grey out options); instance methods load data and enforce the rule.
 */
export class SchedulingService {
  constructor(
    private readonly timetable: TimetableService,
    private readonly subjects: SubjectService,
  ) {}

  /** Clashes if `subjectId` were placed at classId/day/period. */
  static clashesForSlot(slots: TimetableSlot[], subjects: Map<ID, Subject>, classId: ID, day: Weekday, period: number, subjectId: ID): Clash[] {
    const teacherId = subjects.get(subjectId)?.teacherId;
    if (!teacherId) return [];
    return slots
      .filter((s) => s.day === day && s.period === period && s.classId !== classId && subjects.get(s.subjectId)?.teacherId === teacherId)
      .map((s) => ({ day, period, classId: s.classId, subjectId: s.subjectId, teacherId }));
  }

  /** Clashes if `teacherId` took over every timetabled period of `subjectId`. */
  static clashesForTeacher(slots: TimetableSlot[], subjects: Map<ID, Subject>, subjectId: ID, teacherId: ID): Clash[] {
    const mine = slots.filter((s) => s.subjectId === subjectId);
    const busy = slots.filter((s) => s.subjectId !== subjectId && subjects.get(s.subjectId)?.teacherId === teacherId);
    return mine.flatMap((m) =>
      busy.filter((b) => b.day === m.day && b.period === m.period).map((b) => ({ day: b.day, period: b.period, classId: b.classId, subjectId: b.subjectId, teacherId })),
    );
  }

  /** Every existing double-booking (each clashing slot id). */
  static existingClashes(slots: TimetableSlot[], subjects: Map<ID, Subject>): Set<ID> {
    const byKey = new Map<string, TimetableSlot[]>();
    for (const s of slots) {
      const teacher = subjects.get(s.subjectId)?.teacherId;
      if (!teacher) continue;
      const key = `${teacher}|${s.day}|${s.period}`;
      byKey.set(key, [...(byKey.get(key) ?? []), s]);
    }
    const ids = new Set<ID>();
    for (const group of byKey.values()) if (group.length > 1) group.forEach((s) => ids.add(s.id));
    return ids;
  }

  static describe(clash: Pick<Clash, "day" | "period">) {
    return `${DAY_SHORT[clash.day]} P${clash.period}`;
  }

  private async load() {
    const [slots, subjects] = await Promise.all([this.timetable.list(), this.subjects.list()]);
    return { slots, subjects: new Map(subjects.map((s) => [s.id, s])) };
  }

  /** Place a subject in the timetable, refusing to double-book its teacher. */
  async setSlot(classId: ID, day: Weekday, period: number, subjectId: ID | null, room?: string) {
    if (subjectId) {
      const { slots, subjects } = await this.load();
      const clashes = SchedulingService.clashesForSlot(slots, subjects, classId, day, period, subjectId);
      if (clashes.length) throw new ValidationError(`The teacher of ${subjects.get(subjectId)?.name} is already teaching another class in ${SchedulingService.describe(clashes[0])}`);
    }
    return this.timetable.setSlot(classId, day, period, subjectId, room);
  }

  /** Change (or clear) a subject's teacher, refusing if they're busy in its periods. */
  async assignTeacher(subjectId: ID, teacherId: ID | undefined) {
    if (teacherId) {
      const { slots, subjects } = await this.load();
      const clashes = SchedulingService.clashesForTeacher(slots, subjects, subjectId, teacherId);
      if (clashes.length) {
        const when = clashes.slice(0, 3).map(SchedulingService.describe).join(", ");
        throw new ValidationError(`This teacher already has another class at ${when}${clashes.length > 3 ? ` and ${clashes.length - 3} more period(s)` : ""}`);
      }
    }
    return this.subjects.update(subjectId, { teacherId });
  }
}
