"use client";

import type { SchoolClass, Subject } from "@/core/domain/types";
import type { PublicUser } from "@/core/services/auth.service";
import { useSession } from "@/providers/app-provider";
import { useLiveQuery } from "./use-live-query";

export interface Scope {
  classes: SchoolClass[];
  subjects: Subject[];
  students: PublicUser[];
  staff: PublicUser[];
  /** Students the current user is "about": self for students, children for parents. */
  myStudents: PublicUser[];
  /** Classes relevant to the user (taught, homeroom, enrolled, or all for admins). */
  myClasses: SchoolClass[];
  mySubjects: Subject[];
  people: Map<string, PublicUser>;
  classLabel: (id?: string) => string;
  subjectName: (id?: string) => string;
  personName: (id?: string) => string;
}

/**
 * Role-aware lookups shared by every module page: which classes, subjects and
 * students the signed-in user is allowed to see.
 */
export function useScope() {
  const { user } = useSession();
  return useLiveQuery<Scope>(async (s) => {
    const [classes, subjects, everyone] = await Promise.all([s.classes.listSorted(), s.subjects.list({ orderBy: { field: "name" } }), s.people.listPeople()]);
    const students = everyone.filter((p) => p.role === "student");
    const staff = everyone.filter((p) => p.role === "teacher" || p.role === "admin");
    const people = new Map(everyone.map((p) => [p.id, p]));

    let myStudents: PublicUser[] = [];
    let myClasses: SchoolClass[] = classes;
    let mySubjects: Subject[] = subjects;
    if (user.role === "student") {
      myStudents = students.filter((p) => p.id === user.id);
    } else if (user.role === "parent") {
      myStudents = students.filter((p) => user.childIds?.includes(p.id));
    } else if (user.role === "teacher") {
      mySubjects = subjects.filter((x) => x.teacherId === user.id);
      const ids = new Set([...mySubjects.map((x) => x.classId), ...classes.filter((c) => c.homeroomTeacherId === user.id).map((c) => c.id)]);
      myClasses = classes.filter((c) => ids.has(c.id));
    }
    if (user.role === "student" || user.role === "parent") {
      const ids = new Set(myStudents.map((x) => x.classId));
      myClasses = classes.filter((c) => ids.has(c.id));
      mySubjects = subjects.filter((x) => ids.has(x.classId));
    }

    const classMap = new Map(classes.map((c) => [c.id, c]));
    const subjectMap = new Map(subjects.map((c) => [c.id, c]));
    return {
      classes, subjects, students, staff, myStudents, myClasses, mySubjects, people,
      classLabel: (id) => {
        const c = id ? classMap.get(id) : undefined;
        return c ? `${c.name} – ${c.section}` : "—";
      },
      subjectName: (id) => (id ? subjectMap.get(id)?.name ?? "—" : "—"),
      personName: (id) => (id ? people.get(id)?.name ?? "Unknown" : "—"),
    };
  }, [user.id, user.role]);
}
