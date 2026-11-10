"use client";

import * as React from "react";
import Link from "next/link";
import { Building2, Check, Copy, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ModulePicker } from "@/components/platform/module-picker";
import { useAction } from "@/hooks/use-action";
import { getContainer } from "@/core/container";
import type { ProvisionInstitutionInput } from "@/core/services/institution.service";
import { ModuleCatalog, PLANS, USE_CASES } from "@/core/modules/catalog";
import type { ModuleId, PlanId, UseCaseId } from "@/core/domain/types";
import { useServices } from "@/providers/app-provider";
import { formatDate } from "@/lib/utils";

function modulesForPlan(plan: PlanId, selected: ModuleId[]) {
  return ModuleCatalog.resolve(selected.filter((id) => ModuleCatalog.planIncludes(plan, id)))
    .filter((id) => ModuleCatalog.planIncludes(plan, id));
}

function initialForm(): ProvisionInstitutionInput {
  const template = ModuleCatalog.template("k12");
  return {
    name: "",
    type: template.id,
    plan: template.recommendedPlan,
    modules: modulesForPlan(template.recommendedPlan, template.modules),
    contactEmail: "",
    country: "India",
    adminName: "",
    adminEmail: "",
    adminPassword: "",
    trial: false,
  };
}

export function NewInstitutionAccountDialog() {
  const services = useServices();
  const { run, pending } = useAction();
  const [open, setOpen] = React.useState(false);
  const [form, setForm] = React.useState<ProvisionInstitutionInput>(initialForm);
  const [created, setCreated] = React.useState<Awaited<ReturnType<typeof services.institutions.provision>> | null>(null);
  const [copied, setCopied] = React.useState(false);

  const close = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setForm(initialForm());
      setCreated(null);
      setCopied(false);
    }
  };

  const chooseUseCase = (value: string) => {
    const type = value as UseCaseId;
    const template = ModuleCatalog.template(type);
    setForm((current) => ({
      ...current,
      type,
      plan: template.recommendedPlan,
      modules: modulesForPlan(template.recommendedPlan, template.modules),
    }));
  };

  const choosePlan = (value: string) => {
    const plan = value as PlanId;
    setForm((current) => ({ ...current, plan, modules: modulesForPlan(plan, current.modules) }));
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const targetServices = services.isEphemeralDemo ? getContainer() : services;
    const result = await run(
      () => targetServices.institutions.provision({
        ...form,
        name: form.name.trim(),
        contactEmail: form.contactEmail.trim().toLowerCase(),
        adminName: form.adminName.trim(),
        adminEmail: form.adminEmail.trim().toLowerCase(),
        phone: form.phone?.trim() || undefined,
        city: form.city?.trim() || undefined,
        curriculum: form.curriculum?.trim() || undefined,
      }),
      "Institution created",
    );
    if (result) setCreated(result);
  };

  const copyCredentials = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(
        `${created.institution.name} administrator login\nEmail: ${created.admin.email}\nPassword: ${created.admin.password}`,
      );
      setCopied(true);
      toast.success("Administrator login copied");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy administrator login");
    }
  };

  const update = <K extends keyof ProvisionInstitutionInput>(key: K, value: ProvisionInstitutionInput[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  return (
    <Sheet open={open} onOpenChange={close}>
      <SheetTrigger asChild>
        <Button><Plus /> New institution</Button>
      </SheetTrigger>
      <SheetContent className="w-full max-w-3xl gap-0 p-0 sm:max-w-3xl">
        {!created ? (
          <>
            <SheetHeader className="border-b p-6 pr-12 text-left">
              <SheetTitle>Create an institution</SheetTitle>
              <SheetDescription>
                Set up a regular institution and its administrator. This account stays in the configured storage and is not deleted after a demo period.
              </SheetDescription>
            </SheetHeader>
            <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
              <div className="grid min-h-0 flex-1 content-start gap-5 overflow-y-auto p-6">
                <section className="grid gap-4 sm:grid-cols-2">
                  <div className="grid gap-1.5 sm:col-span-2">
                    <Label htmlFor="institution-name">Institution name</Label>
                    <Input id="institution-name" value={form.name} onChange={(event) => update("name", event.target.value)} minLength={2} maxLength={100} required />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="institution-type">Use case</Label>
                    <Select value={form.type} onValueChange={chooseUseCase}>
                      <SelectTrigger id="institution-type"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {USE_CASES.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="institution-plan">Plan</Label>
                    <Select value={form.plan} onValueChange={choosePlan}>
                      <SelectTrigger id="institution-plan"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {PLANS.map((plan) => <SelectItem key={plan.id} value={plan.id}>{plan.name} · ₹{plan.pricePerStudent}/student</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="institution-contact-email">Contact email</Label>
                    <Input id="institution-contact-email" type="email" value={form.contactEmail} onChange={(event) => update("contactEmail", event.target.value)} required />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="institution-phone">Phone</Label>
                    <Input id="institution-phone" type="tel" value={form.phone ?? ""} onChange={(event) => update("phone", event.target.value)} />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="institution-city">City</Label>
                    <Input id="institution-city" value={form.city ?? ""} onChange={(event) => update("city", event.target.value)} />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="institution-country">Country</Label>
                    <Input id="institution-country" value={form.country ?? ""} onChange={(event) => update("country", event.target.value)} />
                  </div>
                  <div className="grid gap-1.5 sm:col-span-2">
                    <Label htmlFor="institution-curriculum">Curriculum / board</Label>
                    <Input id="institution-curriculum" value={form.curriculum ?? ""} onChange={(event) => update("curriculum", event.target.value)} placeholder="e.g. CBSE, IB, State Board" />
                  </div>
                </section>

                <section className="grid gap-4 border-t pt-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <h3 className="text-sm font-semibold">First administrator</h3>
                    <p className="text-muted-foreground text-xs">They must use the temporary password to set a permanent one within 3 days before using the workspace.</p>
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="institution-admin-name">Admin name</Label>
                    <Input id="institution-admin-name" value={form.adminName} onChange={(event) => update("adminName", event.target.value)} minLength={2} required />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="institution-admin-email">Admin email</Label>
                    <Input id="institution-admin-email" type="email" value={form.adminEmail} onChange={(event) => update("adminEmail", event.target.value)} required />
                  </div>
                  <div className="grid gap-1.5 sm:col-span-2">
                    <Label htmlFor="institution-admin-password">Temporary password</Label>
                    <Input id="institution-admin-password" type="password" value={form.adminPassword} onChange={(event) => update("adminPassword", event.target.value)} minLength={12} maxLength={128} autoComplete="new-password" required />
                  </div>
                </section>

                <section className="grid gap-3 border-t pt-4">
                  <div>
                    <h3 className="text-sm font-semibold">Modules ({form.modules.length})</h3>
                    <p className="text-muted-foreground text-xs">The {ModuleCatalog.template(form.type).name} template is preselected. Core modules and dependencies are handled automatically.</p>
                  </div>
                  <ModulePicker
                    plan={form.plan}
                    value={form.modules}
                    onToggle={(id, enabled) => update("modules", ModuleCatalog.toggle(form.modules, id, enabled))}
                  />
                </section>
              </div>

              <div className="bg-background flex shrink-0 flex-col-reverse gap-2 border-t px-6 py-4 sm:flex-row sm:justify-end">
                <Button type="button" variant="outline" onClick={() => close(false)}>Cancel</Button>
                <Button type="submit" disabled={pending || form.name.trim().length < 2 || !form.adminName.trim() || !form.adminEmail.trim() || form.adminPassword.length < 12 || form.adminPassword.length > 128}>
                  {pending ? <Loader2 className="animate-spin" /> : <Building2 />}
                  Create institution
                </Button>
              </div>
            </form>
          </>
        ) : (
          <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto p-6">
            <SheetHeader className="p-0 pr-8 text-left">
              <SheetTitle>{created.institution.name} is ready</SheetTitle>
                <SheetDescription>
                {services.isEphemeralDemo
                  ? "This regular institution is saved separately from Quick demo. Share this temporary administrator login; they must choose a permanent password within 3 days. You can view it from the institution page until then."
                  : `The institution is ${created.institution.status}. Share this temporary administrator login; they must choose a permanent password within 3 days. You can view it from the institution page until then.`}
              </SheetDescription>
            </SheetHeader>
            <div className="grid gap-3 rounded-lg border bg-muted/40 p-4 text-sm">
              <div><span className="text-muted-foreground">Institution</span><p className="font-medium">{created.institution.name}</p></div>
              <div><span className="text-muted-foreground">Plan</span><p className="font-medium">{ModuleCatalog.plan(created.institution.plan).name} · {created.institution.enabledModules.length} modules</p></div>
              <div><span className="text-muted-foreground">Admin email</span><p className="break-all font-mono text-xs">{created.admin.email}</p></div>
              <div><span className="text-muted-foreground">Temporary password</span><p className="font-mono text-xs">{created.admin.password}</p></div>
              {created.admin.temporaryPasswordExpiresAt && <div><span className="text-muted-foreground">Expires</span><p className="text-xs">{formatDate(created.admin.temporaryPasswordExpiresAt, { dateStyle: "medium", timeStyle: "short" })}</p></div>}
              {created.institution.trialEndsAt && <p className="text-muted-foreground text-xs">Trial ends {new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(created.institution.trialEndsAt))}.</p>}
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={copyCredentials}>{copied ? <Check /> : <Copy />}{copied ? "Copied" : "Copy login"}</Button>
              {!services.isEphemeralDemo && (
                <Button asChild variant="outline">
                  <Link href={`/platform/institutions/${created.institution.id}`} onClick={() => close(false)}>View institution</Link>
                </Button>
              )}
              <Button onClick={() => close(false)}>Done</Button>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
