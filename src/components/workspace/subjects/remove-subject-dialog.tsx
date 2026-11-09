"use client";

import * as React from "react";
import { Archive, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useLiveQuery } from "@/hooks/use-live-query";
import { useAction } from "@/hooks/use-action";
import { useServices } from "@/providers/app-provider";
import type { Subject } from "@/core/domain/types";

/** Shows exactly what a subject is linked to, then offers Archive or Delete. */
export function RemoveSubjectDialog({ open, subject, sectionLabel, onClose }: { open: boolean; subject: Subject; sectionLabel: string; onClose: () => void }) {
  const services = useServices();
  const { run, pending } = useAction();
  const [confirmText, setConfirmText] = React.useState("");
  const { data: impact } = useLiveQuery((s) => s.subjectAdmin.impact(subject.id), [subject.id]);

  const lines = impact
    ? ([
        [impact.timetableSlots, "timetable period", "will be freed"],
        [impact.assignments, "assignment", `with ${impact.submissions} student submission${impact.submissions === 1 ? "" : "s"}`],
        [impact.exams, "exam", `with ${impact.examResults} mark${impact.examResults === 1 ? "" : "s"}`],
        [impact.units, "unit plan", ""],
        [impact.portfolioPosts, "portfolio post", "(posts are kept, just untagged)"],
      ] as const).filter(([n]) => n > 0)
    : [];
  const done = () => onClose();

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove {subject.name} from {sectionLabel}?</DialogTitle>
          <DialogDescription>Here&apos;s everything linked to this subject in this section.</DialogDescription>
        </DialogHeader>

        {!impact ? (
          <Skeleton className="h-24" />
        ) : (
          <div className="space-y-4 text-sm">
            {lines.length ? (
              <ul className="bg-muted/50 space-y-1 rounded-lg p-3">
                {lines.map(([n, noun, extra]) => (
                  <li key={noun}>
                    <span className="font-semibold tabular-nums">{n}</span> {noun}{n === 1 ? "" : "s"} {extra}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="bg-muted/50 rounded-lg p-3">Nothing else is linked to it.</p>
            )}

            {impact.hasRecords ? (
              <>
                <div className="rounded-lg border p-3">
                  <p className="font-medium">Archive (recommended)</p>
                  <p className="text-muted-foreground mt-1">
                    Stops teaching it in this section: frees its timetable periods and hides it from new assignments, exams and plans. Marks, submissions and report cards stay. You can restore it later.
                  </p>
                  <Button className="mt-3" disabled={pending} onClick={() => run(() => services.subjectAdmin.archive(subject.id), `${subject.name} archived`).then((r) => r && done())}>
                    <Archive /> Archive subject
                  </Button>
                </div>
                <div className="border-destructive/30 rounded-lg border p-3">
                  <p className="text-destructive font-medium">Delete everything</p>
                  <p className="text-muted-foreground mt-1">Permanently deletes the assignments, submissions, exams and marks listed above. This can&apos;t be undone.</p>
                  <Label htmlFor="confirm-delete" className="mt-3 block font-normal">Type <span className="font-semibold">{subject.name}</span> to confirm</Label>
                  <Input id="confirm-delete" className="mt-1.5" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} />
                  <Button
                    variant="destructive"
                    className="mt-3"
                    disabled={pending || confirmText.trim() !== subject.name}
                    onClick={() => run(async () => { await services.subjectAdmin.remove(subject.id, { deleteRecords: true }); return true; }, `${subject.name} and its records deleted`).then((ok) => ok && done())}
                  >
                    <Trash2 /> Delete subject and records
                  </Button>
                </div>
              </>
            ) : null}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          {impact && !impact.hasRecords && (
            <Button variant="destructive" disabled={pending} onClick={() => run(async () => { await services.subjectAdmin.remove(subject.id); return true; }, `${subject.name} removed from ${sectionLabel}`).then((ok) => ok && done())}>
              {pending && <Loader2 className="animate-spin" />} Remove subject
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
