"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ExternalLink, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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

export function InstitutionDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params);
  const services = useServices();
  const router = useRouter();
  const { run } = useAction();
  const { data, loading } = useLiveQuery(async (s) => {
    const inst = await s.institutions.find(id);
    if (!inst) return null;
    const metrics = (await s.platform.metrics()).rows.find((r) => r.institution.id === id);
    const admins = (await s.repos.get("users").findAll({ where: { institutionId: id, role: "admin" } })).map((u) => ({ name: u.name, email: u.email }));
    return { inst, metrics, admins };
  }, [id]);

  if (loading && !data) return <PageSkeleton />;
  if (!data) return <EmptyState title="Institution not found" action={<Button asChild variant="outline"><Link href="/platform/institutions">Back</Link></Button>} />;
  const { inst, metrics, admins } = data;
  const minPlan = ModuleCatalog.minimumPlanFor(inst.enabledModules);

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
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Administrators</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2 text-sm">
              {admins.map((a) => (
                <div key={a.email}>
                  <p className="font-medium">{a.name}</p>
                  <p className="text-muted-foreground">{a.email}</p>
                </div>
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
    </>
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
