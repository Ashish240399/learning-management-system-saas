"use client";

import * as React from "react";
import { Award, BookMarked, Check, FilePenLine, History, Lock, LockOpen, Plus, Save, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import type { Exam, ExamResult, MarkChange, MarkCorrection } from "@/core/domain/types";
import { cn, formatDate, todayISO } from "@/lib/utils";

interface ExamData {
  exams: Exam[];
  results: ExamResult[];
  corrections: MarkCorrection[];
  history: MarkChange[];
}

export default function ExamsPage() {
  const { user } = useSession();
  const { data: scope } = useScope();
  const { data } = useLiveQuery<ExamData>(async (s) => ({
    exams: await s.exams.list({ orderBy: { field: "date", direction: "desc" } }),
    results: await s.exams.results.list(),
    corrections: await s.results.corrections.list({ orderBy: { field: "createdAt", direction: "desc" } }),
    history: await s.results.history.list({ orderBy: { field: "createdAt", direction: "desc" } }),
  }));
  if (!scope || !data) return <PageSkeleton />;
  return user.role === "admin" || user.role === "teacher" ? <StaffExams scope={scope} data={data} /> : <ReportCard scope={scope} data={data} />;
}

const examTitle = (scope: Scope, e: Exam) => `${scope.subjectName(e.subjectId)} — ${e.name}`;

function LockBadge({ exam }: { exam: Exam }) {
  if (exam.status !== "published") return null;
  return exam.editUnlocked ? (
    <Badge variant="warning"><LockOpen /> Unlocked</Badge>
  ) : (
    <Badge variant="outline"><Lock /> Locked</Badge>
  );
}

// ───────────────────────────── Staff ─────────────────────────────

function StaffExams({ scope, data }: { scope: Scope; data: ExamData }) {
  const services = useServices();
  const { user } = useSession();
  const { run } = useAction();
  const isAdmin = user.role === "admin";
  const [classFilter, setClassFilter] = React.useState("all");
  const [dialog, setDialog] = React.useState<{ open: boolean; value?: Exam }>({ open: false });
  const [openId, setOpenId] = React.useState<string | null>(null);
  const actor = { id: user.id, role: user.role };

  const subjects = isAdmin ? scope.subjects : scope.mySubjects;
  const ids = new Set(subjects.map((s) => s.id));
  const rows = data.exams.filter((e) => ids.has(e.subjectId) && (classFilter === "all" || e.classId === classFilter));
  const classes = [...new Set(subjects.map((s) => s.classId))];
  const exam = data.exams.find((e) => e.id === openId) ?? null;
  const pendingFor = (examId: string) => data.corrections.filter((c) => c.examId === examId && c.status === "pending").length;

  return (
    <>
      <PageHeader title="Exams & Report Cards" description="Schedule exams, enter marks and publish results to families." actions={<Button onClick={() => setDialog({ open: true })}><Plus /> Schedule exam</Button>} />

      <CorrectionsPanel scope={scope} data={data} onOpenExam={setOpenId} />

      <Toolbar>
        <FilterSelect value={classFilter} onChange={setClassFilter} options={[{ value: "all", label: "All classes" }, ...classes.map((c) => ({ value: c, label: scope.classLabel(c) }))]} />
      </Toolbar>
      <DataList<Exam>
        rows={rows}
        getKey={(e) => e.id}
        onRowClick={(e) => setOpenId(e.id)}
        empty={<EmptyState icon={BookMarked} title="No exams scheduled" />}
        columns={[
          { key: "name", header: "Exam", primary: true, cell: (e) => <div><p className="font-medium">{examTitle(scope, e)}</p><p className="text-muted-foreground text-xs">{e.term}</p></div> },
          { key: "class", header: "Class", cell: (e) => scope.classLabel(e.classId) },
          { key: "date", header: "Date", cell: (e) => formatDate(e.date) },
          { key: "entered", header: "Marks entered", cell: (e) => `${data.results.filter((r) => r.examId === e.id).length}/${scope.students.filter((s) => s.classId === e.classId).length}` },
          {
            key: "status", header: "Status",
            cell: (e) => (
              <div className="flex flex-wrap gap-1">
                <StatusBadge status={e.status} />
                <LockBadge exam={e} />
                {pendingFor(e.id) > 0 && <Badge variant="warning">{pendingFor(e.id)} correction{pendingFor(e.id) > 1 ? "s" : ""}</Badge>}
              </div>
            ),
          },
        ]}
        actions={(e) => (
          <RowActions
            onEdit={() => setDialog({ open: true, value: e })}
            onDelete={() => run(() => services.results.removeExam(e.id), "Exam deleted")}
            deleteLabel="this exam"
            extra={[
              ...(e.status !== "published" ? [{ label: "Publish results", icon: Send, onClick: () => run(() => services.results.publish(e.id), "Results published and locked") }] : []),
              ...(isAdmin && e.status === "published"
                ? [e.editUnlocked
                    ? { label: "Lock results", icon: Lock, onClick: () => run(() => services.results.lock(e.id, actor), "Results locked") }
                    : { label: "Unlock for editing", icon: LockOpen, onClick: () => run(() => services.results.unlock(e.id, actor), "Unlocked — edits now need a reason") }]
                : []),
            ]}
          />
        )}
      />
      <Sheet open={!!exam} onOpenChange={(o) => !o && setOpenId(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">{exam && <ExamPanel key={exam.id} exam={exam} scope={scope} data={data} />}</SheetContent>
      </Sheet>
      <FormDialog
        open={dialog.open}
        onOpenChange={(o) => setDialog((d) => ({ ...d, open: o }))}
        title={dialog.value ? "Edit exam" : "Schedule exam"}
        initial={dialog.value ?? { term: "Term 1", maxMarks: 100, date: todayISO() }}
        fields={[
          { name: "name", label: "Exam name", required: true, placeholder: "Mid-Term Examination" },
          { name: "term", label: "Term", required: true },
          { name: "subjectId", label: "Subject & class", type: "select", required: true, full: true, options: subjects.filter((s) => !s.archived || s.id === dialog.value?.subjectId).map((s) => ({ value: s.id, label: `${s.name} · ${scope.classLabel(s.classId)}` })) },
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

/** Admin: approval queue. Teacher: status of their own requests. */
function CorrectionsPanel({ scope, data, onOpenExam }: { scope: Scope; data: ExamData; onOpenExam: (id: string) => void }) {
  const { user } = useSession();
  const isAdmin = user.role === "admin";
  const list = isAdmin
    ? data.corrections.filter((c) => c.status === "pending")
    : data.corrections.filter((c) => c.requestedBy === user.id).slice(0, 5);
  if (!list.length) return null;
  const examById = new Map(data.exams.map((e) => [e.id, e]));

  return (
    <Card className="mb-6 gap-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><FilePenLine className="size-4 text-amber-500" /> {isAdmin ? "Correction requests awaiting approval" : "My correction requests"}</CardTitle>
        <CardDescription>{isAdmin ? "Published results are locked. Approving applies the new mark and records it in the exam's history." : "Requests you sent to the administrator."}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2">
        {list.map((c) => {
          const exam = examById.get(c.examId);
          return (
            <div key={c.id} className="flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center">
              <button className="min-w-0 flex-1 text-left" onClick={() => onOpenExam(c.examId)}>
                <p className="text-sm font-medium">
                  {scope.personName(c.studentId)} · <span className="tabular-nums">{c.oldMarks ?? "—"} → {c.newMarks}</span>
                  {exam && <span className="text-muted-foreground font-normal"> / {exam.maxMarks}</span>}
                </p>
                <p className="text-muted-foreground truncate text-xs">{exam ? `${examTitle(scope, exam)} · ${scope.classLabel(exam.classId)}` : "Exam removed"}</p>
                <p className="mt-1 text-xs">“{c.reason}”{isAdmin && <span className="text-muted-foreground"> — {scope.personName(c.requestedBy)}, {formatDate(c.createdAt, { day: "numeric", month: "short" })}</span>}</p>
                {c.reviewNote && <p className="text-muted-foreground mt-1 text-xs">Admin note: {c.reviewNote}</p>}
              </button>
              {isAdmin ? <ReviewButtons correction={c} /> : <StatusBadge status={c.status} />}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

function ReviewButtons({ correction }: { correction: MarkCorrection }) {
  const services = useServices();
  const { user } = useSession();
  const { run } = useAction();
  const actor = { id: user.id, role: user.role };
  return (
    <div className="flex shrink-0 gap-2">
      <FormDialog
        title="Reject correction?"
        trigger={<Button size="sm" variant="outline"><X /> Reject</Button>}
        submitLabel="Reject"
        fields={[{ name: "note", label: "Note to teacher (optional)", type: "textarea" }]}
        onSubmit={async (v) => (await run(() => services.results.reviewCorrection(correction.id, "rejected", actor, { note: v.note }), "Correction rejected")) !== undefined}
      />
      <FormDialog
        title="Approve correction"
        description={`The mark will change from ${correction.oldMarks ?? "—"} to ${correction.newMarks} and be recorded in the exam history.`}
        trigger={<Button size="sm"><Check /> Approve</Button>}
        submitLabel="Approve"
        initial={{ notifyFamily: true }}
        fields={[
          { name: "notifyFamily", label: "Notify the student and parents", type: "switch", full: true },
          { name: "note", label: "Note to teacher (optional)", type: "textarea" },
        ]}
        onSubmit={async (v) => (await run(() => services.results.reviewCorrection(correction.id, "approved", actor, { note: v.note, notifyFamily: v.notifyFamily }), "Correction approved")) !== undefined}
      />
    </div>
  );
}

function ExamPanel({ exam, scope, data }: { exam: Exam; scope: Scope; data: ExamData }) {
  const isAdmin = useSession().user.role === "admin";
  const corrections = data.corrections.filter((c) => c.examId === exam.id);
  const history = data.history.filter((h) => h.examId === exam.id);
  const pending = corrections.filter((c) => c.status === "pending").length;
  return (
    <>
      <SheetHeader>
        <div className="flex flex-wrap gap-1.5">
          <StatusBadge status={exam.status} />
          <LockBadge exam={exam} />
        </div>
        <SheetTitle>{examTitle(scope, exam)}</SheetTitle>
        <SheetDescription>{scope.classLabel(exam.classId)} · {formatDate(exam.date)} · out of {exam.maxMarks}</SheetDescription>
      </SheetHeader>
      <Tabs defaultValue="marks" className="px-4 pb-4">
        <TabsList className="w-full">
          <TabsTrigger value="marks">Marks</TabsTrigger>
          <TabsTrigger value="corrections">Corrections{pending ? ` (${pending})` : ""}</TabsTrigger>
          <TabsTrigger value="history"><History /> History</TabsTrigger>
        </TabsList>
        <TabsContent value="marks">
          <MarksSheet exam={exam} scope={scope} results={data.results.filter((r) => r.examId === exam.id)} corrections={corrections} />
        </TabsContent>
        <TabsContent value="corrections" className="grid gap-2">
          {!corrections.length && <EmptyState title="No correction requests" className="py-8" />}
          {corrections.map((c) => (
            <div key={c.id} className="rounded-lg border p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium">{scope.personName(c.studentId)} · <span className="tabular-nums">{c.oldMarks ?? "—"} → {c.newMarks}</span></p>
                <StatusBadge status={c.status} />
              </div>
              <p className="mt-1">“{c.reason}”</p>
              <p className="text-muted-foreground mt-1 text-xs">
                Requested by {scope.personName(c.requestedBy)} on {formatDate(c.createdAt, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                {c.reviewedBy && ` · ${c.status} by ${scope.personName(c.reviewedBy)}`}
                {c.reviewNote && ` — “${c.reviewNote}”`}
              </p>
              {c.status === "pending" && isAdmin && <div className="mt-2"><ReviewButtons correction={c} /></div>}
            </div>
          ))}
        </TabsContent>
        <TabsContent value="history" className="grid gap-2">
          {!history.length && <EmptyState icon={History} title="No changes since publishing" description="Every mark change after results are published is recorded here." className="py-8" />}
          {history.map((h) => (
            <div key={h.id} className="rounded-lg border p-3 text-sm">
              <p className="font-medium">{scope.personName(h.studentId)} · <span className="tabular-nums">{h.oldMarks ?? "—"} → {h.newMarks ?? "removed"}</span></p>
              <p className="mt-1">“{h.reason}”</p>
              <p className="text-muted-foreground mt-1 text-xs">
                {h.source === "correction" ? "Approved correction" : "Edited while unlocked"} · by {scope.personName(h.changedBy)} · {formatDate(h.createdAt, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}
              </p>
            </div>
          ))}
        </TabsContent>
      </Tabs>
    </>
  );
}

function MarksSheet({ exam, scope, results, corrections }: { exam: Exam; scope: Scope; results: ExamResult[]; corrections: MarkCorrection[] }) {
  const services = useServices();
  const { user } = useSession();
  const { run, pending } = useAction();
  const actor = { id: user.id, role: user.role };
  const isAdmin = user.role === "admin";
  const published = exam.status === "published";
  const locked = published && !exam.editUnlocked;
  const students = scope.students.filter((s) => s.classId === exam.classId);
  const saved = React.useMemo(() => new Map(results.map((r) => [r.studentId, r.marks])), [results]);
  const [marks, setMarks] = React.useState<Record<string, string>>(() => Object.fromEntries(students.map((s) => [s.id, saved.get(s.id)?.toString() ?? ""])));
  const [reason, setReason] = React.useState("");
  const [notifyFamilies, setNotifyFamilies] = React.useState(true);
  const [requestFor, setRequestFor] = React.useState<string | null>(null);

  // Show the latest saved marks whenever they change (e.g. a correction was approved).
  const savedKey = results.map((r) => `${r.studentId}:${r.marks}`).join("|");
  const [syncedKey, setSyncedKey] = React.useState(savedKey);
  if (savedKey !== syncedKey) {
    setSyncedKey(savedKey);
    setMarks(Object.fromEntries(students.map((s) => [s.id, saved.get(s.id)?.toString() ?? ""])));
  }

  const parsed = () => Object.fromEntries(Object.entries(marks).map(([k, v]) => [k, v === "" ? null : Number(v)]));
  const changedCount = students.filter((s) => (saved.get(s.id) ?? null) !== (marks[s.id] === "" ? null : Number(marks[s.id]))).length;
  const entered = Object.values(marks).filter((m) => m !== "").map(Number);
  const avg = entered.length ? Math.round(entered.reduce((a, b) => a + b, 0) / entered.length) : null;
  const pendingFor = (sid: string) => corrections.find((c) => c.studentId === sid && c.status === "pending");
  const requestStudent = students.find((s) => s.id === requestFor);

  return (
    <div className="space-y-3">
      {locked && (
        <div className="bg-muted/60 flex items-start gap-2 rounded-lg p-3 text-sm">
          <Lock className="mt-0.5 size-4 shrink-0" />
          <div className="flex-1">
            <p className="font-medium">Results are published and locked</p>
            <p className="text-muted-foreground text-xs">
              {isAdmin ? "Unlock to edit directly (a reason is required), or review teachers' correction requests." : "To change a mark, use “Request correction”. An administrator will review it."}
            </p>
          </div>
          {isAdmin && <Button size="sm" variant="outline" onClick={() => run(() => services.results.unlock(exam.id, actor), "Unlocked for editing")}><LockOpen /> Unlock</Button>}
        </div>
      )}
      {published && !locked && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          <LockOpen className="mt-0.5 size-4 shrink-0 text-amber-600" />
          <p className="flex-1 text-xs">Unlocked by an administrator. Changes are logged with your reason and visible in History.</p>
          {isAdmin && <Button size="sm" variant="outline" onClick={() => run(() => services.results.lock(exam.id, actor), "Results locked")}><Lock /> Lock</Button>}
        </div>
      )}
      {avg !== null && <p className="text-muted-foreground text-xs">Class average {avg} / {exam.maxMarks}</p>}

      <div className="space-y-2">
        {students.map((s) => {
          const p = pendingFor(s.id);
          return (
            <div key={s.id} className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <PersonCell name={s.name} sub={p ? `Correction pending: ${p.oldMarks ?? "—"} → ${p.newMarks}` : `Roll ${s.rollNo}`} />
              </div>
              {locked ? (
                <>
                  <span className={cn("w-12 text-right text-sm font-medium tabular-nums", p && "text-amber-600")}>{saved.get(s.id) ?? "—"}</span>
                  {!isAdmin && (
                    <Button size="sm" variant="outline" disabled={!!p} onClick={() => setRequestFor(s.id)} title={p ? "Already waiting for approval" : "Request correction"}>
                      <FilePenLine /> <span className="hidden sm:inline">Correct</span>
                    </Button>
                  )}
                </>
              ) : (
                <Input className="w-24" type="number" inputMode="decimal" min={0} max={exam.maxMarks} value={marks[s.id] ?? ""} onChange={(e) => setMarks((m) => ({ ...m, [s.id]: e.target.value }))} placeholder={`/${exam.maxMarks}`} />
              )}
            </div>
          );
        })}
      </div>

      {!published && (
        <div className="bg-background sticky bottom-0 flex gap-2 border-t pt-3">
          <Button className="flex-1" disabled={pending} onClick={() => run(() => services.results.saveMarks(exam.id, parsed(), actor), "Marks saved")}><Save /> Save marks</Button>
          <Button variant="outline" disabled={pending} onClick={() => run(async () => { await services.results.saveMarks(exam.id, parsed(), actor); await services.results.publish(exam.id); }, "Results published and locked")}>
            <Send /> Publish
          </Button>
        </div>
      )}
      {published && !locked && (
        <div className="bg-background sticky bottom-0 grid gap-3 border-t pt-3">
          <div className="grid gap-1.5">
            <Label htmlFor="edit-reason">Reason for change *</Label>
            <Input id="edit-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Re-evaluation after paper review" />
          </div>
          <label className="flex items-center justify-between gap-3 text-sm">
            Notify affected students and parents
            <Switch checked={notifyFamilies} onCheckedChange={setNotifyFamilies} />
          </label>
          <Button disabled={pending || !changedCount || !reason.trim()} onClick={() => run(async () => { await services.results.saveMarks(exam.id, parsed(), actor, { reason, notifyFamilies }); return true; }, `${changedCount} mark(s) updated`).then((ok) => ok && setReason(""))}>
            <Save /> Save {changedCount || ""} change{changedCount === 1 ? "" : "s"}
          </Button>
        </div>
      )}

      {requestStudent && (
        <FormDialog
          open
          onOpenChange={(o) => !o && setRequestFor(null)}
          title={`Request correction — ${requestStudent.name}`}
          description={`Current mark: ${saved.get(requestStudent.id) ?? "—"} / ${exam.maxMarks}. The administrator will be notified.`}
          submitLabel="Send request"
          initial={{}}
          fields={[
            { name: "newMarks", label: "Corrected mark", type: "number", required: true, min: 0, max: exam.maxMarks, full: true },
            { name: "reason", label: "Reason", type: "textarea", required: true, placeholder: "e.g. Totalling error on page 2" },
          ]}
          onSubmit={async (v) =>
            (await run(() => services.results.requestCorrection({ examId: exam.id, studentId: requestStudent.id, newMarks: Number(v.newMarks), reason: v.reason ?? "" }, actor), "Correction request sent")) !== undefined
          }
        />
      )}
    </div>
  );
}

// ───────────────────────────── Students & parents ─────────────────────────────

function ReportCard({ scope, data }: { scope: Scope; data: ExamData }) {
  const { exams, results, history } = data;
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
            const revision = history.find((h) => h.examId === e.id && h.studentId === st.id);
            return { e, marks: r?.marks, pct: r ? Math.round((r.marks / e.maxMarks) * 100) : null, revision };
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
                        {rows.map(({ e, marks, pct, revision }) => (
                          <TableRow key={e.id}>
                            <TableCell className="font-medium">{scope.subjectName(e.subjectId)}</TableCell>
                            <TableCell className="text-muted-foreground">{e.name}</TableCell>
                            <TableCell className="text-right">
                              {marks ?? "—"}/{e.maxMarks}
                              {revision && <Badge variant="secondary" className="ml-2" title={`Revised on ${formatDate(revision.createdAt)}`}>Revised</Badge>}
                            </TableCell>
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
