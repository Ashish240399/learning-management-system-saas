"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { CheckCheck, Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { PageHeader } from "@/components/shared/page-header";
import { PageSkeleton } from "@/components/shared/loading";
import { EmptyState } from "@/components/shared/empty-state";
import { StatCard } from "@/components/shared/stat-card";
import { PaginatedItems } from "@/components/shared/paginated-items";
import { FilterSelect, Toolbar } from "@/components/shared/toolbar";
import { PersonCell } from "@/components/shared/user-avatar";
import { StatusBadge } from "@/components/shared/status-badge";
import { useScope } from "@/hooks/use-scope";
import { useLiveQuery } from "@/hooks/use-live-query";
import { useAction } from "@/hooks/use-action";
import { useServices, useSession } from "@/providers/app-provider";
import { AttendanceService } from "@/core/services/academics.service";
import type { AttendanceStatus } from "@/core/domain/types";
import { cn, formatDate, todayISO } from "@/lib/utils";

const STATUSES: { id: AttendanceStatus; short: string; cls: string }[] = [
  { id: "present", short: "P", cls: "data-[on=true]:bg-success data-[on=true]:text-white data-[on=true]:border-success" },
  { id: "absent", short: "A", cls: "data-[on=true]:bg-destructive data-[on=true]:text-white data-[on=true]:border-destructive" },
  { id: "late", short: "L", cls: "data-[on=true]:bg-warning data-[on=true]:text-amber-950 data-[on=true]:border-warning" },
  { id: "excused", short: "E", cls: "data-[on=true]:bg-sky-500 data-[on=true]:text-white data-[on=true]:border-sky-500" },
];

export function AttendanceModule() {
  const { user } = useSession();
  return user.role === "student" || user.role === "parent" ? <LearnerAttendance /> : <AttendanceRegister />;
}

