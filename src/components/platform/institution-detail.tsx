"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Copy, ExternalLink, KeyRound, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { PageSkeleton } from "@/components/shared/loading";
import { StatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { ConfirmAction } from "@/components/shared/confirm-button";
import { FormDialog } from "@/components/shared/form-dialog";
import { InstitutionMark } from "@/components/layout/brand-mark";
import { ModulePicker } from "./module-picker";
import { useLiveQuery } from "@/hooks/use-live-query";
import { useAction } from "@/hooks/use-action";
import { useServices } from "@/providers/app-provider";
import { ModuleCatalog, PLANS } from "@/core/modules/catalog";
import type { Institution, ModuleId, PlanId } from "@/core/domain/types";
import { formatCurrency, formatDate } from "@/lib/utils";
import type { PublicUser } from "@/core/services/auth.service";

type InstitutionAdmin = Pick<PublicUser, "id" | "name" | "email" | "status" | "mustChangePassword" | "temporaryPasswordExpiresAt" | "passwordResetRequestedAt">;
type IssuedAdminCredential = { name: string; email: string; password: string; expiresAt: string };
const TEMPORARY_PASSWORD_TTL = 3 * 24 * 60 * 60 * 1000;
const TEMPORARY_PASSWORD_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

function generateTemporaryPassword() {
  const bytes = new Uint8Array(20);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => TEMPORARY_PASSWORD_ALPHABET[byte & 31]).join("");
}

