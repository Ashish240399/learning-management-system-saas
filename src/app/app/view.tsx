"use client";

import Link from "next/link";
import { BookMarked, CalendarCheck, ClipboardList, GraduationCap, IndianRupee, Megaphone, Pin, Sparkles, Users } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { PageSkeleton } from "@/components/shared/loading";
import { EmptyState } from "@/components/shared/empty-state";
import { SimpleAreaChart } from "@/components/shared/charts";
import { StatusBadge } from "@/components/shared/status-badge";
import { useApp, useSession } from "@/providers/app-provider";
import { useLiveQuery } from "@/hooks/use-live-query";
import { MODULE_UI } from "@/config/module-ui";
import { ModuleCatalog } from "@/core/modules/catalog";
import { PERIODS } from "@/core/services/academics.service";
import { FeeService } from "@/core/services/operations.service";
import type { Weekday } from "@/core/domain/types";
import { cn, formatCurrency, formatDate, todayISO } from "@/lib/utils";

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default function DashboardPage() {
  const { canAccess } = useApp();
  const { user, institution } = useSession();
  const today = todayISO();
  const weekday = new Date().getDay() as Weekday | 0;

  const { data } = useLiveQuery(async (s) => {
    const [classes, subjects] = await Promise.all([s.classes.listSorted(), s.subjects.list()]);
    const subjectMap = new Map(subjects.map((x) => [x.id, x]));
    const classLabel = (id?: string) => classes.find((c) => c.id === id)?.name + " – " + classes.find((c) => c.id === id)?.section;

    const isLearner = user.role === "student" || user.role === "parent";
    const learners = user.role === "student" ? [user] : user.role === "parent" ? await s.people.childrenOf(user.id) : [];
    const learnerClassIds = new Set(learners.map((l) => l.classId));
    const active = subjects.filter((x) => !x.archived);
    const mySubjects = user.role === "teacher" ? active.filter((x) => x.teacherId === user.id) : isLearner ? active.filter((x) => learnerClassIds.has(x.classId)) : active;

    const announcements = canAccess("announcements") ? (await s.announcements.feed(user.role)).slice(0, 4) : [];

    // Today's schedule
    let schedule: { period: number; time: string; subject: string; color: string; classLabel: string; room?: string }[] = [];
    if (canAccess("timetable") && weekday !== 0) {
      const slots = await s.timetable.list({ where: { day: weekday } });
      const relevant = slots.filter((sl) =>
        user.role === "teacher" ? subjectMap.get(sl.subjectId)?.teacherId === user.id : isLearner ? learnerClassIds.has(sl.classId) : false,
      );
      schedule = relevant
        .sort((a, b) => a.period - b.period)
        .map((sl) => ({
          period: sl.period, time: PERIODS.find((p) => p.period === sl.period)?.time ?? "", subject: subjectMap.get(sl.subjectId)?.name ?? "—",
          color: subjectMap.get(sl.subjectId)?.color ?? "#999", classLabel: classLabel(sl.classId), room: sl.room,
        }));
    }

    // Assignments
    let dueSoon: { id: string; title: string; dueDate: string; subject: string; submitted: boolean }[] = [];
    let toGrade = 0;
    if (canAccess("assignments")) {
      const assignments = (await s.assignments.list()).filter((a) => a.status === "published");
      if (isLearner) {
        const subs = await s.submissions.list({ where: { studentId: learners.map((l) => l.id) } });
        dueSoon = assignments
          .filter((a) => learnerClassIds.has(a.classId) && a.dueDate >= today)
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
          .slice(0, 5)
          .map((a) => ({ id: a.id, title: a.title, dueDate: a.dueDate, subject: subjectMap.get(a.subjectId)?.name ?? "", submitted: subs.some((x) => x.assignmentId === a.id && x.status !== "pending") }));
      } else {
        const mine = user.role === "teacher" ? assignments.filter((a) => mySubjects.some((x) => x.id === a.subjectId)) : assignments;
        const subs = await s.submissions.list({ where: { assignmentId: mine.map((a) => a.id), status: "submitted" } });
        toGrade = subs.length;
      }
    }

    // Attendance
    let attendanceToday: { classId: string; label: string; marked: boolean }[] = [];
    let learnerAttendance: { name: string; rate: number }[] = [];
    if (canAccess("attendance")) {
      if (isLearner) {
        for (const l of learners) learnerAttendance.push({ name: l.name, rate: l.classId ? (await s.attendance.studentSummary(l.id, l.classId)).rate : 0 });
      } else {
        const relevant = user.role === "teacher" ? classes.filter((c) => c.homeroomTeacherId === user.id) : classes;
        const todays = await s.attendance.list({ where: { date: today } });
        attendanceToday = relevant.map((c) => ({ classId: c.id, label: `${c.name} – ${c.section}`, marked: todays.some((t) => t.classId === c.id) }));
      }
    } else learnerAttendance = [];

    const fees = canAccess("fees") ? (isLearner ? FeeService.stats(await s.fees.forStudents(learners.map((l) => l.id))) : user.role === "admin" ? FeeService.stats(await s.fees.list()) : null) : null;
    const headcount = user.role === "admin" ? await s.reports.headcount() : null;
    const trend = user.role === "admin" && canAccess("attendance") ? (await s.reports.attendanceTrend(14)).map((t) => ({ ...t, label: formatDate(t.date, { day: "numeric", month: "short" }) })) : [];
    const todaySummary = user.role === "admin" && canAccess("attendance") ? await s.reports.attendanceToday() : null;
    const upcomingExams = canAccess("exams")
      ? (await s.exams.list({ where: { status: "scheduled" }, orderBy: { field: "date" } }))
          .filter((e) => (isLearner ? learnerClassIds.has(e.classId) : user.role === "teacher" ? mySubjects.some((x) => x.id === e.subjectId) : true))
          .slice(0, 4)
          .map((e) => ({ ...e, subject: subjectMap.get(e.subjectId)?.name ?? "", classLabel: classLabel(e.classId) }))
      : [];
    const posts = canAccess("portfolio") && isLearner ? (await s.portfolio.feed(learners.map((l) => l.id))).slice(0, 3) : [];

    return { announcements, schedule, dueSoon, toGrade, attendanceToday, learnerAttendance, fees, headcount, trend, todaySummary, upcomingExams, posts, learners, mySubjects };
  }, [user.id, user.role, today]);

  if (!data) return <PageSkeleton />;
  const firstName = user.name.split(" ")[0];
  const quickModules = ModuleCatalog.all().filter((m) => m.id !== "dashboard" && canAccess(m.id));

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${firstName}`}
        description={`${formatDate(new Date(), { weekday: "long", day: "numeric", month: "long" })} · ${institution!.name}`}
      />

      {/* KPI row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {user.role === "admin" && data.headcount && (
          <>
            <StatCard label="Students" value={data.headcount.students} icon={GraduationCap} hint={`${data.headcount.parents} linked parents`} />
            <StatCard label="Staff" value={data.headcount.teachers + data.headcount.admins} icon={Users} tone="text-sky-600 bg-sky-500/10" />
            {data.todaySummary && (
              <StatCard label="Attendance today" value={`${data.todaySummary.rate}%`} icon={CalendarCheck} tone="text-emerald-600 bg-emerald-500/10" hint={`${data.todaySummary.classesMarked} classes marked`} />
            )}
            {data.fees && <StatCard label="Fees collected" value={`${data.fees.collectionRate}%`} icon={IndianRupee} tone="text-amber-600 bg-amber-500/10" hint={`${formatCurrency(data.fees.outstanding)} outstanding`} />}
          </>
        )}
        {user.role === "teacher" && (
          <>
            <StatCard label="My subjects" value={data.mySubjects.length} icon={BookMarked} />
            <StatCard label="Classes today" value={data.schedule.length} icon={CalendarCheck} tone="text-sky-600 bg-sky-500/10" />
            {canAccess("assignments") && <StatCard label="Awaiting grading" value={data.toGrade} icon={ClipboardList} tone="text-orange-600 bg-orange-500/10" />}
            {canAccess("attendance") && (
              <StatCard label="Registers pending" value={data.attendanceToday.filter((a) => !a.marked).length} icon={CalendarCheck} tone="text-emerald-600 bg-emerald-500/10" />
            )}
          </>
        )}
        {(user.role === "student" || user.role === "parent") && (
          <>
            {data.learnerAttendance.map((a) => (
              <StatCard key={a.name} label={user.role === "parent" ? `${a.name.split(" ")[0]}'s attendance` : "My attendance"} value={`${a.rate}%`} icon={CalendarCheck} tone="text-emerald-600 bg-emerald-500/10" />
            ))}
            {canAccess("assignments") && <StatCard label="Upcoming work" value={data.dueSoon.filter((d) => !d.submitted).length} icon={ClipboardList} tone="text-orange-600 bg-orange-500/10" />}
            {canAccess("timetable") && <StatCard label="Classes today" value={data.schedule.length} icon={BookMarked} tone="text-sky-600 bg-sky-500/10" />}
            {data.fees && <StatCard label="Fees due" value={formatCurrency(data.fees.outstanding)} icon={IndianRupee} tone="text-amber-600 bg-amber-500/10" />}
          </>
        )}
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {user.role === "admin" && data.trend.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Attendance trend</CardTitle>
                <CardDescription>Institution-wide, last 14 school days</CardDescription>
              </CardHeader>
              <CardContent>
                <SimpleAreaChart data={data.trend} x="label" y="rate" suffix="%" domain={[60, 100]} />
              </CardContent>
            </Card>
          )}

          {canAccess("timetable") && user.role !== "admin" && (
            <Card>
              <CardHeader>
                <CardTitle>Today&apos;s schedule</CardTitle>
                <CardDescription>{weekday === 0 ? "It's Sunday — enjoy your day off!" : `${data.schedule.length} periods`}</CardDescription>
              </CardHeader>
              <CardContent>
                {data.schedule.length ? (
                  <ol className="relative grid gap-2">
                    {data.schedule.map((p, i) => (
                      <li key={i} className="flex items-center gap-3 rounded-lg border p-3">
                        <span className="text-muted-foreground w-12 shrink-0 text-xs font-medium">{p.time}</span>
                        <span className="h-8 w-1 shrink-0 rounded-full" style={{ background: p.color }} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{p.subject}</p>
                          <p className="text-muted-foreground truncate text-xs">Period {p.period} · {p.classLabel}{p.room ? ` · ${p.room}` : ""}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <EmptyState title="No classes scheduled today" className="py-8" />
                )}
              </CardContent>
            </Card>
          )}

          {(user.role === "student" || user.role === "parent") && canAccess("assignments") && (
            <Card>
              <CardHeader>
                <CardTitle>Upcoming work</CardTitle>
                <CardDescription>Assignments due soon</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-2">
                {data.dueSoon.length ? (
                  data.dueSoon.map((a) => (
                    <Link key={a.id} href="/app/assignments" className="hover:bg-muted/60 flex items-center gap-3 rounded-lg border p-3">
                      <ClipboardList className="text-orange-500 size-4 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{a.title}</p>
                        <p className="text-muted-foreground text-xs">Due {formatDate(a.dueDate)}</p>
                      </div>
                      <StatusBadge status={a.submitted ? "submitted" : "pending"} />
                    </Link>
                  ))
                ) : (
                  <EmptyState title="All caught up!" description="No upcoming assignments." className="py-8" />
                )}
              </CardContent>
            </Card>
          )}

          {(user.role === "admin" || user.role === "teacher") && canAccess("attendance") && data.attendanceToday.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Today&apos;s registers</CardTitle>
                <CardDescription>{user.role === "teacher" ? "Your homeroom classes" : "All classes"}</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-2 sm:grid-cols-2">
                {data.attendanceToday.map((a) => (
                  <Link key={a.classId} href={`/app/attendance?class=${a.classId}`} className="hover:bg-muted/60 flex items-center justify-between rounded-lg border p-3">
                    <span className="text-sm font-medium">{a.label}</span>
                    <StatusBadge status={a.marked ? "completed" : "pending"} />
                  </Link>
                ))}
              </CardContent>
            </Card>
          )}

          {data.posts.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Latest from the portfolio</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3">
                {data.posts.map((p) => (
                  <Link key={p.id} href="/app/portfolio" className="hover:bg-muted/60 flex gap-3 rounded-lg border p-3">
                    <Sparkles className="mt-0.5 size-4 shrink-0 text-amber-500" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{p.title}</p>
                      <p className="text-muted-foreground line-clamp-2 text-xs">{p.body}</p>
                    </div>
                  </Link>
                ))}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Your modules</CardTitle>
              <CardDescription>Everything {institution!.name} has enabled for you</CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-5">
              {quickModules.map((m) => {
                const ui = MODULE_UI[m.id];
                return (
                  <Link key={m.id} href={ui.href} className="hover:bg-muted/60 flex flex-col items-center gap-2 rounded-xl border p-3 text-center transition-colors">
                    <span className={cn("grid size-10 place-items-center rounded-xl", ui.color)}>
                      <ui.icon className="size-5" />
                    </span>
                    <span className="text-xs leading-tight font-medium">{m.name}</span>
                  </Link>
                );
              })}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          {canAccess("announcements") && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Megaphone className="size-4 text-pink-500" /> Announcements
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3">
                {data.announcements.length ? (
                  data.announcements.map((a) => (
                    <Link key={a.id} href="/app/announcements" className="group block">
                      <p className="flex items-center gap-1.5 text-sm font-medium group-hover:underline">
                        {a.pinned && <Pin className="text-primary size-3.5" />} {a.title}
                      </p>
                      <p className="text-muted-foreground line-clamp-2 text-xs">{a.body}</p>
                      <p className="text-muted-foreground mt-1 text-[11px]">{formatDate(a.publishedAt)}</p>
                    </Link>
                  ))
                ) : (
                  <p className="text-muted-foreground text-sm">No announcements.</p>
                )}
              </CardContent>
            </Card>
          )}

          {data.upcomingExams.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Upcoming exams</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-2">
                {data.upcomingExams.map((e) => (
                  <div key={e.id} className="flex items-center justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{e.subject}</p>
                      <p className="text-muted-foreground truncate text-xs">{e.name} · {e.classLabel}</p>
                    </div>
                    <Badge variant="secondary">{formatDate(e.date, { day: "numeric", month: "short" })}</Badge>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {user.role === "admin" && data.fees && (
            <Card>
              <CardHeader>
                <CardTitle>Fee collection</CardTitle>
                <CardDescription>{formatCurrency(data.fees.collected)} of {formatCurrency(data.fees.billed)}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <Progress value={data.fees.collectionRate} />
                <p className="text-muted-foreground text-xs">{data.fees.overdueCount} overdue invoices</p>
              </CardContent>
            </Card>
          )}

          {user.role === "teacher" && (
            <Card>
              <CardHeader>
                <CardTitle>My subjects</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-1.5">
                {data.mySubjects.map((s) => (
                  <Badge key={s.id} variant="outline">
                    <span className="size-2 rounded-full" style={{ background: s.color }} /> {s.name} · {s.code}
                  </Badge>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
