"use client";

import * as React from "react";
import { Award, BookMarked, Check, FilePenLine, History, Loader2, Lock, LockOpen, Plus, Save, Send, X } from "lucide-react";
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
import { PaginationControls } from "@/components/shared/pagination-controls";
import { StatusBadge } from "@/components/shared/status-badge";
import { DataList } from "@/components/shared/data-list";
import { PaginatedItems } from "@/components/shared/paginated-items";
import { FormDialog } from "@/components/shared/form-dialog";
import { FilterSelect, Toolbar } from "@/components/shared/toolbar";
import { PersonCell } from "@/components/shared/user-avatar";
import { RowActions } from "@/components/workspace/row-actions";
import { useScope, type Scope } from "@/hooks/use-scope";
import { useLiveQuery } from "@/hooks/use-live-query";
import { DEFAULT_PAGE_SIZE, usePaginatedList } from "@/hooks/use-paginated-list";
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

interface ReportStudent {
  id: string;
  name: string;
  classId?: string;
  rollNo?: string;
}

interface ClassTermReportPage {
  students: ReportStudent[];
  exams: Exam[];
  results: ExamResult[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

interface ReportSeries {
  term: string;
  name: string;
}

interface ReportSeriesResponse {
  series: ReportSeries[];
}

export default function ExamsPage() {
  const { user } = useSession();
  const { data: scope } = useScope();
  const { data } = useLiveQuery<ExamData>(async (s) => {
    const [exams, results] = await Promise.all([
      s.exams.list({ orderBy: { field: "date", direction: "desc" } }),
      s.exams.results.list(),
    ]);
    if (user.role !== "admin" && user.role !== "teacher") return { exams, results, corrections: [], history: [] };
    const [corrections, history] = await Promise.all([
      s.results.corrections.list({ orderBy: { field: "createdAt", direction: "desc" } }),
      s.results.history.list({ orderBy: { field: "createdAt", direction: "desc" } }),
    ]);
    return { exams, results, corrections, history };
  }, [user.role]);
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
  const [section, setSection] = React.useState("exams");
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

      <Tabs value={section} onValueChange={setSection}>
        <TabsList>
          <TabsTrigger value="exams">Exams</TabsTrigger>
          <TabsTrigger value="report-cards">Full report cards</TabsTrigger>
        </TabsList>
        <TabsContent value="exams">
          <CorrectionsPanel scope={scope} data={data} onOpenExam={setOpenId} />
          <Toolbar>
            <FilterSelect value={classFilter} onChange={setClassFilter} options={[{ value: "all", label: "All classes" }, ...classes.map((c) => ({ value: c, label: scope.classLabel(c) }))]} />
          </Toolbar>
          <DataList<Exam>
            rows={rows}
            apiPage={{ collection: "exams", query: { where: classFilter === "all" ? undefined : { classId: classFilter }, orderBy: { field: "date", direction: "desc" } } }}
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
        </TabsContent>
        <TabsContent value="report-cards">
          <StaffReportCards scope={scope} data={data} isAdmin={isAdmin} />
        </TabsContent>
      </Tabs>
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
  const correctionsPage = usePaginatedList(corrections, undefined, { collection: "markCorrections", query: { where: { examId: exam.id }, orderBy: { field: "createdAt", direction: "desc" } } });
  const historyPage = usePaginatedList(history, undefined, { collection: "markHistory", query: { where: { examId: exam.id }, orderBy: { field: "createdAt", direction: "desc" } } });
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
          {correctionsPage.items.map((c) => (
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
          <PaginationControls {...correctionsPage} />
        </TabsContent>
        <TabsContent value="history" className="grid gap-2">
          {!history.length && <EmptyState icon={History} title="No changes since publishing" description="Every mark change after results are published is recorded here." className="py-8" />}
          {historyPage.items.map((h) => (
            <div key={h.id} className="rounded-lg border p-3 text-sm">
              <p className="font-medium">{scope.personName(h.studentId)} · <span className="tabular-nums">{h.oldMarks ?? "—"} → {h.newMarks ?? "removed"}</span></p>
              <p className="mt-1">“{h.reason}”</p>
              <p className="text-muted-foreground mt-1 text-xs">
                {h.source === "correction" ? "Approved correction" : "Edited while unlocked"} · by {scope.personName(h.changedBy)} · {formatDate(h.createdAt, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}
              </p>
            </div>
          ))}
          <PaginationControls {...historyPage} />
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
  const studentPage = usePaginatedList(students, undefined, { collection: "users", query: { where: { classId: exam.classId, role: "student" }, orderBy: { field: "name", direction: "asc" } } });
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
        {studentPage.items.map((s) => {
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
        <PaginationControls {...studentPage} />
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

function reportSeriesKey(series: ReportSeries) {
  return JSON.stringify([series.term, series.name]);
}

function groupExamsBySeries(exams: Exam[]) {
  const grouped = new Map<string, { term: string; name: string; exams: Exam[] }>();
  for (const exam of exams) {
    const key = reportSeriesKey({ term: exam.term, name: exam.name });
    const group = grouped.get(key) ?? { term: exam.term, name: exam.name, exams: [] };
    group.exams.push(exam);
    grouped.set(key, group);
  }
  return [...grouped.values()]
    .map((series) => ({ ...series, exams: series.exams.sort((a, b) => a.date.localeCompare(b.date)) }))
    .sort((a, b) => {
      const aLastDate = a.exams[a.exams.length - 1]?.date ?? "";
      const bLastDate = b.exams[b.exams.length - 1]?.date ?? "";
      return bLastDate.localeCompare(aLastDate) || a.term.localeCompare(b.term, undefined, { numeric: true, sensitivity: "base" }) || a.name.localeCompare(b.name);
    });
}

function StaffReportCards({ scope, data, isAdmin }: { scope: Scope; data: ExamData; isAdmin: boolean }) {
  const apiBacked = useServices().repos.driver === "api";
  const classes = isAdmin ? scope.classes : scope.myClasses;
  const [classId, setClassId] = React.useState(classes[0]?.id ?? "choose");
  const [selectedSeriesKey, setSelectedSeriesKey] = React.useState("");
  const [remoteSeries, setRemoteSeries] = React.useState<{ classId: string; items: ReportSeries[] } | null>(null);
  const [seriesError, setSeriesError] = React.useState<{ classId: string; message: string } | null>(null);
  const activeClassId = classes.some((schoolClass) => schoolClass.id === classId) ? classId : classes[0]?.id ?? "choose";
  const localSeries = groupExamsBySeries(data.exams.filter((exam) => exam.classId === activeClassId));
  const series = apiBacked
    ? remoteSeries?.classId === activeClassId ? remoteSeries.items : []
    : localSeries.map(({ term, name }) => ({ term, name }));
  const seriesKey = series.some((item) => reportSeriesKey(item) === selectedSeriesKey)
    ? selectedSeriesKey
    : series[0] ? reportSeriesKey(series[0]) : "";
  const selectedSeries = series.find((item) => reportSeriesKey(item) === seriesKey);
  const currentError = seriesError?.classId === activeClassId ? seriesError.message : null;
  const seriesLoading = apiBacked && activeClassId !== "choose" && remoteSeries?.classId !== activeClassId && !currentError;

  React.useEffect(() => {
    if (!apiBacked || activeClassId === "choose") return;
    const controller = new AbortController();
    let cancelled = false;
    const params = new URLSearchParams({ classId: activeClassId });
    fetch(`/api/assessment/report-cards?${params}`, { credentials: "same-origin", cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = await response.json().catch(() => ({})) as { error?: unknown };
        if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : "Could not load exam series");
        return body as ReportSeriesResponse;
      })
      .then((result) => {
        if (!cancelled) {
          setSeriesError(null);
          setRemoteSeries({ classId: activeClassId, items: result.series });
        }
      })
      .catch((requestError: unknown) => {
        if (cancelled || (requestError instanceof DOMException && requestError.name === "AbortError")) return;
        setSeriesError({ classId: activeClassId, message: requestError instanceof Error ? requestError.message : "Could not load exam series" });
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [apiBacked, activeClassId]);

  if (!classes.length) return <EmptyState icon={Award} title="No classes available" description="You need a class assignment to review term report cards." />;

  return (
    <div className="space-y-4">
      <Toolbar>
        <FilterSelect value={activeClassId} onChange={(value) => { setClassId(value); setSelectedSeriesKey(""); }} options={classes.map((schoolClass) => ({ value: schoolClass.id, label: scope.classLabel(schoolClass.id) }))} />
        <FilterSelect
          value={seriesKey || "choose"}
          onChange={setSelectedSeriesKey}
          options={[{ value: "choose", label: seriesLoading ? "Loading exam series…" : "Choose an exam" }, ...series.map((item) => ({ value: reportSeriesKey(item), label: `${item.term} · ${item.name}` }))]}
          className="sm:w-64"
        />
      </Toolbar>
      {currentError ? (
        <EmptyState icon={Award} title="Could not load exam series" description={currentError} />
      ) : seriesLoading ? (
        <p className="text-muted-foreground flex items-center justify-center gap-2 py-10 text-sm" role="status"><Loader2 className="size-4 animate-spin" /> Loading exam series…</p>
      ) : selectedSeries ? (
        <ClassTermReportCards key={`${activeClassId}:${reportSeriesKey(selectedSeries)}`} classId={activeClassId} term={selectedSeries.term} examName={selectedSeries.name} scope={scope} data={data} />
      ) : (
        <EmptyState icon={Award} title="No exams for this class" description="Report cards will be available after exams are created." />
      )}
    </div>
  );
}

function ClassTermReportCards({ classId, term, examName, scope, data }: { classId: string; term: string; examName: string; scope: Scope; data: ExamData }) {
  const services = useServices();
  const apiBacked = services.repos.driver === "api";
  const [page, setPage] = React.useState(1);
  const [remote, setRemote] = React.useState<{ key: string; data: ClassTermReportPage } | null>(null);
  const [requestError, setRequestError] = React.useState<{ key: string; message: string } | null>(null);
  const requestKey = `${classId}:${term}:${examName}:${page}`;
  const localStudents = scope.students
    .filter((student) => student.role === "student" && student.classId === classId)
    .sort((a, b) => a.name.localeCompare(b.name));
  const localExams = data.exams.filter((exam) => exam.classId === classId && exam.term === term && exam.name === examName);
  const reportPage = remote?.key === requestKey ? remote.data : null;

  React.useEffect(() => {
    if (!apiBacked) return;
    const controller = new AbortController();
    let cancelled = false;
    const params = new URLSearchParams({ classId, term, examName, page: String(page) });
    fetch(`/api/assessment/report-cards?${params}`, { credentials: "same-origin", cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = await response.json().catch(() => ({})) as { error?: unknown };
        if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : "Could not load term report cards");
        return body as ClassTermReportPage;
      })
      .then((result) => {
        if (!cancelled) {
          setRequestError(null);
          setRemote({ key: requestKey, data: result });
        }
      })
      .catch((requestError: unknown) => {
        if (cancelled || (requestError instanceof DOMException && requestError.name === "AbortError")) return;
        setRequestError({
          key: requestKey,
          message: requestError instanceof Error ? requestError.message : "Could not load term report cards",
        });
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [apiBacked, classId, term, examName, page, requestKey, data]);

  const students = apiBacked ? reportPage?.students ?? [] : localStudents.slice((page - 1) * DEFAULT_PAGE_SIZE, page * DEFAULT_PAGE_SIZE);
  const exams = apiBacked ? reportPage?.exams ?? [] : localExams;
  const examIds = new Set(exams.map((exam) => exam.id));
  const studentIds = new Set(students.map((student) => student.id));
  const results = apiBacked
    ? reportPage?.results ?? []
    : data.results.filter((result) => examIds.has(result.examId) && studentIds.has(result.studentId));
  const total = apiBacked ? reportPage?.total ?? 0 : localStudents.length;
  const pageCount = apiBacked ? reportPage?.totalPages ?? 1 : Math.max(1, Math.ceil(total / DEFAULT_PAGE_SIZE));

  if (apiBacked && requestError?.key === requestKey) return <EmptyState icon={Award} title="Could not load report cards" description={requestError.message} className="py-8" />;
  if (apiBacked && !reportPage) {
    return <p className="text-muted-foreground flex items-center justify-center gap-2 py-10 text-sm" role="status"><Loader2 className="size-4 animate-spin" /> Loading report cards…</p>;
  }
  if (!total) return <EmptyState icon={Award} title="No students in this class" className="py-8" />;

  return (
    <div className="space-y-4">
      <p className="text-muted-foreground text-sm">Each student’s report card for {examName} is ready after every subject exam in this series is published, locked, and has a saved mark.</p>
      <div className="grid gap-4">
        {students.map((student) => (
          <TermReportCard key={student.id} student={student} term={term} examName={examName} exams={exams} results={results} scope={scope} staffView />
        ))}
      </div>
      <PaginationControls page={page} pageCount={pageCount} pageSize={DEFAULT_PAGE_SIZE} total={total} onPageChange={setPage} />
    </div>
  );
}

function TermReportCard({ student, term, examName, exams, results, scope, staffView = false }: {
  student: ReportStudent;
  term: string;
  examName: string;
  exams: Exam[];
  results: ExamResult[];
  scope: Scope;
  staffView?: boolean;
}) {
  const rows = exams
    .filter((exam) => exam.term === term && exam.name === examName)
    .map((exam) => {
      const result = results.find((entry) => entry.examId === exam.id && entry.studentId === student.id);
      const locked = exam.status === "published" && !exam.editUnlocked;
      return { exam, result, locked, complete: locked && !!result };
    })
    .sort((a, b) => scope.subjectName(a.exam.subjectId).localeCompare(scope.subjectName(b.exam.subjectId)) || a.exam.date.localeCompare(b.exam.date));
  const readyCount = rows.filter((row) => row.complete).length;
  const ready = rows.length > 0 && readyCount === rows.length;
  const overall = ready
    ? Math.round(rows.reduce((sum, row) => sum + (row.result!.marks / row.exam.maxMarks) * 100, 0) / rows.length)
    : null;
  const page = usePaginatedList(rows);

  return (
    <Card className="gap-0 overflow-hidden py-0">
      <CardHeader className="flex flex-col gap-2 border-b px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-5">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2"><Award className="size-4 text-amber-500" /> Full report card — {student.name}</CardTitle>
          <CardDescription>{scope.classLabel(student.classId)} · {term} · {examName}{ready && overall !== null ? ` · Overall ${overall}% (${GradebookService.letter(overall)})` : ""}</CardDescription>
        </div>
        <Badge variant={ready ? "success" : "warning"}>{ready ? "Ready" : staffView ? "In progress" : "Preparing"}</Badge>
      </CardHeader>
      {ready ? (
        <CardContent className="px-0 sm:px-4">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Subject</TableHead><TableHead>Exam</TableHead><TableHead>Date</TableHead><TableHead className="text-right">Marks</TableHead><TableHead className="text-right">Grade</TableHead><TableHead>Remarks</TableHead></TableRow></TableHeader>
              <TableBody>
                {page.items.map(({ exam, result }) => {
                  const percent = result ? Math.round((result.marks / exam.maxMarks) * 100) : null;
                  return (
                    <TableRow key={exam.id}>
                      <TableCell className="font-medium">{scope.subjectName(exam.subjectId)}</TableCell>
                      <TableCell>{exam.name}</TableCell>
                      <TableCell className="text-muted-foreground">{formatDate(exam.date, { day: "numeric", month: "short" })}</TableCell>
                      <TableCell className="text-right tabular-nums">{result?.marks}/{exam.maxMarks}</TableCell>
                      <TableCell className="text-right"><Badge variant={percent !== null && percent >= 60 ? "success" : "warning"}>{GradebookService.letter(percent)}</Badge></TableCell>
                      <TableCell className="text-muted-foreground max-w-56 whitespace-normal">{result?.remarks || "—"}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <PaginationControls {...page} className="px-4 py-3" />
        </CardContent>
      ) : staffView ? (
        <CardContent className="space-y-3 p-4 sm:p-5">
          <p className="text-muted-foreground text-sm">{readyCount} of {rows.length} subject exams are locked with marks for this student. The report card appears after every subject is complete.</p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {page.items.filter((row) => !row.complete).map(({ exam }) => (
              <li key={exam.id} className="bg-muted/40 rounded-md px-3 py-2 text-sm">
                <span className="font-medium">{scope.subjectName(exam.subjectId)}</span> · {exam.name}
                <span className="text-muted-foreground block text-xs">{exam.status !== "published" ? "Not published" : exam.editUnlocked ? "Unlocked for editing" : "Mark missing"}</span>
              </li>
            ))}
          </ul>
          <PaginationControls {...page} />
        </CardContent>
      ) : (
        <CardContent className="text-muted-foreground p-4 text-sm sm:p-5">This term report card will appear after all subject marks have been entered and locked.</CardContent>
      )}
    </Card>
  );
}

function ReportCard({ scope, data }: { scope: Scope; data: ExamData }) {
  const { exams, results } = data;
  return (
    <>
      <PageHeader title="Exams & Report Cards" description="View published subject results and complete report cards for each exam series." />
      <PaginatedItems items={scope.myStudents} getKey={(student) => student.id} className="grid gap-6" renderItem={(student) => {
        const classExams = exams.filter((exam) => exam.classId === student.classId);
        const seriesGroups = groupExamsBySeries(classExams);
        const upcoming = classExams.filter((exam) => exam.status === "scheduled" && exam.date >= todayISO()).sort((a, b) => a.date.localeCompare(b.date));
        return (
          <div className="grid gap-4 lg:grid-cols-3">
            <section className="grid content-start gap-3 lg:col-span-2">
              <div>
                <h2 className="font-semibold">{student.name} · {scope.classLabel(student.classId)}</h2>
                <p className="text-muted-foreground text-sm">Results are grouped by exam series. A report card appears once every subject exam in that series is published, locked, and has a saved mark.</p>
              </div>
              {seriesGroups.length ? (
                <PaginatedItems items={seriesGroups} getKey={(group) => reportSeriesKey(group)} className="grid gap-3" renderItem={(group) => (
                  <TermReportCard student={student} term={group.term} examName={group.name} exams={group.exams} results={results} scope={scope} />
                )} />
              ) : <EmptyState title="No term results yet" description="Published exam results will appear here." />}
            </section>
            <Card>
              <CardHeader><CardTitle>Upcoming exams</CardTitle></CardHeader>
              <CardContent className="grid gap-2">
                {upcoming.length ? <PaginatedItems items={upcoming} getKey={(exam) => exam.id} className="grid gap-2" renderItem={(exam) => (
                  <div className="flex items-center justify-between text-sm">
                    <span><span className="font-medium">{scope.subjectName(exam.subjectId)}</span><br /><span className="text-muted-foreground text-xs">{exam.name} · {exam.maxMarks} marks</span></span>
                    <Badge variant="secondary">{formatDate(exam.date, { day: "numeric", month: "short" })}</Badge>
                  </div>
                )} /> : <p className="text-muted-foreground text-sm">Nothing scheduled.</p>}
              </CardContent>
            </Card>
          </div>
        );
      }} />
    </>
  );
}