export function InstitutionDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params);
  const services = useServices();
  const router = useRouter();
  const { run } = useAction();
  const { data, loading, reload } = useLiveQuery(async (s) => {
    const inst = await s.institutions.find(id);
    if (!inst) return null;
    const metrics = (await s.platform.metrics()).rows.find((r) => r.institution.id === id);
    const admins = (await s.repos.get("users").findAll({ where: { institutionId: id, role: "admin" } })).map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      status: u.status,
      mustChangePassword: u.mustChangePassword,
      temporaryPasswordExpiresAt: u.temporaryPasswordExpiresAt,
      passwordResetRequestedAt: u.passwordResetRequestedAt,
    }));
    return { inst, metrics, admins };
  }, [id]);
  const [issuedCredential, setIssuedCredential] = React.useState<IssuedAdminCredential | null>(null);
  const [copiedCredential, setCopiedCredential] = React.useState(false);

  React.useEffect(() => {
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") reload();
    };
    const interval = window.setInterval(refreshWhenVisible, 30_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [reload]);

  const issuedExpiry = issuedCredential?.expiresAt;
  React.useEffect(() => {
    if (!issuedExpiry) return;
    const timeout = window.setTimeout(() => setIssuedCredential(null), Math.max(0, Date.parse(issuedExpiry) - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [issuedExpiry]);

  if (loading && !data) return <PageSkeleton />;
  if (!data) return <EmptyState title="Institution not found" action={<Button asChild variant="outline"><Link href="/platform/institutions">Back</Link></Button>} />;
  const { inst, metrics, admins } = data;
  const minPlan = ModuleCatalog.minimumPlanFor(inst.enabledModules);

  const approvePermanentAccount = async () => {
    const result = await run(async () => {
      if (services.repos.driver === "api") {
        const response = await fetch(`/api/demo-organizations/${encodeURIComponent(inst.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "approve-permanent" }),
        });
        const body = await response.json().catch(() => ({})) as { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not approve the request");
        return body;
      }
      return services.demos.approvePermanent(inst.id);
    }, "Institution is now permanent");
    if (result) services.events.emit({ collection: "institutions", type: "changed", id: inst.id });
  };

  const issueTemporaryPassword = async (admin: InstitutionAdmin) => {
    const password = generateTemporaryPassword();
    const expiresAt = new Date(Date.now() + TEMPORARY_PASSWORD_TTL).toISOString();
    const issued = await run(async () => {
      if (services.repos.driver === "api") {
        const response = await fetch("/api/auth/admin/temporary-password", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: admin.id, password }),
        });
        const result = await response.json().catch(() => ({})) as { error?: string; temporaryPasswordExpiresAt?: string };
        if (!response.ok) throw new Error(result.error ?? "Could not issue a temporary password");
        return result;
      }
      const current = await services.auth.current();
      const target = await services.repos.get("users").findById(admin.id);
      if (current?.user.role !== "super_admin" || current.user.mustChangePassword || current.impersonator || !target || target.role !== "admin" || target.status !== "active" || target.institutionId !== inst.id) {
        throw new Error("Only the platform administrator can issue this password");
      }
      await services.repos.get("users").update(target.id, {
        password,
        passwordHash: undefined,
        mustChangePassword: true,
        temporaryPasswordExpiresAt: expiresAt,
        temporaryPassword: password,
        temporaryPasswordCiphertext: undefined,
        passwordResetRequestedAt: undefined,
      });
      services.events.emit({ collection: "users", type: "changed", id: target.id });
      return { temporaryPasswordExpiresAt: expiresAt };
    }, "Temporary password issued");
    if (!issued) return;
    reload();
    setCopiedCredential(false);
    setIssuedCredential({ name: admin.name, email: admin.email, password, expiresAt: issued.temporaryPasswordExpiresAt ?? expiresAt });
  };

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-3 -ml-2">
        <Link href="/platform/institutions">
          <ArrowLeft /> Institutions
        </Link>
      </Button>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center">
        <InstitutionMark name={inst.name} color={inst.logoColor} className="size-12 rounded-xl text-base" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{inst.name}</h1>
            <StatusBadge status={inst.status} />
          </div>
          <p className="text-muted-foreground text-sm">
            {ModuleCatalog.template(inst.type).name} · {inst.curriculum} · {inst.city} · since {formatDate(inst.createdAt)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <EditInstitution inst={inst} />
          <Button
            onClick={() =>
              run(async () => {
                await services.auth.impersonate(inst.id);
                router.push("/app");
              })
            }
          >
            <ExternalLink /> Open workspace
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-1">
          <Card>
            <CardHeader>
              <CardTitle>Subscription</CardTitle>
              <CardDescription>Plan limits which modules can be enabled.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <div className="grid gap-1.5">
                <Label>Plan</Label>
                <Select value={inst.plan} onValueChange={(v) => run(() => services.institutions.changePlan(inst.id, v as PlanId), "Plan updated")}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PLANS.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name} — ₹{p.pricePerStudent}/student
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-muted-foreground text-xs">Minimum plan for current modules: {ModuleCatalog.plan(minPlan).name}</p>
              </div>
              <div className="grid gap-1.5">
                <Label>Status</Label>
                <Select value={inst.status} onValueChange={(v) => run(() => services.institutions.setStatus(inst.id, v as Institution["status"]), "Status updated")}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="trial">Trial</SelectItem>
                    <SelectItem value="suspended">Suspended (blocks sign-in)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div><dt className="text-muted-foreground text-xs">Students</dt><dd className="font-medium">{metrics?.students ?? 0} / {inst.seatLimit}</dd></div>
                <div><dt className="text-muted-foreground text-xs">Teachers</dt><dd className="font-medium">{metrics?.teachers ?? 0}</dd></div>
                <div><dt className="text-muted-foreground text-xs">MRR</dt><dd className="font-medium">{formatCurrency(metrics?.mrr ?? 0)}</dd></div>
                <div><dt className="text-muted-foreground text-xs">Academic year</dt><dd className="font-medium">{inst.academicYear}</dd></div>
                {inst.trialEndsAt && <div className="col-span-2"><dt className="text-muted-foreground text-xs">Trial ends</dt><dd className="font-medium">{formatDate(inst.trialEndsAt)}</dd></div>}
                {inst.demoExpiresAt && <div className="col-span-2"><dt className="text-muted-foreground text-xs">Demo data is deleted</dt><dd className="font-medium">{new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(inst.demoExpiresAt))}</dd></div>}
                {inst.demoConversionRequestedAt && <div className="col-span-2 rounded-md border border-primary/30 bg-primary/5 p-3"><dt className="text-muted-foreground text-xs">Permanent account requested</dt><dd className="font-medium">{new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(inst.demoConversionRequestedAt))}</dd></div>}
              </dl>
              {inst.demoConversionRequestedAt && (
                <Button className="w-full" onClick={approvePermanentAccount}>Approve permanent account</Button>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Administrators</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm">
              {admins.map((admin) => (
                <InstitutionAdminCredential
                  key={admin.id}
                  admin={admin}
                  loadPassword={() => run(() => services.auth.getTemporaryPassword(admin.id))}
                  onIssue={() => void issueTemporaryPassword(admin)}
                />
              ))}
              <p className="text-muted-foreground border-t pt-2 text-xs">Contact: {inst.contactEmail} {inst.phone && `· ${inst.phone}`}</p>
            </CardContent>
          </Card>
          <Card className="border-destructive/30">
            <CardHeader>
              <CardTitle className="text-destructive">Danger zone</CardTitle>
              <CardDescription>Permanently delete the institution and all of its data.</CardDescription>
            </CardHeader>
            <CardContent>
              <ConfirmAction
                title={`Delete ${inst.name}?`}
                description="All users, classes and module data for this institution will be removed."
                onConfirm={async () => {
                  const ok = await run(() => services.deleteInstitution(inst.id), "Institution deleted");
                  if (ok !== undefined) router.push("/platform/institutions");
                }}
              >
                <Button variant="outline" className="text-destructive">
                  <Trash2 /> Delete institution
                </Button>
              </ConfirmAction>
            </CardContent>
          </Card>
        </div>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Modules</CardTitle>
            <CardDescription>
              {inst.enabledModules.length} of {ModuleCatalog.all().length} enabled. Changes apply instantly to the institution&apos;s workspace.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ModulePicker
              plan={inst.plan}
              value={inst.enabledModules}
              onToggle={(m: ModuleId, on) => run(() => services.institutions.toggleModule(inst.id, m, on), `${ModuleCatalog.get(m)?.name} ${on ? "enabled" : "disabled"}`)}
            />
          </CardContent>
        </Card>
      </div>

      <Dialog open={!!issuedCredential} onOpenChange={(open) => {
        if (!open) {
          setIssuedCredential(null);
          setCopiedCredential(false);
        }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Temporary password ready</DialogTitle>
            <DialogDescription>Share this with {issuedCredential?.name} by phone. It expires {issuedCredential ? formatDate(issuedCredential.expiresAt, { dateStyle: "medium", timeStyle: "short" }) : "in 3 days"} and remains available on this institution page until changed or expired.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <p className="text-muted-foreground text-sm">{issuedCredential?.email}</p>
            <Input readOnly value={issuedCredential?.password ?? ""} aria-label="Temporary password" className="font-mono tracking-wider" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={async () => {
              if (!issuedCredential) return;
              try {
                await navigator.clipboard.writeText(issuedCredential.password);
                setCopiedCredential(true);
              } catch {
                // The password remains visible for manual sharing.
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

function InstitutionAdminCredential({ admin, loadPassword, onIssue }: {
  admin: InstitutionAdmin;
  loadPassword: () => Promise<{ password: string | null; temporaryPasswordExpiresAt: string | null } | undefined>;
  onIssue: () => void;
}) {
  const [password, setPassword] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [copyError, setCopyError] = React.useState(false);
  const expiry = admin.temporaryPasswordExpiresAt ? Date.parse(admin.temporaryPasswordExpiresAt) : Number.NaN;
  const pending = admin.mustChangePassword && Number.isFinite(expiry) && expiry > Date.now();

  React.useEffect(() => {
    setPassword(null);
    setCopied(false);
    setCopyError(false);
    if (!Number.isFinite(expiry)) return;
    const timeout = window.setTimeout(() => {
      setPassword(null);
      setCopied(false);
      setCopyError(false);
    }, Math.max(0, expiry - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [admin.mustChangePassword, admin.temporaryPasswordExpiresAt, admin.passwordResetRequestedAt]);

  return (
    <div className="grid gap-1 rounded-md border p-3">
      <p className="font-medium">{admin.name}</p>
      <p className="text-muted-foreground text-xs">{admin.email}</p>
      {admin.passwordResetRequestedAt ? (
        <p className="text-amber-700 text-xs font-medium">Reset requested {formatDate(admin.passwordResetRequestedAt, { dateStyle: "medium" })}</p>
      ) : pending ? (
        <>
          <p className="text-muted-foreground text-xs">Must change password · expires {formatDate(admin.temporaryPasswordExpiresAt!, { dateStyle: "medium", timeStyle: "short" })}</p>
          {password ? (
            <div className="flex items-center gap-1.5">
              <code className="w-fit rounded bg-muted px-1.5 py-1 font-mono text-xs">{password}</code>
              <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="Copy temporary password" title="Copy temporary password" onClick={async () => {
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
              {copied && <span className="text-muted-foreground text-xs">Copied</span>}
              {copyError && <span className="text-destructive text-xs">Copy failed</span>}
            </div>
          ) : (
            <Button type="button" variant="link" size="sm" className="h-auto w-fit px-0 py-0 text-xs" disabled={busy} onClick={async () => {
              setBusy(true);
              const result = await loadPassword();
              setBusy(false);
              setPassword(result?.password ?? null);
            }}>{busy ? "Loading…" : "Show temporary password"}</Button>
          )}
        </>
      ) : admin.mustChangePassword ? (
        <p className="text-destructive text-xs font-medium">Temporary password expired</p>
      ) : (
        <p className="text-muted-foreground text-xs">Password changed</p>
      )}
      {admin.status === "active" && <Button type="button" variant="outline" size="sm" className="mt-1 w-fit" onClick={onIssue}><KeyRound /> Issue temporary password</Button>}
      {admin.status !== "active" && <p className="text-muted-foreground text-xs">Account inactive</p>}
    </div>
  );
}

function EditInstitution({ inst }: { inst: Institution }) {
  const services = useServices();
  const { run } = useAction();
  return (
    <FormDialog
      title="Edit institution"
      trigger={
        <Button variant="outline">
          <Pencil /> Edit
        </Button>
      }
      initial={inst}
      fields={[
        { name: "name", label: "Name", required: true, full: true },
        { name: "contactEmail", label: "Contact email", type: "email", required: true },
        { name: "phone", label: "Phone" },
        { name: "city", label: "City" },
        { name: "curriculum", label: "Curriculum" },
        { name: "academicYear", label: "Academic year" },
        { name: "seatLimit", label: "Seat limit", type: "number" },
      ]}
      onSubmit={async (v) => (await run(() => services.institutions.update(inst.id, v), "Institution updated")) !== undefined}
    />
  );
}
