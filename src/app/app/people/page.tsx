"use client";

import * as React from "react";
import { Plus, UserCheck, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { DataList } from "@/components/shared/data-list";
import { FilterSelect, SearchInput, Toolbar } from "@/components/shared/toolbar";
import { PersonCell } from "@/components/shared/user-avatar";
import { StatusBadge } from "@/components/shared/status-badge";
import { PageSkeleton } from "@/components/shared/loading";
import { FormDialog, type FieldConfig } from "@/components/shared/form-dialog";
import { RowActions } from "@/components/workspace/row-actions";
import { useScope } from "@/hooks/use-scope";
import { useAction } from "@/hooks/use-action";
import { useServices, useSession } from "@/providers/app-provider";
import type { PublicUser } from "@/core/services/auth.service";
import type { Role } from "@/core/domain/types";

type TabKey = "student" | "staff" | "parent";

export default function PeoplePage() {
  const services = useServices();
  const { user } = useSession();
  const isAdmin = user.role === "admin";
  const { data: scope } = useScope();
  const { run } = useAction();
  const [tab, setTab] = React.useState<TabKey>("student");
  const [q, setQ] = React.useState("");
  const [classFilter, setClassFilter] = React.useState("all");
  const [editing, setEditing] = React.useState<PublicUser | null>(null);
  const [creating, setCreating] = React.useState(false);

  if (!scope) return <PageSkeleton />;

  const parents = [...scope.people.values()].filter((p) => p.role === "parent");
  const list = tab === "student" ? scope.students : tab === "staff" ? scope.staff : parents;
  const rows = list.filter(
    (p) => (classFilter === "all" || tab !== "student" || p.classId === classFilter) && `${p.name} ${p.email} ${p.admissionNo ?? ""}`.toLowerCase().includes(q.toLowerCase()),
  );
  const classOptions = scope.classes.map((c) => ({ value: c.id, label: scope.classLabel(c.id) }));
  const studentOptions = scope.students.map((s) => ({ value: s.id, label: `${s.name} (${scope.classLabel(s.classId)})` }));

  const fieldsFor = (kind: TabKey): FieldConfig[] => {
    const base: FieldConfig[] = [
      { name: "name", label: "Full name", required: true },
      { name: "email", label: "Email", type: "email", required: true },
      { name: "phone", label: "Phone" },
    ];
    if (kind === "student")
      return [
        ...base,
        { name: "classId", label: "Class", type: "select", options: classOptions, required: true },
        { name: "rollNo", label: "Roll no." },
        { name: "admissionNo", label: "Admission no." },
        { name: "dateOfBirth", label: "Date of birth", type: "date" },
        { name: "gender", label: "Gender", type: "select", options: [{ value: "male", label: "Male" }, { value: "female", label: "Female" }, { value: "other", label: "Other" }] },
      ];
    if (kind === "staff")
      return [
        ...base,
        { name: "role", label: "Role", type: "select", required: true, options: [{ value: "teacher", label: "Teacher" }, { value: "admin", label: "Administrator" }] },
        { name: "designation", label: "Designation" },
      ];
    return [...base, { name: "childId", label: "Child", type: "select", options: studentOptions, required: true, full: true }];
  };

  const roleFor = (kind: TabKey, v: Record<string, unknown>): Role => (kind === "student" ? "student" : kind === "parent" ? "parent" : ((v.role as Role) ?? "teacher"));
  const toPayload = (kind: TabKey, v: Record<string, unknown>) => {
    const { childId, ...rest } = v;
    return { ...rest, role: roleFor(kind, v), ...(kind === "parent" ? { childIds: childId ? [childId as string] : [] } : {}) } as Parameters<typeof services.people.addPerson>[0];
  };

  const editKind: TabKey = editing?.role === "student" ? "student" : editing?.role === "parent" ? "parent" : "staff";

  return (
    <>
      <PageHeader
        title="People"
        description="Students, staff and families of your institution."
        actions={
          isAdmin && (
            <Button onClick={() => setCreating(true)}>
              <Plus /> Add {tab === "staff" ? "staff" : tab}
            </Button>
          )
        }
      />
      <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)} className="mb-4">
        <TabsList>
          <TabsTrigger value="student">Students ({scope.students.length})</TabsTrigger>
          <TabsTrigger value="staff">Staff ({scope.staff.length})</TabsTrigger>
          <TabsTrigger value="parent">Parents ({parents.length})</TabsTrigger>
        </TabsList>
      </Tabs>
      <Toolbar>
        <SearchInput value={q} onChange={setQ} placeholder="Search by name, email or admission no." />
        {tab === "student" && <FilterSelect value={classFilter} onChange={setClassFilter} options={[{ value: "all", label: "All classes" }, ...classOptions]} />}
      </Toolbar>

      <DataList<PublicUser>
        rows={rows}
        getKey={(p) => p.id}
        columns={[
          { key: "name", header: "Name", primary: true, cell: (p) => <PersonCell name={p.name} sub={p.email} /> },
          ...(tab === "student"
            ? [
                { key: "class", header: "Class", cell: (p: PublicUser) => scope.classLabel(p.classId) },
                { key: "roll", header: "Roll", cell: (p: PublicUser) => p.rollNo ?? "—" },
                { key: "adm", header: "Admission no.", cell: (p: PublicUser) => p.admissionNo ?? "—", hideOnMobile: true },
              ]
            : tab === "staff"
              ? [
                  { key: "designation", header: "Designation", cell: (p: PublicUser) => p.designation ?? "—" },
                  { key: "role", header: "Role", cell: (p: PublicUser) => <StatusBadge status={p.role === "admin" ? "administrator" : "teacher"} /> },
                ]
              : [{ key: "children", header: "Children", cell: (p: PublicUser) => p.childIds?.map((c) => scope.personName(c)).join(", ") || "—" }]),
          { key: "phone", header: "Phone", cell: (p) => p.phone ?? "—", hideOnMobile: true },
          { key: "status", header: "Status", cell: (p) => <StatusBadge status={p.status} /> },
        ]}
        actions={
          isAdmin
            ? (p) => (
                <RowActions
                  onEdit={() => setEditing(p)}
                  onDelete={p.id === user.id ? undefined : () => run(() => services.people.removePerson(p.id), "Removed")}
                  deleteLabel={p.name}
                  extra={[
                    p.status === "active"
                      ? { label: "Deactivate", icon: UserX, onClick: () => run(() => services.people.updatePerson(p.id, { status: "inactive" }), "Account deactivated") }
                      : { label: "Activate", icon: UserCheck, onClick: () => run(() => services.people.updatePerson(p.id, { status: "active" }), "Account activated") },
                  ]}
                />
              )
            : undefined
        }
      />

      <FormDialog
        open={creating}
        onOpenChange={setCreating}
        title={`Add ${tab === "staff" ? "staff member" : tab}`}
        description="New accounts get the temporary password demo123."
        fields={fieldsFor(tab)}
        initial={tab === "staff" ? { role: "teacher" } : tab === "student" && classFilter !== "all" ? { classId: classFilter } : {}}
        onSubmit={async (v) => (await run(() => services.people.addPerson(toPayload(tab, v)), "Person added")) !== undefined}
      />
      {editing && (
        <FormDialog
          open={!!editing}
          onOpenChange={(o) => !o && setEditing(null)}
          title={`Edit ${editing.name}`}
          fields={fieldsFor(editKind)}
          initial={{ ...editing, childId: editing.childIds?.[0] }}
          onSubmit={async (v) => (await run(() => services.people.updatePerson(editing.id, toPayload(editKind, v)), "Saved")) !== undefined}
        />
      )}
    </>
  );
}
