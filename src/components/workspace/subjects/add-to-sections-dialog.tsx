"use client";

import * as React from "react";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Scope } from "@/hooks/use-scope";
import { useAction } from "@/hooks/use-action";
import { useServices } from "@/providers/app-provider";
import type { CatalogSubject } from "@/core/domain/types";
import { cn } from "@/lib/utils";

const NEW = "__new";
const NONE = "__none";

/**
 * Pick a subject from the school-wide list (or create one) and offer it to
 * many sections at once. Sections that already have it are shown but locked.
 */
export function AddToSectionsDialog({ open, onOpenChange, scope, catalog, preset }: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  scope: Scope;
  catalog: CatalogSubject[];
  preset?: { catalogId?: string; classIds?: string[] };
}) {
  const services = useServices();
  const { run, pending } = useAction();
  const [catalogId, setCatalogId] = React.useState("");
  const [newName, setNewName] = React.useState("");
  const [newCode, setNewCode] = React.useState("");
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [teacherId, setTeacherId] = React.useState(NONE);
  const [periods, setPeriods] = React.useState("5");

  // Reset whenever the drawer opens.
  const presetKey = open ? JSON.stringify(preset ?? {}) : null;
  const [lastKey, setLastKey] = React.useState<string | null>(null);
  if (presetKey !== lastKey) {
    setLastKey(presetKey);
    if (presetKey !== null) {
      setCatalogId(preset?.catalogId ?? (catalog.length ? "" : NEW));
      setNewName("");
      setNewCode("");
      setSelected(new Set(preset?.classIds ?? []));
      setTeacherId(NONE);
      setPeriods("5");
    }
  }

  const entry = catalog.find((c) => c.id === catalogId);
  const creating = catalogId === NEW;
  const nameForMatch = (creating ? newName : entry?.name ?? "").trim().toLowerCase();
  const hasIt = (classId: string) =>
    !!nameForMatch && scope.subjects.some((s) => s.classId === classId && !s.archived && (s.catalogId === catalogId || s.name.trim().toLowerCase() === nameForMatch));

  const grades = [...new Set(scope.classes.map((c) => c.grade))].sort((a, b) => a - b);
  const toggle = (id: string, on: boolean) => setSelected((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  const chosen = [...selected].filter((id) => !hasIt(id));

  const submit = async () => {
    const res = await run(async () => {
      let id = catalogId;
      if (creating) id = (await services.subjectAdmin.catalog.add({ name: newName, code: newCode || newName.slice(0, 3) })).id;
      return services.subjectAdmin.addToSections(id, chosen, { teacherId: teacherId === NONE ? undefined : teacherId, weeklyPeriods: Number(periods) });
    });
    if (res) {
      const n = res.created.length;
      toast.success(`${creating ? newName : entry?.name} added to ${n} section${n === 1 ? "" : "s"}${res.skipped.length ? ` (${res.skipped.length} already had it)` : ""}`);
      onOpenChange(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full max-w-2xl gap-0 overflow-hidden rounded-none border-y-0 border-r-0 p-0 sm:max-w-2xl">
        <SheetHeader className="shrink-0 border-b p-6 pr-14 text-left">
          <SheetTitle>Add subject to sections</SheetTitle>
          <SheetDescription>Choose a subject from your school&apos;s list and tick every section that studies it.</SheetDescription>
        </SheetHeader>

        <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto p-6">
          <div className="grid gap-1.5">
            <Label>Subject</Label>
            <Select value={catalogId || undefined} onValueChange={setCatalogId}>
              <SelectTrigger><SelectValue placeholder="Choose a subject…" /></SelectTrigger>
              <SelectContent>
                {catalog.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    <span className="size-2 rounded-full" style={{ background: c.color }} /> {c.name} <span className="text-muted-foreground">· {c.code}</span>
                  </SelectItem>
                ))}
                <SelectItem value={NEW}><Plus /> New subject…</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {creating && (
            <div className="grid grid-cols-[1fr_7rem] gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="new-subject">New subject name</Label>
                <Input id="new-subject" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Environmental Studies" autoFocus />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="new-code">Code</Label>
                <Input id="new-code" value={newCode} onChange={(e) => setNewCode(e.target.value.toUpperCase())} placeholder={newName.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() || "EVS"} maxLength={6} />
              </div>
              <p className="text-muted-foreground col-span-2 -mt-1 text-xs">It will be added to the school-wide subject list too.</p>
            </div>
          )}

          <div className="grid gap-2">
            <div className="flex items-center justify-between">
              <Label>Sections</Label>
              <span className="text-muted-foreground text-xs">{chosen.length} selected</span>
            </div>
            <div className="max-h-64 space-y-3 overflow-y-auto rounded-lg border p-3">
              {grades.map((g) => {
                const inGrade = scope.classes.filter((c) => c.grade === g);
                const available = inGrade.filter((c) => !hasIt(c.id));
                const allOn = available.length > 0 && available.every((c) => selected.has(c.id));
                return (
                  <div key={g}>
                    <label className="mb-1.5 flex items-center gap-2 text-sm font-medium">
                      <Checkbox checked={allOn} disabled={!available.length} onCheckedChange={(v) => available.forEach((c) => toggle(c.id, !!v))} />
                      {inGrade[0]?.name ?? `Grade ${g}`} — all sections
                    </label>
                    <div className="ml-6 flex flex-wrap gap-2">
                      {inGrade.map((c) => {
                        const already = hasIt(c.id);
                        return (
                          <label key={c.id} className={cn("flex items-center gap-1.5 rounded-md border px-2 py-1 text-sm", already ? "text-muted-foreground bg-muted/50" : "cursor-pointer")}>
                            <Checkbox checked={already || selected.has(c.id)} disabled={already} onCheckedChange={(v) => toggle(c.id, !!v)} />
                            {c.section}
                            {already && <span className="text-[11px]">· has it</span>}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-[1fr_8rem] gap-3">
            <div className="grid gap-1.5">
              <Label>Teacher (optional)</Label>
              <Select value={teacherId} onValueChange={setTeacherId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Assign later</SelectItem>
                  {scope.staff.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="periods">Periods / week</Label>
              <Input id="periods" type="number" min={0} max={40} value={periods} onChange={(e) => setPeriods(e.target.value)} />
            </div>
          </div>
        </div>

        <div className="flex shrink-0 flex-col-reverse gap-2 border-t p-4 sm:flex-row sm:justify-end sm:p-6">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={pending || !chosen.length || (!creating && !entry) || (creating && newName.trim().length < 2)} onClick={submit}>
            {pending && <Loader2 className="animate-spin" />} Add to {chosen.length || ""} section{chosen.length === 1 ? "" : "s"}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
