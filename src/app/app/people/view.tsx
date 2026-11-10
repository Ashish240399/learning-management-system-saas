"use client";

import * as React from "react";
import { Copy, KeyRound, Plus, UserCheck, UserX } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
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
import { formatDate } from "@/lib/utils";

type TabKey = "student" | "staff" | "parent";
type IssuedCredential = { name: string; email: string; password: string; expiresAt: string };
const TEMPORARY_PASSWORD_TTL = 3 * 24 * 60 * 60 * 1000;
const TEMPORARY_PASSWORD_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

function generateTemporaryPassword() {
  const bytes = new Uint8Array(20);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => TEMPORARY_PASSWORD_ALPHABET[byte & 31]).join("");
}

export default function PeoplePage() {
  const services = useServices();
  const router = useRouter();
  const { user } = useSession();
  const isAdmin = user.role === "admin";
  const { data: scope, reload: reloadScope } = useScope();
  const { run } = useAction();
  const [tab, setTab] = React.useState<TabKey>("student");
  const [q, setQ] = React.useState("");
  const [classFilter, setClassFilter] = React.useState("all");
  const [editing, setEditing] = React.useState<PublicUser | null>(null);
  const [creating, setCreating] = React.useState(false);
  const [issuedCredential, setIssuedCredential] = React.useState<IssuedCredential | null>(null);
  const [copiedCredential, setCopiedCredential] = React.useState(false);
  const [copyError, setCopyError] = React.useState<string | null>(null);
  const issuedExpiry = issuedCredential?.expiresAt;

  React.useEffect(() => {
    if (!isAdmin) return;
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") reloadScope();
    };
    const interval = window.setInterval(refreshWhenVisible, 30_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [isAdmin, reloadScope]);

  React.useEffect(() => {
    if (!issuedExpiry) return;
    const expiresAt = Date.parse(issuedExpiry);
    const timeout = window.setTimeout(() => setIssuedCredential(null), Math.max(0, expiresAt - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [issuedExpiry]);

  if (!scope) return <PageSkeleton />;

  const parents = [...scope.people.values()].filter((p) => p.role === "parent");
  const list = tab === "student" ? scope.students : tab === "staff" ? scope.staff : parents;
  const rows = list.filter(
    (p) => (classFilter === "all" || tab !== "student" || p.classId === classFilter) && `${p.name} ${p.email} ${p.admissionNo ?? ""}`.toLowerCase().includes(q.toLowerCase()),
  );
  const classOptions = scope.classes.map((c) => ({ value: c.id, label: scope.classLabel(c.id) }));
  const studentOptions = scope.students.map((s) => ({ value: s.id, label: `${s.name} (${scope.classLabel(s.classId)})` }));

  const issueTemporaryPassword = async (person: PublicUser) => {
    const password = generateTemporaryPassword();
    const expiresAt = new Date(Date.now() + TEMPORARY_PASSWORD_TTL).toISOString();
    const result = await run(async () => {
      if (services.repos.driver === "api") {
        const response = await fetch("/api/auth/admin/temporary-password", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: person.id, password }),
        });
        const body = await response.json().catch(() => ({})) as { error?: string; temporaryPasswordExpiresAt?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not issue a temporary password");
        return body;
      }
      return services.people.updatePerson(person.id, {
        password,
        passwordHash: undefined,
        mustChangePassword: true,
        temporaryPasswordExpiresAt: expiresAt,
        temporaryPassword: password,
        temporaryPasswordCiphertext: undefined,
        passwordResetRequestedAt: undefined,
      });
    }, "Temporary password issued");
    if (!result) return;
    reloadScope();
    setCopiedCredential(false);
    setCopyError(null);
    setIssuedCredential({ name: person.name, email: person.email, password, expiresAt: result.temporaryPasswordExpiresAt ?? expiresAt });
  };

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
    return [
      ...base,
      {
        name: "childIds",
        label: "Children",
        type: "multiselect",
        options: studentOptions,
        required: true,
        full: true,
        maxSelections: 10,
        placeholder: "Search students",
        hint: "Select up to 10 students linked to this parent.",
      },
    ];
  };

  const roleFor = (kind: TabKey, v: Record<string, unknown>): Role => (kind === "student" ? "student" : kind === "parent" ? "parent" : ((v.role as Role) ?? "teacher"));
  const toPayload = (kind: TabKey, v: Record<string, unknown>) => {
    return {
      ...v,
      role: roleFor(kind, v),
      ...(kind === "parent" ? { childIds: Array.isArray(v.childIds) ? v.childIds.filter((id): id is string => typeof id === "string") : [] } : {}),
    } as Parameters<typeof services.people.addPerson>[0];
  };

  const createPerson = async (values: Record<string, unknown>) => {
    const password = generateTemporaryPassword();
    const expiresAt = new Date(Date.now() + TEMPORARY_PASSWORD_TTL).toISOString();
    const created = await run(() => services.people.addPerson({
      ...toPayload(tab, values),
      password,
      mustChangePassword: true,
      temporaryPasswordExpiresAt: expiresAt,
      temporaryPassword: password,
    }), "Account created");
    if (!created) return false;
    reloadScope();
    setCopiedCredential(false);
    setCopyError(null);
    setIssuedCredential({ name: created.name, email: created.email, password, expiresAt: created.temporaryPasswordExpiresAt ?? expiresAt });
    return true;
  };

  const editKind: TabKey = editing?.role === "student" ? "student" : editing?.role === "parent" ? "parent" : "staff";

  return (
    <>
      <PageHeader
        title="People"
        description="Students, staff and families of your institution. Select a student to view their linked parent contacts."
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
        apiPage={q.trim() || (tab === "student" && classFilter !== "all") ? undefined : {
          collection: "users",
          query: { where: { role: tab === "staff" ? ["admin", "teacher"] : tab }, orderBy: { field: "name", direction: "asc" } },
        }}
        getKey={(p) => p.id}
        onRowClick={tab === "student" && (user.role === "admin" || user.role === "teacher") ? (p) => router.push(`/app/people/${encodeURIComponent(p.id)}`) : undefined}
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
          ...(isAdmin ? [{ key: "passwordSetup", header: "Password setup", cell: (p: PublicUser) => <PasswordSetup person={p} loadPassword={() => run(() => services.auth.getTemporaryPassword(p.id))} /> }] : []),
          { key: "status", header: "Status", cell: (p) => <StatusBadge status={p.status} /> },
        ]}
        actions={
          isAdmin
            ? (p) => (
                <RowActions
                  onEdit={isAdmin ? () => setEditing(p) : undefined}
                  onDelete={isAdmin && p.id !== user.id ? () => run(() => services.people.removePerson(p.id), "Removed") : undefined}
                  deleteLabel={p.name}
                  extra={[
                    p.status === "active"
                      ? { label: "Deactivate", icon: UserX, onClick: () => run(() => services.people.updatePerson(p.id, { status: "inactive" }), "Account deactivated") }
                      : { label: "Activate", icon: UserCheck, onClick: () => run(() => services.people.updatePerson(p.id, { status: "active" }), "Account activated") },
                    ...(p.id !== user.id && p.status === "active" ? [{ label: "Issue temporary password", icon: KeyRound, onClick: () => void issueTemporaryPassword(p) }] : []),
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
        description="A temporary password will be generated for you to share with the new user by phone. They must change it within 3 days; you can view it in this list until they do."
        fields={fieldsFor(tab)}
        initial={tab === "staff" ? { role: "teacher" } : tab === "student" && classFilter !== "all" ? { classId: classFilter } : {}}
        onSubmit={createPerson}
      />
      {editing && (
        <FormDialog
          open={!!editing}
          onOpenChange={(o) => !o && setEditing(null)}
          title={`Edit ${editing.name}`}
          fields={fieldsFor(editKind)}
          initial={{ ...editing, childIds: editing.childIds ?? [] }}
          onSubmit={async (v) => (await run(() => services.people.updatePerson(editing.id, toPayload(editKind, v)), "Saved")) !== undefined}
        />
      )}

      <Dialog open={!!issuedCredential} onOpenChange={(open) => {
        if (!open) {
          setIssuedCredential(null);
          setCopiedCredential(false);
          setCopyError(null);
        }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Temporary password ready</DialogTitle>
            <DialogDescription>Share this with {issuedCredential?.name} by phone. It expires {issuedCredential ? formatDate(issuedCredential.expiresAt, { dateStyle: "medium", timeStyle: "short" }) : "in 3 days"} and remains available in this list until it is changed or expires.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <p className="text-muted-foreground text-sm">{issuedCredential?.email}</p>
            <Input readOnly value={issuedCredential?.password ?? ""} aria-label="Temporary password" className="font-mono tracking-wider" />
            <p className="text-muted-foreground text-xs">Closing this window clears it here. You can show it again from this person’s Password setup entry until it is changed or expires.</p>
            {copyError && <p className="text-destructive text-sm" role="alert">{copyError}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={async () => {
              if (!issuedCredential) return;
              try {
                await navigator.clipboard.writeText(issuedCredential.password);
                setCopiedCredential(true);
                setCopyError(null);
              } catch {
                setCopyError("Copy is unavailable here. You can read the password from this window.");
              }
            }}>
              <Copy /> {copiedCredential ? "Copied" : "Copy password"}
            </Button>
            <Button type="button" onClick={() => setIssuedCredential(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function PasswordSetup({ person, loadPassword }: {
  person: PublicUser;
  loadPassword: () => Promise<{ password: string | null; temporaryPasswordExpiresAt: string | null } | undefined>;
}) {
  const [password, setPassword] = React.useState<string | null>(null);
  const [unavailable, setUnavailable] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [copyError, setCopyError] = React.useState(false);
  React.useEffect(() => {
    setPassword(null);
    setUnavailable(false);
    setCopied(false);
    setCopyError(false);
    const expiry = person.temporaryPasswordExpiresAt ? Date.parse(person.temporaryPasswordExpiresAt) : Number.NaN;
    if (!Number.isFinite(expiry)) return;
    const timeout = window.setTimeout(() => {
      setPassword(null);
      setCopied(false);
      setCopyError(false);
    }, Math.max(0, expiry - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [person.mustChangePassword, person.temporaryPasswordExpiresAt, person.passwordResetRequestedAt]);
  if (person.passwordResetRequestedAt) {
    return <div className="text-xs"><p className="font-medium text-amber-700">Reset requested</p><p className="text-muted-foreground">{formatDate(person.passwordResetRequestedAt, { dateStyle: "medium" })}</p></div>;
  }
  if (!person.mustChangePassword) return <span className="text-muted-foreground text-xs">Changed</span>;
  const expiry = person.temporaryPasswordExpiresAt ? Date.parse(person.temporaryPasswordExpiresAt) : Number.NaN;
  if (!Number.isFinite(expiry) || expiry <= Date.now()) return <span className="text-destructive text-xs font-medium">Temporary password expired</span>;
  return (
    <div className="grid justify-items-start gap-1 text-xs">
      <p className="font-medium">Change required</p>
      <p className="text-muted-foreground">Expires {formatDate(person.temporaryPasswordExpiresAt!, { dateStyle: "medium", timeStyle: "short" })}</p>
      {password ? (
        <div className="flex items-center gap-1.5" onClick={(event) => event.stopPropagation()}>
          <code className="rounded bg-muted px-1.5 py-1 font-mono">{password}</code>
          <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="Copy temporary password" title="Copy temporary password" onClick={async (event) => {
            event.stopPropagation();
            try {
              await navigator.clipboard.writeText(password);
              setCopied(true);
              setCopyError(false);
              window.setTimeout(() => setCopied(false), 1500);
            } catch {
              setCopyError(true);
            }
          }}>
            <Copy />
          </Button>
          {copied && <span className="text-muted-foreground">Copied</span>}
          {copyError && <span className="text-destructive">Copy failed</span>}
        </div>
      ) : (
        <Button type="button" variant="link" size="sm" className="h-auto px-0 py-0 text-xs" disabled={loading} onClick={async (event) => {
          event.stopPropagation();
          setLoading(true);
          const result = await loadPassword();
          setLoading(false);
          setPassword(result?.password ?? null);
          setUnavailable(!!result && !result.password);
        }}>{loading ? "Loading…" : unavailable ? "Password unavailable" : "Show temporary password"}</Button>
      )}
    </div>
  );
}