function AttendanceRegister() {
  const services = useServices();
  const { user } = useSession();
  const params = useSearchParams();
  const { data: scope } = useScope();
  const { run, pending } = useAction();
  const [classId, setClassId] = React.useState<string>(params.get("class") ?? "");
  const [date, setDate] = React.useState(todayISO());
  const [entries, setEntries] = React.useState<Record<string, AttendanceStatus>>({});
  const [dirty, setDirty] = React.useState(false);

  const classes = scope ? (user.role === "admin" ? scope.classes : scope.myClasses) : [];
  const activeClass = classId || classes[0]?.id || "";

  const { data } = useLiveQuery(
    async (s) => {
      if (!activeClass) return null;
      const [record, history, students] = await Promise.all([s.attendance.forClassOnDate(activeClass, date), s.attendance.history(activeClass), s.people.students(activeClass)]);
      return { record, history, students };
    },
    [activeClass, date],
  );

  // Load the saved register when the class/date (or the saved version) changes.
  const syncKey = data ? `${activeClass}|${date}|${data.record?.updatedAt ?? "new"}` : null;
  const [syncedKey, setSyncedKey] = React.useState<string | null>(null);
  if (data && syncKey !== syncedKey) {
    setSyncedKey(syncKey);
    setEntries(data.record?.entries ?? {});
    setDirty(false);
  }

  if (!scope) return <PageSkeleton />;
  if (!classes.length) return <EmptyState title="No classes assigned" description="You are not a homeroom or subject teacher for any class yet." />;

  const students = data?.students ?? [];
  const summary = AttendanceService.summarize([{ entries } as never]);
  const unmarked = students.filter((s) => !entries[s.id]).length;
  const set = (id: string, st: AttendanceStatus) => {
    setEntries((e) => ({ ...e, [id]: st }));
    setDirty(true);
  };

  return (
    <>
      <PageHeader title="Attendance" description="Mark the daily register — optimised for one-handed use on a phone." />
      <Toolbar>
        <FilterSelect value={activeClass} onChange={setClassId} options={classes.map((c) => ({ value: c.id, label: scope.classLabel(c.id) }))} />
        <Input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} className="w-full sm:w-44" />
        <div className="flex gap-2 sm:ml-auto">
          <Button
            variant="outline"
            className="flex-1 sm:flex-none"
            onClick={() => {
              setEntries(Object.fromEntries(students.map((s) => [s.id, "present" as AttendanceStatus])));
              setDirty(true);
            }}
          >
            <CheckCheck /> All present
          </Button>
          <Button
            className="flex-1 sm:flex-none"
            disabled={pending || !dirty}
            onClick={() => run(() => services.attendance.mark(activeClass, date, entries, user.id), "Attendance saved").then(() => setDirty(false))}
          >
            {pending ? <Loader2 className="animate-spin" /> : <Save />} Save
          </Button>
        </div>
      </Toolbar>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Present" value={summary.present} tone="text-success bg-success/10" />
        <StatCard label="Absent" value={summary.absent} tone="text-destructive bg-destructive/10" />
        <StatCard label="Late" value={summary.late} />
        <StatCard label="Unmarked" value={unmarked} hint={data?.record ? `Last saved ${formatDate(data.record.updatedAt, { hour: "numeric", minute: "2-digit", day: "numeric", month: "short" })}` : "Not saved yet"} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="gap-0 py-0 lg:col-span-2">
          <PaginatedItems items={students} apiPage={{ collection: "users", query: { where: { classId: activeClass, role: "student" }, orderBy: { field: "rollNo", direction: "asc" } } }} getKey={(s) => s.id} className="divide-y" renderItem={(s) => (
              <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="text-muted-foreground w-6 text-xs">{s.rollNo}</span>
                  <PersonCell name={s.name} sub={s.admissionNo} />
                </div>
                <div className="grid grid-cols-4 gap-1.5 sm:flex">
                  {STATUSES.map((st) => (
                    <button
                      key={st.id}
                      data-on={entries[s.id] === st.id}
                      onClick={() => set(s.id, st.id)}
                      className={cn("hover:bg-muted h-9 min-w-10 rounded-md border text-sm font-semibold transition-colors sm:w-10", st.cls)}
                      aria-label={`${s.name} ${st.id}`}
                      title={st.id}
                    >
                      {st.short}
                    </button>
                  ))}
                </div>
              </div>
          )} />
          {!students.length && <EmptyState title="No students in this class" className="m-4" />}
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent registers</CardTitle>
            <CardDescription>Attendance rate by day</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            {(data?.history ?? []).slice(0, 10).map((r) => {
              const sm = AttendanceService.summarize([r]);
              return (
                <button key={r.id} className="grid gap-1 text-left" onClick={() => setDate(r.date)}>
                  <div className="flex justify-between text-sm">
                    <span className={cn(r.date === date && "text-primary font-medium")}>{formatDate(r.date, { weekday: "short", day: "numeric", month: "short" })}</span>
                    <span className="font-medium">{sm.rate}%</span>
                  </div>
                  <Progress value={sm.rate} />
                </button>
              );
            })}
            {!data?.history.length && <p className="text-muted-foreground text-sm">No registers yet.</p>}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

function LearnerAttendance() {
  const { data: scope } = useScope();
  const { data } = useLiveQuery(
    async (s) => {
      if (!scope) return null;
      return Promise.all(
        scope.myStudents.map(async (st) => {
          const records = st.classId ? await s.attendance.history(st.classId) : [];
          return { student: st, records, summary: AttendanceService.summarize(records, st.id) };
        }),
      );
    },
    [scope?.myStudents.map((s) => s.id).join()],
  );
  if (!scope || !data) return <PageSkeleton />;
  return (
    <>
      <PageHeader title="Attendance" description="Daily attendance record." />
      <div className="space-y-6">
        {data.map(({ student, records, summary }) => (
          <section key={student.id} className="space-y-3">
            {data.length > 1 && <h2 className="font-semibold">{student.name}</h2>}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard label="Attendance rate" value={`${summary.rate}%`} tone="text-success bg-success/10" />
              <StatCard label="Present" value={summary.present} />
              <StatCard label="Absent" value={summary.absent} />
              <StatCard label="Late" value={summary.late} />
            </div>
            <Card>
              <CardHeader>
                <CardTitle>Last 4 weeks</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-10 md:grid-cols-12">
                  {records.slice(0, 24).reverse().map((r) => {
                    const st = r.entries[student.id];
                    return (
                      <div
                        key={r.id}
                        title={`${formatDate(r.date)}: ${st ?? "—"}`}
                        className={cn(
                          "flex aspect-square flex-col items-center justify-center rounded-md text-[10px] font-medium",
                          st === "present" ? "bg-success/15 text-success" : st === "absent" ? "bg-destructive/15 text-destructive" : st === "late" ? "bg-warning/25 text-amber-700" : "bg-muted text-muted-foreground",
                        )}
                      >
                        <span className="text-xs font-semibold">{r.date.slice(8)}</span>
                        <span>{formatDate(r.date, { month: "short" })}</span>
                      </div>
                    );
                  })}
                </div>
                <div className="text-muted-foreground mt-4 flex flex-wrap gap-3 text-xs">
                  {(["present", "absent", "late", "excused"] as const).map((s) => <StatusBadge key={s} status={s} />)}
                </div>
              </CardContent>
            </Card>
          </section>
        ))}
      </div>
    </>
  );
}
