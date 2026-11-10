"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shared/page-header";
import { PageSkeleton } from "@/components/shared/loading";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterSelect, Toolbar } from "@/components/shared/toolbar";
import { PersonCell } from "@/components/shared/user-avatar";
import { StatCard } from "@/components/shared/stat-card";
import { PaginationControls } from "@/components/shared/pagination-controls";
import { useScope } from "@/hooks/use-scope";
import { useLiveQuery } from "@/hooks/use-live-query";
import { useSession } from "@/providers/app-provider";
import { usePaginatedList } from "@/hooks/use-paginated-list";
import { GradebookService } from "@/core/services/assessment.service";
import { cn } from "@/lib/utils";

function tone(pct: number | null) {
  if (pct === null) return "text-muted-foreground";
  if (pct >= 80) return "text-success";
  if (pct >= 60) return "text-foreground";
  return "text-destructive";
}

export default function GradebookPage() {
  const { user } = useSession();
  const { data: scope } = useScope();
  const [classId, setClassId] = React.useState("");
  const isStaff = user.role === "admin" || user.role === "teacher";
  const classes = scope ? (isStaff ? scope.myClasses : scope.myClasses) : [];
  const activeClass = classId || classes[0]?.id || "";

  const { data } = useLiveQuery(
    async (s) => {
      if (!scope || !activeClass) return null;
      const subjects = scope.subjects.filter((x) => x.classId === activeClass);
      const studentIds = isStaff ? scope.students.filter((x) => x.classId === activeClass).map((x) => x.id) : scope.myStudents.filter((x) => x.classId === activeClass).map((x) => x.id);
      return { subjects, rows: await s.gradebook.forClass(activeClass, studentIds, subjects) };
    },
    [activeClass, !!scope],
  );
  const page = usePaginatedList(data?.rows ?? []);

  if (!scope || (activeClass && !data)) return <PageSkeleton />;
  if (!activeClass || !data) return <EmptyState title="No classes to show" />;
  const { subjects, rows } = data;

  if (!isStaff) {
    return (
      <>
        <PageHeader title="Gradebook" description="Average of graded assignments, by subject." />
        {page.items.map((r) => (
          <div key={r.studentId} className="space-y-3">
            {rows.length > 1 && <h2 className="font-semibold">{scope.personName(r.studentId)}</h2>}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard label="Overall" value={r.overall !== null ? `${r.overall}%` : "—"} hint={`Grade ${GradebookService.letter(r.overall)}`} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {subjects.map((s) => {
                const pct = r.bySubject[s.id];
                return (
                  <Card key={s.id} className="gap-3 p-4">
                    <div className="flex items-center justify-between">
                      <p className="flex items-center gap-2 font-medium"><span className="size-2.5 rounded-full" style={{ background: s.color }} />{s.name}</p>
                      <span className={cn("text-lg font-semibold", tone(pct))}>{GradebookService.letter(pct)}</span>
                    </div>
                    <Progress value={pct ?? 0} />
                    <p className="text-muted-foreground text-xs">{pct !== null ? `${pct}% average` : "No graded work yet"}</p>
                  </Card>
                );
              })}
            </div>
          </div>
        ))}
        <PaginationControls {...page} className="mt-4" />
      </>
    );
  }

  const classAvg = (() => {
    const vals = rows.map((r) => r.overall).filter((x): x is number => x !== null);
    return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
  })();

  return (
    <>
      <PageHeader title="Gradebook" description="Automatically calculated from graded assignments." />
      <Toolbar>
        <FilterSelect value={activeClass} onChange={(value) => { setClassId(value); page.onPageChange(1); }} options={classes.map((c) => ({ value: c.id, label: scope.classLabel(c.id) }))} />
      </Toolbar>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Class average" value={classAvg !== null ? `${classAvg}%` : "—"} hint={`Grade ${GradebookService.letter(classAvg)}`} />
        <StatCard label="Students" value={rows.length} />
        <StatCard label="Needs support (<60%)" value={rows.filter((r) => r.overall !== null && r.overall < 60).length} tone="text-destructive bg-destructive/10" />
        <StatCard label="Excelling (≥90%)" value={rows.filter((r) => (r.overall ?? 0) >= 90).length} tone="text-success bg-success/10" />
      </div>
      <Card className="gap-0 py-0">
        <CardHeader className="sr-only"><CardTitle>Grades</CardTitle></CardHeader>
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40">
                <TableHead className="bg-card sticky left-0 z-10 min-w-48">Student</TableHead>
                {subjects.map((s) => <TableHead key={s.id} className="text-center">{s.name}</TableHead>)}
                <TableHead className="text-center">Overall</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {page.items.map((r) => (
                <TableRow key={r.studentId}>
                  <TableCell className="bg-card sticky left-0 z-10"><PersonCell name={scope.personName(r.studentId)} /></TableCell>
                  {subjects.map((s) => {
                    const pct = r.bySubject[s.id];
                    return (
                      <TableCell key={s.id} className={cn("text-center", tone(pct))}>
                        <span className="font-medium">{pct ?? "—"}{pct !== null && "%"}</span>
                        <span className="text-muted-foreground ml-1 text-xs">{GradebookService.letter(pct)}</span>
                      </TableCell>
                    );
                  })}
                  <TableCell className={cn("text-center font-semibold", tone(r.overall))}>{r.overall !== null ? `${r.overall}% · ${GradebookService.letter(r.overall)}` : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <PaginationControls {...page} className="mt-4" />
    </>
  );
}
