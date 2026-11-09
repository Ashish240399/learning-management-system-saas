"use client";

import * as React from "react";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { PageSkeleton } from "@/components/shared/loading";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterSelect, Toolbar } from "@/components/shared/toolbar";
import { useScope } from "@/hooks/use-scope";
import { useLiveQuery } from "@/hooks/use-live-query";
import { useAction } from "@/hooks/use-action";
import { useServices, useSession } from "@/providers/app-provider";
import { PERIODS, WEEKDAYS } from "@/core/services/academics.service";
import { SchedulingService } from "@/core/services/scheduling.service";
import { AlertTriangle } from "lucide-react";
import type { Weekday } from "@/core/domain/types";
import { cn } from "@/lib/utils";

const EMPTY = "__empty";

export default function TimetablePage() {
  const services = useServices();
  const { user } = useSession();
  const { data: scope } = useScope();
  const { run } = useAction();
  const [classId, setClassId] = React.useState("");
  const today = new Date().getDay();
  const [day, setDay] = React.useState<Weekday>((today >= 1 && today <= 6 ? today : 1) as Weekday);
  const isAdmin = user.role === "admin";
  const teacherView = user.role === "teacher";
  const [mode, setMode] = React.useState<"class" | "mine">(teacherView ? "mine" : "class");

  const classes = scope ? (isAdmin ? scope.classes : scope.myClasses) : [];
  const activeClass = classId || classes[0]?.id || "";

  // Load the whole institution's timetable: needed to detect teacher clashes across classes.
  const { data: slots } = useLiveQuery((s) => s.timetable.list());

  if (!scope || !slots) return <PageSkeleton />;
  if (!classes.length && mode === "class") return <EmptyState title="No timetable available" />;

  const subjectById = new Map(scope.subjects.map((s) => [s.id, s]));
  const visible = mode === "mine" ? slots.filter((s) => subjectById.get(s.subjectId)?.teacherId === user.id) : slots.filter((s) => s.classId === activeClass);
  const clashing = SchedulingService.existingClashes(slots, subjectById);
  const clashCount = visible.filter((s) => clashing.has(s.id)).length;
  const cell = (d: Weekday, p: number) => visible.find((s) => s.day === d && s.period === p);
  const classSubjects = scope.subjects.filter((s) => s.classId === activeClass && !s.archived);

  const Cell = ({ d, p }: { d: Weekday; p: number }) => {
    const slot = cell(d, p);
    const subject = slot ? subjectById.get(slot.subjectId) : undefined;
    const doubleBooked = !!slot && clashing.has(slot.id);
    const clashNote = doubleBooked ? <span className="text-destructive mt-0.5 flex items-center gap-1 text-[11px] font-medium"><AlertTriangle className="size-3" /> Teacher double-booked</span> : null;
    if (isAdmin && mode === "class") {
      return (
        <Select value={slot?.subjectId ?? EMPTY} onValueChange={(v) => run(() => services.scheduling.setSlot(activeClass, d, p, v === EMPTY ? null : v, scope.classes.find((c) => c.id === activeClass)?.room))}>
          <SelectTrigger className={cn("h-auto min-h-14 w-full items-start border-dashed px-2 py-1.5 text-left text-xs [&>svg]:hidden", doubleBooked && "ring-destructive/60 ring-2")} style={subject ? { borderLeft: `3px solid ${subject.color}`, borderStyle: "solid" } : undefined}>
            <SelectValue>{subject ? <><SlotBody name={subject.name} sub={scope.personName(subject.teacherId)} />{clashNote}</> : <span className="text-muted-foreground">+ Add</span>}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={EMPTY}>— Free period —</SelectItem>
            {classSubjects.map((s) => {
              const clash = s.id === slot?.subjectId ? undefined : SchedulingService.clashesForSlot(slots, subjectById, activeClass, d, p, s.id)[0];
              return (
                <SelectItem key={s.id} value={s.id} disabled={!!clash}>
                  <span className="flex flex-col">
                    <span>{s.name} <span className="text-muted-foreground">· {scope.personName(s.teacherId)}</span></span>
                    {clash && <span className="text-destructive text-xs">Teacher busy with {scope.classLabel(clash.classId)}</span>}
                  </span>
                </SelectItem>
              );
            })}
          </SelectContent>
        </Select>
      );
    }
    if (!subject) return <div className="text-muted-foreground grid min-h-14 place-items-center rounded-md border border-dashed text-[11px]">Free</div>;
    return (
      <div className={cn("bg-card min-h-14 rounded-md border px-2 py-1.5 text-xs", doubleBooked && "ring-destructive/60 ring-2")} style={{ borderLeft: `3px solid ${subject.color}` }}>
        <SlotBody name={subject.name} sub={mode === "mine" ? scope.classLabel(slot!.classId) : scope.personName(subject.teacherId)} room={slot?.room} />
        {clashNote}
      </div>
    );
  };

  return (
    <>
      <PageHeader title="Timetable" description={isAdmin ? "Tap any period to assign a subject." : "Your weekly schedule."} />
      <Toolbar>
        {teacherView && (
          <Tabs value={mode} onValueChange={(v) => setMode(v as "class" | "mine")}>
            <TabsList>
              <TabsTrigger value="mine">My schedule</TabsTrigger>
              <TabsTrigger value="class">By class</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
        {mode === "class" && classes.length > 1 && (
          <FilterSelect value={activeClass} onChange={setClassId} options={classes.map((c) => ({ value: c.id, label: scope.classLabel(c.id) }))} />
        )}
      </Toolbar>

      {clashCount > 0 && (
        <div className="border-destructive/30 bg-destructive/5 text-destructive mb-4 flex items-start gap-2 rounded-lg border p-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>
            {clashCount} period(s) here have a teacher booked in two classes at the same time.
            {isAdmin ? " Change the subject in those periods, or reassign the subject's teacher from Classes." : " Please let your administrator know."}
          </span>
        </div>
      )}

      {/* Mobile: one day at a time */}
      <div className="md:hidden">
        <div className="mb-3 grid grid-cols-6 gap-1">
          {WEEKDAYS.map((d) => (
            <button key={d.id} onClick={() => setDay(d.id)} className={cn("rounded-md py-2 text-xs font-medium", day === d.id ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
              {d.short}
            </button>
          ))}
        </div>
        <div className="grid gap-2">
          {PERIODS.map((p) => (
            <div key={p.period} className="flex items-stretch gap-3">
              <div className="text-muted-foreground w-12 shrink-0 pt-2 text-xs">
                <p className="font-semibold">P{p.period}</p>
                <p>{p.time}</p>
              </div>
              <div className="flex-1">
                <Cell d={day} p={p.period} />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Desktop: full week grid */}
      <Card className="hidden overflow-x-auto p-3 md:block">
        <div className="grid min-w-[760px] grid-cols-[72px_repeat(6,1fr)] gap-2">
          <div />
          {WEEKDAYS.map((d) => (
            <div key={d.id} className={cn("text-center text-xs font-semibold", today === d.id && "text-primary")}>{d.label}</div>
          ))}
          {PERIODS.map((p) => (
            <React.Fragment key={p.period}>
              <div className="text-muted-foreground pt-2 text-xs">
                <p className="font-semibold">Period {p.period}</p>
                <p>{p.time}</p>
              </div>
              {WEEKDAYS.map((d) => (
                <Cell key={d.id} d={d.id} p={p.period} />
              ))}
            </React.Fragment>
          ))}
        </div>
      </Card>
    </>
  );
}

function SlotBody({ name, sub, room }: { name: string; sub?: string; room?: string }) {
  return (
    <span className="block min-w-0">
      <span className="block truncate font-medium">{name}</span>
      {sub && <span className="text-muted-foreground block truncate">{sub}</span>}
      {room && <span className="text-muted-foreground block truncate">{room}</span>}
    </span>
  );
}
