"use client";

import { Check, Lock, Mail } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { FormDialog } from "@/components/shared/form-dialog";
import { StatusBadge } from "@/components/shared/status-badge";
import { useServices, useSession } from "@/providers/app-provider";
import { useAction } from "@/hooks/use-action";
import { MODULE_UI } from "@/config/module-ui";
import { BRAND } from "@/config/brand";
import { ModuleCatalog } from "@/core/modules/catalog";
import { formatDate, cn } from "@/lib/utils";

export default function SettingsPage() {
  const services = useServices();
  const { institution } = useSession();
  const { run, pending } = useAction();
  const inst = institution!;
  const plan = ModuleCatalog.plan(inst.plan);

  const requestPermanentAccount = async () => {
    const result = await run(async () => {
      if (services.repos.driver === "api") {
        const response = await fetch(`/api/demo-organizations/${encodeURIComponent(inst.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "request-permanent" }),
        });
        const body = await response.json().catch(() => ({})) as { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not send the request");
        return body;
      }
      return services.demos.requestPermanent(inst.id);
    }, "Permanent account request sent");
    if (result) services.events.emit({ collection: "institutions", type: "changed", id: inst.id });
  };

  return (
    <>
      <PageHeader
        title="Settings & modules"
        description="Your institution profile and subscription."
        actions={
          <FormDialog
            title="Edit institution profile"
            trigger={<Button variant="outline">Edit profile</Button>}
            initial={inst}
            fields={[
              { name: "name", label: "Institution name", required: true, full: true },
              { name: "contactEmail", label: "Contact email", type: "email", required: true },
              { name: "phone", label: "Phone" },
              { name: "city", label: "City" },
              { name: "curriculum", label: "Curriculum / board" },
              { name: "academicYear", label: "Academic year" },
            ]}
            onSubmit={async (v) => (await run(() => services.institutions.update(inst.id, v), "Profile updated")) !== undefined}
          />
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader><CardTitle>Subscription</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between"><span className="text-muted-foreground">Plan</span><span className="font-medium">{plan.name}</span></div>
            <div className="flex items-center justify-between"><span className="text-muted-foreground">Status</span><StatusBadge status={inst.status} /></div>
            {inst.trialEndsAt && <div className="flex items-center justify-between"><span className="text-muted-foreground">Trial ends</span><span>{formatDate(inst.trialEndsAt)}</span></div>}
            {inst.demoExpiresAt && (
              <div className="space-y-2 border-t pt-3">
                <p className="text-muted-foreground">This demo account and its school data are scheduled for deletion after {new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(inst.demoExpiresAt))}.</p>
                <Button variant="outline" className="w-full" disabled={pending} onClick={requestPermanentAccount}>Request a permanent account</Button>
              </div>
            )}
            {inst.demoConversionRequestedAt && (
              <div className="rounded-md border border-primary/30 bg-primary/5 p-3 text-sm">
                Your permanent account request was sent on {new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(inst.demoConversionRequestedAt))}. The platform team will review it, and your school data is being retained.
              </div>
            )}
            <div className="flex items-center justify-between"><span className="text-muted-foreground">Seat limit</span><span>{inst.seatLimit} students</span></div>
            <div className="flex items-center justify-between"><span className="text-muted-foreground">Price</span><span>₹{plan.pricePerStudent} / student / month</span></div>
            <Button asChild variant="outline" className="mt-2 w-full">
              <a href={`mailto:${BRAND.supportEmail}?subject=${encodeURIComponent(`Module request – ${inst.name}`)}`}><Mail /> Request more modules</a>
            </Button>
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Modules</CardTitle>
            <CardDescription>Modules are managed by {BRAND.name}. {inst.enabledModules.length} of {ModuleCatalog.all().length} active.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2">
            {ModuleCatalog.all().map((m) => {
              const ui = MODULE_UI[m.id];
              const on = inst.enabledModules.includes(m.id);
              return (
                <div key={m.id} className={cn("flex items-center gap-3 rounded-lg border p-3", !on && "opacity-60")}>
                  <span className={cn("grid size-8 place-items-center rounded-md", ui.color)}><ui.icon className="size-4" /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{m.name}</p>
                    <p className="text-muted-foreground truncate text-xs">{m.tagline}</p>
                  </div>
                  {on ? <Badge variant="success"><Check /> Active</Badge> : <Badge variant="outline"><Lock /> {ModuleCatalog.planIncludes(inst.plan, m.id) ? "Available" : `${m.minPlan}`}</Badge>}
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
