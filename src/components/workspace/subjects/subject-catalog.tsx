"use client";

import * as React from "react";
import { BookOpen, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataList } from "@/components/shared/data-list";
import { EmptyState } from "@/components/shared/empty-state";
import { FormDialog } from "@/components/shared/form-dialog";
import { RowActions } from "@/components/workspace/row-actions";
import type { Scope } from "@/hooks/use-scope";
import { useAction } from "@/hooks/use-action";
import { useServices } from "@/providers/app-provider";
import type { CatalogSubject } from "@/core/domain/types";

const SWATCHES: [string, string][] = [
  ["#6366f1", "Indigo"], ["#10b981", "Emerald"], ["#f59e0b", "Amber"], ["#ec4899", "Pink"], ["#0ea5e9", "Sky"],
  ["#8b5cf6", "Violet"], ["#14b8a6", "Teal"], ["#ef4444", "Red"], ["#84cc16", "Lime"], ["#f97316", "Orange"],
];

/** The school-wide master list of subjects. */
export function SubjectCatalog({ scope, catalog, onAddToSections }: { scope: Scope; catalog: CatalogSubject[]; onAddToSections: (catalogId: string) => void }) {
  const services = useServices();
  const { run } = useAction();
  const [dialog, setDialog] = React.useState<{ open: boolean; value?: CatalogSubject }>({ open: false });

  const usage = (id: string) => scope.subjects.filter((s) => s.catalogId === id && !s.archived);
  const fields = [
    { name: "name", label: "Subject name", required: true, full: true, placeholder: "Mathematics" },
    { name: "code", label: "Short code", required: true, placeholder: "MAT", hint: "2–6 letters, used in section codes (MAT6A)" },
    { name: "color", label: "Colour", type: "select" as const, options: SWATCHES.map(([value, label]) => ({ value, label })) },
    { name: "description", label: "Description", type: "textarea" as const },
  ];

  return (
    <>
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-muted-foreground text-sm">
          One list for the whole school, so every section uses the same names. Renaming a subject here renames it in every section.
        </p>
        <Button variant="outline" onClick={() => setDialog({ open: true })}><Plus /> New subject</Button>
      </div>
      <DataList<CatalogSubject>
        rows={catalog}
        apiPage={{ collection: "subjectCatalog", query: { orderBy: { field: "name", direction: "asc" } } }}
        getKey={(c) => c.id}
        empty={<EmptyState icon={BookOpen} title="No subjects yet" description="Add the subjects your school teaches, then offer them to sections." />}
        columns={[
          { key: "name", header: "Subject", primary: true, cell: (c) => <span className="flex items-center gap-2 font-medium"><span className="size-2.5 rounded-full" style={{ background: c.color }} />{c.name}</span> },
          { key: "code", header: "Code", cell: (c) => <Badge variant="outline">{c.code}</Badge> },
          {
            key: "sections", header: "Taught in",
            cell: (c) => {
              const u = usage(c.id);
              return u.length ? <span className="whitespace-normal">{u.map((s) => scope.classLabel(s.classId)).join(", ")}</span> : <span className="text-muted-foreground">Not offered yet</span>;
            },
          },
          { key: "teachers", header: "Teachers", hideOnMobile: true, cell: (c) => [...new Set(usage(c.id).map((s) => s.teacherId).filter(Boolean))].map((t) => scope.personName(t)).join(", ") || "—" },
        ]}
        actions={(c) => (
          <div className="flex items-center gap-1">
            <Button size="sm" variant="ghost" onClick={() => onAddToSections(c.id)}><Plus /> <span className="hidden sm:inline">Sections</span></Button>
            <RowActions
              onEdit={() => setDialog({ open: true, value: c })}
              extra={usage(c.id).length || scope.subjects.some((s) => s.catalogId === c.id) ? [] : [{ label: "Delete from list", icon: Trash2, onClick: () => run(() => services.subjectAdmin.removeCatalogSubject(c.id), `${c.name} removed from the list`) }]}
            />
          </div>
        )}
      />
      <FormDialog
        open={dialog.open}
        onOpenChange={(o) => setDialog((d) => ({ ...d, open: o }))}
        title={dialog.value ? `Edit ${dialog.value.name}` : "New subject"}
        description={dialog.value && usage(dialog.value.id).length ? `Changes apply to all ${usage(dialog.value.id).length} section(s) that teach it.` : undefined}
        initial={dialog.value ?? { color: SWATCHES[catalog.length % SWATCHES.length][0] }}
        fields={fields}
        onSubmit={async (v) => {
          const input = { name: v.name ?? "", code: v.code ?? "", color: v.color, description: v.description };
          const res = await run(() => (dialog.value ? services.subjectAdmin.editCatalogSubject(dialog.value.id, input) : services.subjectAdmin.catalog.add(input)), "Subject saved");
          return res !== undefined;
        }}
      />
    </>
  );
}
