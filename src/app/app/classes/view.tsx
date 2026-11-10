"use client";

import * as React from "react";
import { Archive, ArchiveRestore, BookOpen, DoorOpen, Pencil, Plus, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/shared/page-header";
import { PageSkeleton } from "@/components/shared/loading";
import { EmptyState } from "@/components/shared/empty-state";
import { PaginatedItems } from "@/components/shared/paginated-items";
import { FormDialog } from "@/components/shared/form-dialog";
import { ConfirmAction } from "@/components/shared/confirm-button";
import { UserAvatar } from "@/components/shared/user-avatar";
import { useScope } from "@/hooks/use-scope";
import { useLiveQuery } from "@/hooks/use-live-query";
import { SchedulingService } from "@/core/services/scheduling.service";
import { useAction } from "@/hooks/use-action";
import { useServices, useSession } from "@/providers/app-provider";
import type { SchoolClass, Subject } from "@/core/domain/types";
import { AddToSectionsDialog } from "@/components/workspace/subjects/add-to-sections-dialog";
import { RemoveSubjectDialog } from "@/components/workspace/subjects/remove-subject-dialog";
import { SubjectCatalog } from "@/components/workspace/subjects/subject-catalog";
import { cn } from "@/lib/utils";

export default function ClassesPage() {
  const services = useServices();
  const { user } = useSession();
  const isAdmin = user.role === "admin";
  const { data: scope } = useScope();
  const { data: slots } = useLiveQuery((s) => s.timetable.list());
  const { data: catalog } = useLiveQuery((s) => s.subjectAdmin.catalog.listSorted());
  const [tab, setTab] = React.useState("sections");
  const [bulk, setBulk] = React.useState<{ open: boolean; catalogId?: string; classIds?: string[] }>({ open: false });
  // Keep the subject after closing so the dialog can animate out cleanly
  // (unmounting a Radix dialog mid-close can leave the page inert).
  const [removing, setRemoving] = React.useState<{ open: boolean; subject?: Subject; label?: string }>({ open: false });
  const { run } = useAction();
  const [classDialog, setClassDialog] = React.useState<{ open: boolean; value?: SchoolClass }>({ open: false });
  const [subjectDialog, setSubjectDialog] = React.useState<{ open: boolean; classId?: string; value?: Subject }>({ open: false });

  if (!scope) return <PageSkeleton />;
  const classes = isAdmin ? scope.classes : scope.myClasses;
  const teacherOptions = scope.staff.map((t) => ({ value: t.id, label: t.name }));

  // For an existing subject, grey out teachers who already teach another class
  // in one of this subject's timetabled periods.
  const editing = subjectDialog.value;
  const subjectMap = new Map(scope.subjects.map((s) => [s.id, s]));
  const subjectPeriods = editing ? (slots ?? []).filter((s) => s.subjectId === editing.id).length : 0;
  const subjectTeacherOptions = scope.staff.map((t) => {
    if (!editing || t.id === editing.teacherId) return { value: t.id, label: t.name, hint: editing && t.id === editing.teacherId ? "Current teacher" : undefined };
    const clashes = SchedulingService.clashesForTeacher(slots ?? [], subjectMap, editing.id, t.id);
    if (!clashes.length) return { value: t.id, label: t.name, hint: subjectPeriods ? "Free in all periods" : undefined };
    const first = clashes[0];
    return {
      value: t.id,
      label: t.name,
      disabled: true,
      hint: `Busy: ${SchedulingService.describe(first)} with ${scope.classLabel(first.classId)}${clashes.length > 1 ? ` +${clashes.length - 1} more` : ""}`,
    };
  });

  return (
    <>
      <PageHeader
        title="Classes"
        description={isAdmin ? "Sections, homerooms and the subjects taught in each." : "Classes you teach or mentor."}
        actions={
          isAdmin && (
            <>
              <Button variant="outline" onClick={() => setBulk({ open: true })}>
                <BookOpen /> Add subject to sections
              </Button>
              <Button onClick={() => setClassDialog({ open: true })}>
                <Plus /> New class
              </Button>
            </>
          )
        }
      />
      <Tabs value={tab} onValueChange={setTab}>
        {isAdmin && (
          <TabsList className="mb-2">
            <TabsTrigger value="sections">Sections ({classes.length})</TabsTrigger>
            <TabsTrigger value="catalog">Subject list ({catalog?.length ?? 0})</TabsTrigger>
          </TabsList>
        )}
        <TabsContent value="catalog">
          <SubjectCatalog scope={scope} catalog={catalog ?? []} onAddToSections={(catalogId) => setBulk({ open: true, catalogId })} />
        </TabsContent>
        <TabsContent value="sections">
      {!classes.length && <EmptyState title="No classes yet" description="Create your first class to start adding students and subjects." />}
      <PaginatedItems items={classes} apiPage={{ collection: "classes", query: { orderBy: { field: "name", direction: "asc" } } }} getKey={(c) => c.id} className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" renderItem={(c) => {
          const students = scope.students.filter((s) => s.classId === c.id);
          const subjects = scope.subjects.filter((s) => s.classId === c.id);
          const homeroom = c.homeroomTeacherId ? scope.people.get(c.homeroomTeacherId) : undefined;
          return (
            <Card key={c.id} className="gap-4">
              <CardHeader className="flex flex-row items-start justify-between gap-2">
                <div>
                  <CardTitle className="text-lg">
                    {c.name} <span className="text-muted-foreground font-normal">– {c.section}</span>
                  </CardTitle>
                  <p className="text-muted-foreground mt-1 flex items-center gap-3 text-xs">
                    <span className="flex items-center gap-1"><Users className="size-3.5" /> {students.length}/{c.capacity}</span>
                    {c.room && <span className="flex items-center gap-1"><DoorOpen className="size-3.5" /> {c.room}</span>}
                  </p>
                </div>
                {isAdmin && (
                  <div className="flex">
                    <Button variant="ghost" size="icon-sm" aria-label="Edit class" onClick={() => setClassDialog({ open: true, value: c })}>
                      <Pencil />
                    </Button>
                    <ConfirmAction
                      title={`Delete ${c.name} – ${c.section}?`}
                      description={students.length ? "Move or remove the students in this class first." : "Its subjects and timetable will also be removed. Classes with assignments, exams or plans can't be deleted."}
                      onConfirm={() =>
                        run(async () => {
                          if (students.length) throw new Error("This class still has students");
                          for (const s of subjects) {
                            if ((await services.subjectAdmin.impact(s.id)).hasRecords) throw new Error(`${s.name} in this class has assignments, exams or plans — archive or remove it first`);
                          }
                          for (const s of subjects) await services.subjectAdmin.remove(s.id);
                          await services.classes.remove(c.id);
                        }, "Class deleted")
                      }
                    >
                      <Button variant="ghost" size="icon-sm" aria-label="Delete class" className="text-muted-foreground hover:text-destructive">
                        <Trash2 />
                      </Button>
                    </ConfirmAction>
                  </div>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                <Progress value={(students.length / c.capacity) * 100} />
                <div className="flex items-center gap-2 text-sm">
                  {homeroom ? (
                    <>
                      <UserAvatar name={homeroom.name} className="size-7" />
                      <span>
                        <span className="text-muted-foreground text-xs">Homeroom</span>
                        <br />
                        {homeroom.name}
                      </span>
                    </>
                  ) : (
                    <span className="text-muted-foreground">No homeroom teacher</span>
                  )}
                </div>
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-muted-foreground flex items-center gap-1 text-xs font-semibold uppercase tracking-wide">
                      <BookOpen className="size-3.5" /> Subjects
                    </p>
                    {isAdmin && (
                      <Button variant="ghost" size="sm" className="h-7" onClick={() => setBulk({ open: true, classIds: [c.id] })}>
                        <Plus /> Add
                      </Button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {subjects.filter((s) => !s.archived).map((s) =>
                      isAdmin ? (
                        <DropdownMenu key={s.id} modal={false}>
                          <DropdownMenuTrigger asChild>
                            <button className="hover:bg-accent inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium transition-colors" title={s.teacherId ? scope.personName(s.teacherId) : "No teacher assigned"}>
                              <span className="size-2 rounded-full" style={{ background: s.color }} />
                              {s.name}
                              {!s.teacherId && <span className="text-amber-600">·&nbsp;no teacher</span>}
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="start">
                            <DropdownMenuLabel className="font-normal">
                              <p className="text-sm font-medium">{s.name} · {s.code}</p>
                              <p className="text-muted-foreground text-xs">{s.teacherId ? scope.personName(s.teacherId) : "No teacher"} · {s.weeklyPeriods} periods/week</p>
                            </DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={() => setSubjectDialog({ open: true, classId: c.id, value: s })}><Pencil /> Edit teacher & periods</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => run(() => services.subjectAdmin.archive(s.id), `${s.name} archived in ${scope.classLabel(c.id)}`)}><Archive /> Archive</DropdownMenuItem>
                            <DropdownMenuItem variant="destructive" onClick={() => setRemoving({ open: true, subject: s, label: scope.classLabel(s.classId) })}><Trash2 /> Remove…</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : (
                        <Badge key={s.id} variant="outline" title={s.teacherId ? scope.personName(s.teacherId) : "Unassigned"}>
                          <span className="size-2 rounded-full" style={{ background: s.color }} />
                          {s.name}
                        </Badge>
                      ),
                    )}
                    {isAdmin &&
                      subjects.filter((s) => s.archived).map((s) => (
                        <button
                          key={s.id}
                          onClick={() => run(() => services.subjectAdmin.restore(s.id), `${s.name} restored`)}
                          className={cn("text-muted-foreground hover:text-foreground inline-flex items-center gap-1 rounded-md border border-dashed px-2 py-0.5 text-xs line-through decoration-1")}
                          title="Archived — click to restore"
                        >
                          <ArchiveRestore className="size-3 no-underline" /> {s.name}
                        </button>
                      ))}
                    {!subjects.filter((s) => !s.archived).length && <p className="text-muted-foreground text-xs">No subjects yet</p>}
                  </div>
                </div>
              </CardContent>
            </Card>
          );
      }} />
        </TabsContent>
      </Tabs>

      <AddToSectionsDialog open={bulk.open} onOpenChange={(o) => setBulk((b) => ({ ...b, open: o }))} scope={scope} catalog={catalog ?? []} preset={{ catalogId: bulk.catalogId, classIds: bulk.classIds }} />
      {removing.subject && (
        <RemoveSubjectDialog
          key={removing.subject.id}
          open={removing.open}
          subject={removing.subject}
          sectionLabel={removing.label ?? ""}
          onClose={() => setRemoving((r) => ({ ...r, open: false }))}
        />
      )}

      <FormDialog
        open={classDialog.open}
        onOpenChange={(o) => setClassDialog((d) => ({ ...d, open: o }))}
        title={classDialog.value ? "Edit class" : "New class"}
        initial={classDialog.value ?? { capacity: 30 }}
        fields={[
          { name: "name", label: "Class name", placeholder: "Grade 6", required: true },
          { name: "section", label: "Section", placeholder: "A", required: true },
          { name: "grade", label: "Grade level", type: "number", required: true, min: 0, max: 20 },
          { name: "capacity", label: "Capacity", type: "number", required: true },
          { name: "room", label: "Room" },
          { name: "homeroomTeacherId", label: "Homeroom teacher", type: "select", options: teacherOptions },
        ]}
        onSubmit={async (v) => {
          const payload = v as Omit<SchoolClass, "id" | "createdAt" | "updatedAt" | "institutionId">;
          const res = await run(() => (classDialog.value ? services.classes.update(classDialog.value.id, payload) : services.classes.create(payload)), "Class saved");
          return res !== undefined;
        }}
      />
      <FormDialog
        open={subjectDialog.open}
        onOpenChange={(o) => setSubjectDialog((d) => ({ ...d, open: o }))}
        title={editing ? `${editing.name} · ${scope.classLabel(editing.classId)}` : "Edit subject"}
        description={
          editing && subjectPeriods
            ? `${subjectPeriods} period(s) in the timetable. Teachers already teaching another class at those times can't be selected. Rename subjects from the Subject list tab.`
            : "To rename a subject for every section, use the Subject list tab."
        }
        initial={subjectDialog.value ?? { weeklyPeriods: 5 }}
        fields={[
          { name: "teacherId", label: "Teacher", type: "select", options: subjectTeacherOptions, full: true },
          { name: "weeklyPeriods", label: "Periods / week", type: "number", required: true },
        ]}
        onSubmit={async (v) => {
          const existing = subjectDialog.value;
          if (!existing) return false;
          const res = await run(async () => {
            const { teacherId, ...rest } = v;
            // Teacher change goes through the scheduling rule (rejects double-booking).
            if (teacherId !== existing.teacherId) await services.scheduling.assignTeacher(existing.id, teacherId);
            return services.subjects.update(existing.id, rest);
          }, "Subject saved");
          return res !== undefined;
        }}
      />
    </>
  );
}
