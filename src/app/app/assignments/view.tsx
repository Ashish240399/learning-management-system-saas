"use client";

import * as React from "react";
import { CalendarClock, CheckCircle2, ClipboardList, Plus, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { PageHeader } from "@/components/shared/page-header";
import { PageSkeleton } from "@/components/shared/loading";
import { EmptyState } from "@/components/shared/empty-state";
import { PaginatedItems } from "@/components/shared/paginated-items";
import { StatusBadge, humanize } from "@/components/shared/status-badge";
import { FormDialog } from "@/components/shared/form-dialog";
import { FilterSelect, Toolbar } from "@/components/shared/toolbar";
import { PersonCell } from "@/components/shared/user-avatar";
import { RowActions } from "@/components/workspace/row-actions";
import { useScope, type Scope } from "@/hooks/use-scope";
import { useLiveQuery } from "@/hooks/use-live-query";
import { useAction } from "@/hooks/use-action";
import { useServices, useSession } from "@/providers/app-provider";
import type { Assignment, Submission } from "@/core/domain/types";
import { cn, formatDate, todayISO } from "@/lib/utils";

export default function AssignmentsPage() {
  const { user } = useSession();
  const { data: scope } = useScope();
  const { data } = useLiveQuery(async (s) => ({ assignments: await s.assignments.list({ orderBy: { field: "dueDate", direction: "desc" } }), submissions: await s.submissions.list() }));
  if (!scope || !data) return <PageSkeleton />;
  return user.role === "admin" || user.role === "teacher" ? <StaffView scope={scope} {...data} /> : <LearnerView scope={scope} {...data} />;
}

function StaffView({ scope, assignments, submissions }: { scope: Scope; assignments: Assignment[]; submissions: Submission[] }) {
  const services = useServices();
  const { user } = useSession();
  const { run } = useAction();
  const [classFilter, setClassFilter] = React.useState("all");
  const [dialog, setDialog] = React.useState<{ open: boolean; value?: Assignment }>({ open: false });
  const [openId, setOpenId] = React.useState<string | null>(null);

  const subjects = user.role === "admin" ? scope.subjects : scope.mySubjects;
  const ids = new Set(subjects.map((s) => s.id));
  const rows = assignments.filter((a) => ids.has(a.subjectId) && (classFilter === "all" || a.classId === classFilter));
  const classes = [...new Set(subjects.map((s) => s.classId))];
  const open = assignments.find((a) => a.id === openId) ?? null;

  return (
    <>
      <PageHeader
        title="Assignments"
        description="Set work, collect submissions and give feedback."
        actions={
          <Button onClick={() => setDialog({ open: true })}>
            <Plus /> New assignment
          </Button>
        }
      />
      <Toolbar>
        <FilterSelect value={classFilter} onChange={setClassFilter} options={[{ value: "all", label: "All classes" }, ...classes.map((c) => ({ value: c, label: scope.classLabel(c) }))]} />
      </Toolbar>
      {!rows.length && <EmptyState icon={ClipboardList} title="No assignments yet" description="Create your first assignment for a class." />}
      <PaginatedItems items={rows} apiPage={{ collection: "assignments", query: { where: classFilter === "all" ? undefined : { classId: classFilter }, orderBy: { field: "dueDate", direction: "desc" } } }} getKey={(a) => a.id} className="grid gap-3" renderItem={(a) => {
          const subs = submissions.filter((s) => s.assignmentId === a.id);
          const total = scope.students.filter((s) => s.classId === a.classId).length;
          const turnedIn = subs.filter((s) => s.status !== "pending").length;
          const toGrade = subs.filter((s) => s.status === "submitted").length;
          const overdue = a.dueDate < todayISO();
          return (
            <Card key={a.id} className="hover:border-primary/40 cursor-pointer gap-3 p-4 transition-colors sm:flex-row sm:items-center" onClick={() => setOpenId(a.id)}>
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{humanize(a.type)}</Badge>
                  <span className="text-muted-foreground text-xs">{scope.classLabel(a.classId)}</span>
                  {a.status !== "published" && <StatusBadge status={a.status} />}
                </div>
                <p className="truncate font-medium">{a.title}</p>
                <p className={cn("text-muted-foreground flex items-center gap-1 text-xs", overdue && "text-foreground/70")}>
                  <CalendarClock className="size-3.5" /> Due {formatDate(a.dueDate)} · {a.maxPoints} pts
                </p>
              </div>
              <div className="flex items-center gap-4 sm:w-72">
                <div className="flex-1">
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-muted-foreground">Turned in</span>
                    <span className="font-medium">{turnedIn}/{total}</span>
                  </div>
                  <Progress value={total ? (turnedIn / total) * 100 : 0} />
                </div>
                {toGrade > 0 && <Badge variant="warning">{toGrade} to grade</Badge>}
                <div onClick={(e) => e.stopPropagation()}>
                  <RowActions
                    onEdit={() => setDialog({ open: true, value: a })}
                    onDelete={() => run(() => services.assignments.remove(a.id), "Assignment deleted")}
                    deleteLabel="this assignment"
                    extra={[{ label: a.status === "closed" ? "Reopen" : "Close submissions", onClick: () => run(() => services.assignments.update(a.id, { status: a.status === "closed" ? "published" : "closed" }), "Updated") }]}
                  />
                </div>
              </div>
            </Card>
          );
      }} />

      <Sheet open={!!open} onOpenChange={(o) => !o && setOpenId(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          {open && <GradingPanel assignment={open} scope={scope} submissions={submissions.filter((s) => s.assignmentId === open.id)} />}
        </SheetContent>
      </Sheet>

      <FormDialog
        wide
        open={dialog.open}
        onOpenChange={(o) => setDialog((d) => ({ ...d, open: o }))}
        title={dialog.value ? "Edit assignment" : "New assignment"}
        initial={dialog.value ?? { type: "homework", maxPoints: 20, dueDate: todayISO(), status: "published" }}
        fields={[
          { name: "title", label: "Title", required: true, full: true },
          { name: "subjectId", label: "Subject & class", type: "select", required: true, options: subjects.filter((s) => !s.archived || s.id === dialog.value?.subjectId).map((s) => ({ value: s.id, label: `${s.name} · ${scope.classLabel(s.classId)}` })) },
          { name: "type", label: "Type", type: "select", required: true, options: ["homework", "worksheet", "project", "quiz"].map((t) => ({ value: t, label: humanize(t) })) },
          { name: "dueDate", label: "Due date", type: "date", required: true },
          { name: "maxPoints", label: "Max points", type: "number", required: true },
          { name: "status", label: "Status", type: "select", required: true, options: [{ value: "draft", label: "Draft (hidden)" }, { value: "published", label: "Published" }, { value: "closed", label: "Closed" }] },
          { name: "instructions", label: "Instructions", type: "textarea" },
        ]}
        onSubmit={async (v) => {
          const classId = scope.subjects.find((s) => s.id === v.subjectId)?.classId;
          const payload = { ...v, classId, instructions: v.instructions ?? "" } as Assignment;
          const res = await run(() => (dialog.value ? services.assignments.update(dialog.value.id, payload) : services.assignments.create({ ...payload, createdBy: user.id })), "Assignment saved");
          return res !== undefined;
        }}
      />
    </>
  );
}

function GradingPanel({ assignment, scope, submissions }: { assignment: Assignment; scope: Scope; submissions: Submission[] }) {
  const services = useServices();
  const { user } = useSession();
  const { run } = useAction();
  const students = scope.students.filter((s) => s.classId === assignment.classId);
  const [draft, setDraft] = React.useState<Record<string, { score: string; feedback: string }>>({});

  return (
    <>
      <SheetHeader>
        <SheetTitle>{assignment.title}</SheetTitle>
        <SheetDescription>
          {scope.subjectName(assignment.subjectId)} · {scope.classLabel(assignment.classId)} · due {formatDate(assignment.dueDate)} · {assignment.maxPoints} pts
        </SheetDescription>
      </SheetHeader>
      <div className="space-y-3 px-4 pb-6">
        {assignment.instructions && <p className="bg-muted/60 rounded-lg p-3 text-sm">{assignment.instructions}</p>}
        <PaginatedItems items={students} apiPage={{ collection: "users", query: { where: { classId: assignment.classId, role: "student" }, orderBy: { field: "name", direction: "asc" } } }} getKey={(st) => st.id} className="grid gap-3" renderItem={(st) => {
          const sub = submissions.find((s) => s.studentId === st.id);
          const d = draft[st.id] ?? { score: sub?.score?.toString() ?? "", feedback: sub?.feedback ?? "" };
          return (
            <div key={st.id} className="rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2">
                <PersonCell name={st.name} sub={sub?.submittedAt ? `Submitted ${formatDate(sub.submittedAt, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : "Not submitted"} />
                <StatusBadge status={sub?.status ?? "pending"} />
              </div>
              {sub?.content && <p className="text-muted-foreground mt-2 text-sm">“{sub.content}”</p>}
              {sub && sub.status !== "pending" && (
                <div className="mt-3 grid gap-2 sm:grid-cols-[96px_1fr_auto]">
                  <Input type="number" inputMode="decimal" placeholder={`/ ${assignment.maxPoints}`} value={d.score} onChange={(e) => setDraft((x) => ({ ...x, [st.id]: { ...d, score: e.target.value } }))} />
                  <Input placeholder="Feedback" value={d.feedback} onChange={(e) => setDraft((x) => ({ ...x, [st.id]: { ...d, feedback: e.target.value } }))} />
                  <Button size="sm" className="h-9" disabled={d.score === ""} onClick={() => run(() => services.assignments.grade(sub.id, Number(d.score), d.feedback, user.id), `Graded ${st.name.split(" ")[0]}`)}>
                    <CheckCircle2 /> {sub.status === "graded" ? "Update" : "Grade"}
                  </Button>
                </div>
              )}
            </div>
          );
        }} />
      </div>
    </>
  );
}

function LearnerView({ scope, assignments, submissions }: { scope: Scope; assignments: Assignment[]; submissions: Submission[] }) {
  const services = useServices();
  const { user } = useSession();
  const { run, pending } = useAction();
  const [filter, setFilter] = React.useState("upcoming");
  const [openId, setOpenId] = React.useState<string | null>(null);
  const [text, setText] = React.useState("");
  const learner = scope.myStudents[0];
  const [studentId, setStudentId] = React.useState(learner?.id ?? "");
  const student = scope.myStudents.find((s) => s.id === studentId) ?? learner;
  if (!student) return <EmptyState title="No student linked to this account" />;

  const mine = assignments.filter((a) => a.classId === student.classId && a.status !== "draft");
  const subOf = (a: Assignment) => submissions.find((s) => s.assignmentId === a.id && s.studentId === student.id);
  const rows = mine.filter((a) => {
    const s = subOf(a);
    if (filter === "upcoming") return a.dueDate >= todayISO() && (!s || s.status === "pending");
    if (filter === "missing") return a.dueDate < todayISO() && (!s || s.status === "pending");
    if (filter === "done") return !!s && s.status !== "pending";
    return true;
  });
  const open = mine.find((a) => a.id === openId) ?? null;
  const openSub = open ? subOf(open) : undefined;

  return (
    <>
      <PageHeader title="Assignments" description={user.role === "parent" ? `Work set for ${student.name}` : "Your homework, projects and quizzes."} />
      <Toolbar>
        <FilterSelect value={filter} onChange={setFilter} options={[{ value: "upcoming", label: "To do" }, { value: "missing", label: "Missing" }, { value: "done", label: "Turned in" }, { value: "all", label: "All" }]} />
        {scope.myStudents.length > 1 && <FilterSelect value={student.id} onChange={setStudentId} options={scope.myStudents.map((s) => ({ value: s.id, label: s.name }))} />}
      </Toolbar>
      {!rows.length && <EmptyState icon={CheckCircle2} title="Nothing here" description="You're all caught up." />}
      <PaginatedItems items={rows} apiPage={filter === "all" ? { collection: "assignments", query: { where: { classId: student.classId }, orderBy: { field: "dueDate", direction: "desc" } } } : undefined} getKey={(a) => a.id} className="grid gap-2" renderItem={(a) => {
          const s = subOf(a);
          return (
            <Card key={a.id} className="hover:border-primary/40 cursor-pointer flex-row items-center gap-3 p-4" onClick={() => { setOpenId(a.id); setText(s?.content ?? ""); }}>
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-orange-500/10 text-orange-500">
                <ClipboardList className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{a.title}</p>
                <p className="text-muted-foreground text-xs">{scope.subjectName(a.subjectId)} · due {formatDate(a.dueDate)}</p>
              </div>
              {s?.status === "graded" ? <Badge variant="success">{s.score}/{a.maxPoints}</Badge> : <StatusBadge status={s?.status ?? (a.dueDate < todayISO() ? "overdue" : "pending")} />}
            </Card>
          );
      }} />

      <Sheet open={!!open} onOpenChange={(o) => !o && setOpenId(null)}>
        <SheetContent side="bottom" className="mx-auto w-full max-w-2xl overflow-y-auto">
          {open && (
            <>
              <SheetHeader>
                <SheetTitle>{open.title}</SheetTitle>
                <SheetDescription>{scope.subjectName(open.subjectId)} · due {formatDate(open.dueDate)} · {open.maxPoints} points</SheetDescription>
              </SheetHeader>
              <div className="space-y-4 px-4 pb-6">
                <p className="bg-muted/60 rounded-lg p-3 text-sm">{open.instructions || "No instructions provided."}</p>
                {openSub?.status === "graded" && (
                  <div className="bg-success/10 rounded-lg p-3 text-sm">
                    <p className="font-semibold">Score: {openSub.score}/{open.maxPoints}</p>
                    {openSub.feedback && <p className="text-muted-foreground mt-1">Teacher feedback: {openSub.feedback}</p>}
                  </div>
                )}
                {user.role === "student" && openSub?.status !== "graded" ? (
                  <div className="space-y-2">
                    <Textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type your answer or paste a link to your work…" />
                    <Button className="w-full sm:w-auto" disabled={pending || open.status !== "published"} onClick={() => run(() => services.assignments.submit(open.id, user.id, text), "Submitted!").then((r) => r && setOpenId(null))}>
                      <Send /> {openSub && openSub.status !== "pending" ? "Resubmit" : "Turn in"}
                    </Button>
                    {open.status !== "published" && <p className="text-muted-foreground text-xs">Submissions are closed.</p>}
                  </div>
                ) : (
                  openSub?.content && <p className="rounded-lg border p-3 text-sm">“{openSub.content}”</p>
                )}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
