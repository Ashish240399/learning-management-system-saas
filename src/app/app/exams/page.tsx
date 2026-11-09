"use client";

import * as React from "react";
import { Award, BookMarked, Plus, Save, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shared/page-header";
import { PageSkeleton } from "@/components/shared/loading";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { DataList } from "@/components/shared/data-list";
import { FormDialog } from "@/components/shared/form-dialog";
import { FilterSelect, Toolbar } from "@/components/shared/toolbar";
import { PersonCell } from "@/components/shared/user-avatar";
import { RowActions } from "@/components/workspace/row-actions";
import { useScope, type Scope } from "@/hooks/use-scope";
import { useLiveQuery } from "@/hooks/use-live-query";
import { useAction } from "@/hooks/use-action";
import { useServices, useSession } from "@/providers/app-provider";
import { GradebookService } from "@/core/services/assessment.service";
import type { Exam, ExamResult } from "@/core/domain/types";
import { formatDate, todayISO } from "@/lib/utils";

export default function ExamsPage() {
  const { user } = useSession();
  const { data: scope } = useScope();
  const { data } = useLiveQuery(async (s) => ({ exams: await s.exams.list({ orderBy: { field: "date", direction: "desc" } }), results: await s.exams.results.list() }));
  if (!scope || !data) return <PageSkeleton />;
  return user.role === "admin" || user.role === "teacher" ? <StaffExams scope={scope} {...data} /> : <ReportCard scope={scope} {...data} />;
}

function StaffExams({ scope, exams, results }: { scope: Scope; exams: Exam[]; results: ExamResult[] }) {
  const services = useServices();
  const { user } = useSession();
  const { run } = useAction();
  const [classFilter, setClassFilter] = React.useState("all");
  const [dialog, setDialog] = React.useState<{ open: boolean; value?: Exam }>({ open: false });
  const [marksFor, setMarksFor] = React.useState<string | null>(null);
  const subjects = user.role === "admin" ? scope.subjects : scope.mySubjects;
  const ids = new Set(subjects.map((s) => s.id));
  const rows = exams.filter((e) => ids.has(e.subjectId) && (classFilter === "all" || e.classId === classFilter));
  const classes = [...new Set(subjects.map((s) => s.classId))];
  const exam = exams.find((e) => e.id === marksFor) ?? null;

  return (
    <>
      <PageHeader title="Exams & Report Cards" description="Schedule exams, enter marks and publish results to families." actions={<Button onClick={() => setDialog({ open: true })}><Plus /> Schedule exam</Button>} />
      <Toolbar>
        <FilterSelect value={classFilter} onChange={setClassFilter} options={[{ value: "all", label: "All classes" }, ...classes.map((c) => ({ value: c, label: scope.classLabel(c) }))]} />
      </Toolbar>
      <DataList<Exam>
        rows={rows}
        getKey={(e) => e.id}
        onRowClick={(e) => setMarksFor(e.id)}
        empty={<EmptyState icon={BookMarked} title="No exams scheduled" />}
        columns={[
          { key: "name", header: "Exam", primary: true, cell: (e) => <div><p className="font-medium">{scope.subjectName(e.subjectId)} — {e.name}</p><p className="text-muted-foreground text-xs">{e.term}</p></div> },
          { key: "class", header: "Class", cell: (e) => scope.classLabel(e.classId) },
          { key: "date", header: "Date", cell: (e) => formatDate(e.date) },
          { key: "max", header: "Max", cell: (e) => e.maxMarks },
          { key: "entered", header: "Marks entered", cell: (e) => `${results.filter((r) => r.examId === e.id).length}/${scope.students.filter((s) => s.classId === e.classId).length}` },
          { key: "status", header: "Status", cell: (e) => <StatusBadge status={e.status} /> },
        ]}
        actions={(e) => (
          <RowActions
            onEdit={() => setDialog({ open: true, value: e })}
            onDelete={() => run(() => services.exams.remove(e.id), "Exam deleted")}
            deleteLabel="this exam"
            extra={e.status !== "published" ? [{ label: "Publish results", icon: Send, onClick: () => run(() => services.exams.update(e.id, { status: "published" }), "Results published") }] : []}
          />
        )}
      />
      <Sheet open={!!exam} onOpenChange={(o) => !o && setMarksFor(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">{exam && <MarksEntry exam={exam} scope={scope} results={results.filter((r) => r.examId === exam.id)} />}</SheetContent>
      </Sheet>
      <FormDialog
        open={dialog.open}
        onOpenChange={(o) => setDialog((d) => ({ ...d, open: o }))}
        title={dialog.value ? "Edit exam" : "Schedule exam"}
        initial={dialog.value ?? { term: "Term 1", maxMarks: 100, date: todayISO() }}
        fields={[
          { name: "name", label: "Exam name", required: true, placeholder: "Mid-Term Examination" },
          { name: "term", label: "Term", required: true },
          { name: "subjectId", label: "Subject & class", type: "select", required: true, full: true, options: subjects.map((s) => ({ value: s.id, label: `${s.name} · ${scope.classLabel(s.classId)}` })) },
          { name: "date", label: "Date", type: "date", required: true },
          { name: "maxMarks", label: "Maximum marks", type: "number", required: true },
        ]}
        onSubmit={async (v) => {
          const classId = scope.subjects.find((s) => s.id === v.subjectId)?.classId;
          const payload = { ...v, classId } as Exam;
          const res = await run(() => (dialog.value ? services.exams.update(dialog.value.id, payload) : services.exams.create({ ...payload, status: "scheduled" })), "Exam saved");
          return res !== undefined;
        }}
      />
    </>
  );
}

function MarksEntry({ exam, scope, results }: { exam: Exam; scope: Scope; results: ExamResult[] }) {
  const services = useServices();
  const { run, pending } = useAction();
  const students = scope.students.filter((s) => s.classId === exam.classId);
  const [marks, setMarks] = React.useState<Record<string, string>>(() => Object.fromEntries(students.map((s) => [s.id, results.find((r) => r.studentId === s.id)?.marks.toString() ?? ""])));
  const entered = Object.values(marks).filter((m) => m !== "").map(Number);
  const avg = entered.length ? Math.round(entered.reduce((a, b) => a + b, 0) / entered.length) : null;
  return (
    <>
      <SheetHeader>
        <SheetTitle>{scope.subjectName(exam.subjectId)} — {exam.name}</SheetTitle>
        <SheetDescription>{scope.classLabel(exam.classId)} · {formatDate(exam.date)} · out of {exam.maxMarks}{avg !== null && ` · class average ${avg}`}</SheetDescription>
      </SheetHeader>
      <div className="space-y-2 px-4">
        {students.map((s) => (
          <div key={s.id} className="flex items-center gap-3">
            <div className="min-w-0 flex-1"><PersonCell name={s.name} sub={`Roll ${s.rollNo}`} /></div>
            <Input className="w-24" type="number" inputMode="decimal" min={0} max={exam.maxMarks} value={marks[s.id]} onChange={(e) => setMarks((m) => ({ ...m, [s.id]: e.target.value }))} placeholder={`/${exam.maxMarks}`} />
          </div>
        ))}
      </div>
      <div className="bg-background sticky bottom-0 flex gap-2 border-t p-4">
        <Button className="flex-1" disabled={pending} onClick={() => run(() => services.exams.recordMarks(exam.id, Object.fromEntries(Object.entries(marks).map(([k, v]) => [k, v === "" ? null : Number(v)]))), "Marks saved")}>
          <Save /> Save marks
        </Button>
        {exam.status !== "published" && (
          <Button variant="outline" onClick={() => run(async () => { await services.exams.recordMarks(exam.id, Object.fromEntries(Object.entries(marks).map(([k, v]) => [k, v === "" ? null : Number(v)]))); await services.exams.update(exam.id, { status: "published" }); }, "Results published")}>
            <Send /> Publish
          </Button>
        )}
      </div>
    </>
  );
}

function ReportCard({ scope, exams, results }: { scope: Scope; exams: Exam[]; results: ExamResult[] }) {
  return (
    <>
      <PageHeader title="Exams & Report Card" description="Published results and upcoming exams." />
      <div className="space-y-6">
        {scope.myStudents.map((st) => {
          const mine = exams.filter((e) => e.classId === st.classId);
          const published = mine.filter((e) => e.status === "published");
          const upcoming = mine.filter((e) => e.status === "scheduled" && e.date >= todayISO()).sort((a, b) => a.date.localeCompare(b.date));
          const rows = published.map((e) => {
            const r = results.find((x) => x.examId === e.id && x.studentId === st.id);
            return { e, marks: r?.marks, pct: r ? Math.round((r.marks / e.maxMarks) * 100) : null };
          });
          const vals = rows.map((r) => r.pct).filter((x): x is number => x !== null);
          const overall = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
          return (
            <div key={st.id} className="grid gap-4 lg:grid-cols-3">
              <Card className="lg:col-span-2">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><Award className="size-4 text-amber-500" /> Report card — {st.name}</CardTitle>
                  <CardDescription>{scope.classLabel(st.classId)} · Overall {overall ?? "—"}% ({GradebookService.letter(overall)})</CardDescription>
                </CardHeader>
                <CardContent className="px-0 sm:px-6">
                  {rows.length ? (
                    <Table>
                      <TableHeader><TableRow><TableHead>Subject</TableHead><TableHead>Exam</TableHead><TableHead className="text-right">Marks</TableHead><TableHead className="text-right">Grade</TableHead></TableRow></TableHeader>
                      <TableBody>
                        {rows.map(({ e, marks, pct }) => (
                          <TableRow key={e.id}>
                            <TableCell className="font-medium">{scope.subjectName(e.subjectId)}</TableCell>
                            <TableCell className="text-muted-foreground">{e.name}</TableCell>
                            <TableCell className="text-right">{marks ?? "—"}/{e.maxMarks}</TableCell>
                            <TableCell className="text-right"><Badge variant={pct !== null && pct >= 60 ? "success" : "warning"}>{GradebookService.letter(pct)}</Badge></TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ) : <EmptyState title="No published results yet" className="mx-6" />}
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle>Upcoming exams</CardTitle></CardHeader>
                <CardContent className="grid gap-2">
                  {upcoming.length ? upcoming.map((e) => (
                    <div key={e.id} className="flex items-center justify-between text-sm">
                      <span><span className="font-medium">{scope.subjectName(e.subjectId)}</span><br /><span className="text-muted-foreground text-xs">{e.name} · {e.maxMarks} marks</span></span>
                      <Badge variant="secondary">{formatDate(e.date, { day: "numeric", month: "short" })}</Badge>
                    </div>
                  )) : <p className="text-muted-foreground text-sm">Nothing scheduled.</p>}
                </CardContent>
              </Card>
            </div>
          );
        })}
      </div>
    </>
  );
}
