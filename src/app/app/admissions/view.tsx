"use client";

import * as React from "react";
import { ChevronRight, Phone, Plus, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { PageSkeleton } from "@/components/shared/loading";
import { StatusBadge, humanize } from "@/components/shared/status-badge";
import { DataList } from "@/components/shared/data-list";
import { PaginatedItems } from "@/components/shared/paginated-items";
import { FormDialog } from "@/components/shared/form-dialog";
import { SearchInput, Toolbar } from "@/components/shared/toolbar";
import { RowActions } from "@/components/workspace/row-actions";
import { useLiveQuery } from "@/hooks/use-live-query";
import { useAction } from "@/hooks/use-action";
import { useServices } from "@/providers/app-provider";
import { ADMISSION_STAGES } from "@/core/services/operations.service";
import type { Admission } from "@/core/domain/types";
import { formatDate } from "@/lib/utils";

const FIELDS = [
  { name: "studentName", label: "Student name", required: true },
  { name: "gradeApplying", label: "Grade applying for", required: true },
  { name: "guardianName", label: "Guardian name", required: true },
  { name: "phone", label: "Phone", required: true },
  { name: "email", label: "Email", type: "email" as const },
  { name: "source", label: "Lead source", type: "select" as const, required: true, options: ["website", "walk_in", "referral", "campaign"].map((s) => ({ value: s, label: humanize(s) })) },
  { name: "stage", label: "Stage", type: "select" as const, required: true, options: ADMISSION_STAGES.map((s) => ({ value: s.id, label: s.label })) },
  { name: "notes", label: "Notes", type: "textarea" as const },
];

export default function AdmissionsPage() {
  const services = useServices();
  const { data } = useLiveQuery((s) => s.admissions.list({ orderBy: { field: "createdAt", direction: "desc" } }));
  const { run } = useAction();
  const [view, setView] = React.useState("board");
  const [q, setQ] = React.useState("");
  const [dialog, setDialog] = React.useState<{ open: boolean; value?: Admission }>({ open: false });
  if (!data) return <PageSkeleton />;
  const rows = data.filter((a) => `${a.studentName} ${a.guardianName} ${a.phone}`.toLowerCase().includes(q.toLowerCase()));
  const next = (stage: Admission["stage"]) => {
    const order: Admission["stage"][] = ADMISSION_STAGES.map((s) => s.id).filter((s) => s !== "rejected");
    const i = order.indexOf(stage);
    return i >= 0 && i < order.length - 1 ? order[i + 1] : null;
  };

  return (
    <>
      <PageHeader title="Admissions" description="Track every enquiry from first contact to enrolment." actions={<Button onClick={() => setDialog({ open: true })}><Plus /> New enquiry</Button>} />
      <Toolbar>
        <SearchInput value={q} onChange={setQ} placeholder="Search applicants…" />
        <Tabs value={view} onValueChange={setView} className="sm:ml-auto">
          <TabsList>
            <TabsTrigger value="board">Pipeline</TabsTrigger>
            <TabsTrigger value="list">List</TabsTrigger>
          </TabsList>
        </Tabs>
      </Toolbar>
      {view === "board" ? (
        <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-3 sm:mx-0 sm:px-0">
          {ADMISSION_STAGES.map((stage) => {
            const items = rows.filter((a) => a.stage === stage.id);
            return (
              <div key={stage.id} className="bg-muted/50 w-72 shrink-0 snap-start rounded-xl p-2">
                <div className="flex items-center justify-between px-2 py-1.5">
                  <p className="text-sm font-semibold">{stage.label}</p>
                  <Badge variant="secondary">{items.length}</Badge>
                </div>
                <PaginatedItems items={items} apiPage={!q.trim() ? { collection: "admissions", query: { where: { stage: stage.id }, orderBy: { field: "createdAt", direction: "desc" } } } : undefined} getKey={(a) => a.id} className="grid gap-2" renderItem={(a) => {
                    const n = next(a.stage);
                    return (
                      <Card key={a.id} className="cursor-pointer gap-2 p-3" onClick={() => setDialog({ open: true, value: a })}>
                        <p className="text-sm font-medium">{a.studentName}</p>
                        <p className="text-muted-foreground text-xs">{a.gradeApplying} · {a.guardianName}</p>
                        <p className="text-muted-foreground flex items-center gap-1 text-xs"><Phone className="size-3" /> {a.phone}</p>
                        <div className="flex items-center justify-between">
                          <Badge variant="outline">{humanize(a.source)}</Badge>
                          {n && (
                            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={(e) => { e.stopPropagation(); void run(() => services.admissions.moveTo(a.id, n), `Moved to ${humanize(n)}`); }}>
                              {humanize(n)} <ChevronRight />
                            </Button>
                          )}
                        </div>
                      </Card>
                    );
                }} paginationClassName="flex-col items-start" />
                  {!items.length && <p className="text-muted-foreground px-2 py-4 text-center text-xs">Empty</p>}
              </div>
            );
          })}
        </div>
      ) : (
        <DataList<Admission>
          rows={rows}
          apiPage={!q.trim() ? { collection: "admissions", query: { orderBy: { field: "createdAt", direction: "desc" } } } : undefined}
          getKey={(a) => a.id}
          onRowClick={(a) => setDialog({ open: true, value: a })}
          columns={[
            { key: "name", header: "Applicant", primary: true, cell: (a) => <div><p className="font-medium">{a.studentName}</p><p className="text-muted-foreground text-xs">{a.gradeApplying}</p></div> },
            { key: "guardian", header: "Guardian", cell: (a) => a.guardianName },
            { key: "phone", header: "Phone", cell: (a) => a.phone },
            { key: "source", header: "Source", cell: (a) => humanize(a.source), hideOnMobile: true },
            { key: "date", header: "Received", cell: (a) => formatDate(a.createdAt), hideOnMobile: true },
            { key: "stage", header: "Stage", cell: (a) => <StatusBadge status={a.stage} /> },
          ]}
          actions={(a) => <RowActions onDelete={() => run(() => services.admissions.remove(a.id), "Enquiry deleted")} deleteLabel="this enquiry" />}
          empty={<Card className="items-center p-10"><UserPlus className="text-muted-foreground" /><p>No enquiries</p></Card>}
        />
      )}
      <FormDialog
        open={dialog.open}
        onOpenChange={(o) => setDialog((d) => ({ ...d, open: o }))}
        title={dialog.value ? dialog.value.studentName : "New enquiry"}
        initial={dialog.value ?? { source: "website", stage: "enquiry" }}
        fields={FIELDS}
        onSubmit={async (v) => (await run(() => (dialog.value ? services.admissions.update(dialog.value.id, v) : services.admissions.create(v as Admission)), "Saved")) !== undefined}
      />
    </>
  );
}
