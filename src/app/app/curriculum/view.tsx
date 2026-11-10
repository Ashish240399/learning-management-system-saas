"use client";

import * as React from "react";
import { CalendarRange, Lightbulb, ListChecks, Plus, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { PageHeader } from "@/components/shared/page-header";
import { PageSkeleton } from "@/components/shared/loading";
import { EmptyState } from "@/components/shared/empty-state";
import { PaginatedItems } from "@/components/shared/paginated-items";
import { StatusBadge } from "@/components/shared/status-badge";
import { FormDialog } from "@/components/shared/form-dialog";
import { FilterSelect, SearchInput, Toolbar } from "@/components/shared/toolbar";
import { ConfirmAction } from "@/components/shared/confirm-button";
import { useScope } from "@/hooks/use-scope";
import { useLiveQuery } from "@/hooks/use-live-query";
import { useAction } from "@/hooks/use-action";
import { useServices, useSession } from "@/providers/app-provider";
import type { UnitPlan, UnitStatus } from "@/core/domain/types";
import { addDays, formatDate, parseISODate, todayISO } from "@/lib/utils";

const FLOW: UnitStatus[] = ["draft", "published", "in_progress", "completed"];

export default function CurriculumPage() {
  const services = useServices();
  const { user, institution } = useSession();
  const { data: scope } = useScope();
  const { data: units } = useLiveQuery((s) => s.curriculum.list({ orderBy: { field: "startDate" } }));
  const { run } = useAction();
  const [q, setQ] = React.useState("");
  const [status, setStatus] = React.useState("all");
  const [subject, setSubject] = React.useState("all");
  const [dialog, setDialog] = React.useState<{ open: boolean; value?: UnitPlan }>({ open: false });
  const [viewing, setViewing] = React.useState<UnitPlan | null>(null);

  if (!scope || !units) return <PageSkeleton />;
  const subjects = user.role === "admin" ? scope.subjects : scope.mySubjects;
  const subjectIds = new Set(subjects.map((s) => s.id));
  const rows = units.filter(
    (u) => subjectIds.has(u.subjectId) && (status === "all" || u.status === status) && (subject === "all" || u.subjectId === subject) && u.title.toLowerCase().includes(q.toLowerCase()),
  );
  const subjectOptions = subjects.filter((s) => !s.archived || s.id === dialog.value?.subjectId).map((s) => ({ value: s.id, label: `${s.name}${s.archived ? " (archived)" : ""} · ${scope.classLabel(s.classId)}` }));
  const current = viewing ? units.find((u) => u.id === viewing.id) ?? null : null;

  return (
    <>
      <PageHeader
        title="Curriculum Planner"
        description="Plan inquiry-driven units with objectives, central ideas and assessment — mapped to your framework."
        actions={
          <Button onClick={() => setDialog({ open: true })}>
            <Plus /> New unit
          </Button>
        }
      />
      <Toolbar>
        <SearchInput value={q} onChange={setQ} placeholder="Search units…" />
        <FilterSelect value={subject} onChange={setSubject} options={[{ value: "all", label: "All subjects" }, ...subjectOptions]} className="sm:w-64" />
        <FilterSelect value={status} onChange={setStatus} options={[{ value: "all", label: "Any status" }, ...FLOW.map((f) => ({ value: f, label: f.replace("_", " ") }))]} />
      </Toolbar>

      {!rows.length ? (
        <EmptyState icon={Lightbulb} title="No units planned" description="Start planning your first unit of inquiry." />
      ) : (
        <PaginatedItems
          items={rows}
          apiPage={!q.trim() ? { collection: "units", query: { where: { ...(status !== "all" ? { status } : {}), ...(subject !== "all" ? { subjectId: subject } : {}) }, orderBy: { field: "startDate", direction: "asc" } } } : undefined}
          getKey={(u) => u.id}
          className="grid gap-3 md:grid-cols-2 xl:grid-cols-3"
          renderItem={(u) => {
            const s = scope.subjects.find((x) => x.id === u.subjectId);
            const end = addDays(u.durationWeeks * 7, parseISODate(u.startDate));
            const live = u.startDate <= todayISO() && end >= todayISO();
            return (
              <Card key={u.id} className="hover:border-primary/40 cursor-pointer gap-3 p-4 transition-colors" onClick={() => setViewing(u)}>
                <div className="flex items-start justify-between gap-2">
                  <Badge variant="outline">
                    <span className="size-2 rounded-full" style={{ background: s?.color }} /> {s?.name} · {scope.classLabel(s?.classId)}
                  </Badge>
                  <StatusBadge status={u.status} />
                </div>
                <div>
                  <p className="font-semibold leading-snug">{u.title}</p>
                  {u.centralIdea && <p className="text-muted-foreground mt-1 line-clamp-2 text-sm italic">“{u.centralIdea}”</p>}
                </div>
                <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                  <span className="flex items-center gap-1"><CalendarRange className="size-3.5" /> {formatDate(u.startDate, { day: "numeric", month: "short" })} – {formatDate(end, { day: "numeric", month: "short" })}</span>
                  <span className="flex items-center gap-1"><Target className="size-3.5" /> {u.objectives.length} objectives</span>
                  {live && <Badge variant="success">Running now</Badge>}
                </div>
              </Card>
            );
          }}
        />
      )}

      <Sheet open={!!current} onOpenChange={(o) => !o && setViewing(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
          {current && (
            <>
              <SheetHeader>
                <div className="flex flex-wrap gap-2">
                  <StatusBadge status={current.status} />
                  <Badge variant="secondary">{current.framework}</Badge>
                </div>
                <SheetTitle className="text-xl">{current.title}</SheetTitle>
                <SheetDescription>
                  {scope.subjectName(current.subjectId)} · {current.durationWeeks} weeks from {formatDate(current.startDate)} · by {scope.personName(current.ownerId)}
                </SheetDescription>
              </SheetHeader>
              <div className="space-y-5 px-4 pb-4 text-sm">
                {current.centralIdea && (
                  <section className="bg-primary/5 rounded-lg p-3">
                    <p className="text-primary mb-1 text-xs font-semibold uppercase tracking-wide">Central idea</p>
                    <p className="italic">{current.centralIdea}</p>
                  </section>
                )}
                <section>
                  <p className="mb-2 flex items-center gap-1.5 font-semibold"><Target className="size-4" /> Learning objectives</p>
                  <ul className="list-disc space-y-1 pl-5">{current.objectives.map((o) => <li key={o}>{o}</li>)}</ul>
                </section>
                <section>
                  <p className="mb-2 flex items-center gap-1.5 font-semibold"><Lightbulb className="size-4" /> Inquiry questions</p>
                  <ul className="list-disc space-y-1 pl-5">{current.inquiryQuestions.map((o) => <li key={o}>{o}</li>)}</ul>
                </section>
                {current.assessmentPlan && (
                  <section>
                    <p className="mb-1 flex items-center gap-1.5 font-semibold"><ListChecks className="size-4" /> Assessment</p>
                    <p className="text-muted-foreground">{current.assessmentPlan}</p>
                  </section>
                )}
                {current.resources && (
                  <section>
                    <p className="mb-1 font-semibold">Resources</p>
                    <p className="text-muted-foreground">{current.resources}</p>
                  </section>
                )}
                <section>
                  <p className="mb-2 font-semibold">Workflow</p>
                  <div className="flex flex-wrap gap-2">
                    {FLOW.map((f) => (
                      <Button key={f} size="sm" variant={current.status === f ? "default" : "outline"} onClick={() => run(() => services.curriculum.advance(current.id, f), "Status updated")} className="capitalize">
                        {f.replace("_", " ")}
                      </Button>
                    ))}
                  </div>
                </section>
                <div className="flex gap-2 border-t pt-4">
                  <Button variant="outline" onClick={() => setDialog({ open: true, value: current })}>Edit unit</Button>
                  <ConfirmAction title="Delete this unit?" onConfirm={() => run(() => services.curriculum.remove(current.id), "Unit deleted").then(() => setViewing(null))}>
                    <Button variant="ghost" className="text-destructive">Delete</Button>
                  </ConfirmAction>
                </div>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      <FormDialog
        wide
        open={dialog.open}
        onOpenChange={(o) => setDialog((d) => ({ ...d, open: o }))}
        title={dialog.value ? "Edit unit plan" : "New unit plan"}
        initial={dialog.value ?? { framework: institution?.curriculum ?? "", startDate: todayISO(), durationWeeks: 4, status: "draft" }}
        fields={[
          { name: "title", label: "Unit title", required: true, full: true },
          { name: "subjectId", label: "Subject", type: "select", options: subjectOptions, required: true },
          { name: "framework", label: "Framework / board", placeholder: "IB PYP, CBSE…" },
          { name: "startDate", label: "Start date", type: "date", required: true },
          { name: "durationWeeks", label: "Duration (weeks)", type: "number", required: true },
          { name: "centralIdea", label: "Central idea / big idea", type: "textarea" },
          { name: "objectives", label: "Learning objectives", type: "lines", hint: "One per line" },
          { name: "inquiryQuestions", label: "Inquiry questions", type: "lines", hint: "One per line" },
          { name: "assessmentPlan", label: "Assessment plan", type: "textarea" },
          { name: "resources", label: "Resources", type: "textarea" },
        ]}
        onSubmit={async (v) => {
          const payload = { ...v, objectives: v.objectives ?? [], inquiryQuestions: v.inquiryQuestions ?? [] } as UnitPlan;
          const res = await run(
            () => (dialog.value ? services.curriculum.update(dialog.value.id, payload) : services.curriculum.create({ ...payload, status: "draft", ownerId: user.id })),
            "Unit saved",
          );
          return res !== undefined;
        }}
      />
    </>
  );
}
