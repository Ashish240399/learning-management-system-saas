"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ModulePicker } from "./module-picker";
import { ModuleCatalog, PLANS, USE_CASES } from "@/core/modules/catalog";
import type { ModuleId, PlanId, UseCaseId } from "@/core/domain/types";
import { useServices } from "@/providers/app-provider";
import { useAction } from "@/hooks/use-action";
import { cn } from "@/lib/utils";

const STEPS = ["Institution", "Package", "Administrator"];

const initialState = () => ({
  name: "", type: "k12" as UseCaseId, curriculum: "CBSE", city: "", contactEmail: "", phone: "",
  plan: "enterprise" as PlanId, modules: ModuleCatalog.resolve(ModuleCatalog.template("k12").modules),
  adminName: "", adminEmail: "", adminPassword: "demo123", trial: true,
});

export function NewInstitutionDialog({ trigger }: { trigger?: React.ReactNode }) {
  const services = useServices();
  const router = useRouter();
  const { run, pending } = useAction();
  const [open, setOpen] = React.useState(false);
  const [step, setStep] = React.useState(0);
  const [f, setF] = React.useState(initialState);
  const set = <K extends keyof ReturnType<typeof initialState>>(k: K, v: ReturnType<typeof initialState>[K]) => setF((s) => ({ ...s, [k]: v }));

  const applyUseCase = (type: UseCaseId) => {
    const uc = ModuleCatalog.template(type);
    setF((s) => ({ ...s, type, plan: uc.recommendedPlan, modules: ModuleCatalog.resolve(uc.modules).filter((m) => ModuleCatalog.planIncludes(uc.recommendedPlan, m)) }));
  };
  const applyPlan = (plan: PlanId) => setF((s) => ({ ...s, plan, modules: ModuleCatalog.resolve(s.modules.filter((m) => ModuleCatalog.planIncludes(plan, m))) }));

  const canNext = step === 0 ? f.name.trim().length > 1 && /\S+@\S+\.\S+/.test(f.contactEmail) : step === 1 ? true : f.adminName.trim() && /\S+@\S+\.\S+/.test(f.adminEmail) && f.adminPassword.length >= 6;

  const submit = async () => {
    const res = await run(() => services.institutions.provision(f), "Institution created");
    if (res) {
      setOpen(false);
      setStep(0);
      setF(initialState());
      router.push(`/platform/institutions/${res.institution.id}`);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setStep(0); }}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button>
            <Plus /> New institution
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Onboard a new institution</DialogTitle>
          <DialogDescription>Choose who they are, what they get, and who manages it.</DialogDescription>
        </DialogHeader>

        <ol className="flex items-center gap-2">
          {STEPS.map((s, i) => (
            <li key={s} className="flex flex-1 items-center gap-2">
              <span className={cn("grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold", i < step ? "bg-primary text-primary-foreground" : i === step ? "bg-primary/15 text-primary ring-primary ring-1" : "bg-muted text-muted-foreground")}>
                {i < step ? <Check className="size-3.5" /> : i + 1}
              </span>
              <span className={cn("hidden text-sm sm:block", i === step ? "font-medium" : "text-muted-foreground")}>{s}</span>
              {i < STEPS.length - 1 && <span className="bg-border h-px flex-1" />}
            </li>
          ))}
        </ol>

        {step === 0 && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5 sm:col-span-2">
              <Label>Institution name *</Label>
              <Input value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Sunrise Public School" autoFocus />
            </div>
            <div className="grid gap-1.5 sm:col-span-2">
              <Label>Type of institution</Label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {USE_CASES.map((u) => (
                  <button key={u.id} type="button" onClick={() => applyUseCase(u.id)} className={cn("rounded-lg border p-2.5 text-left text-sm transition-colors", f.type === u.id ? "border-primary bg-primary/5 font-medium" : "hover:bg-muted")}>
                    {u.name}
                  </button>
                ))}
              </div>
              <p className="text-muted-foreground text-xs">{ModuleCatalog.template(f.type).description}</p>
            </div>
            <div className="grid gap-1.5">
              <Label>Curriculum / board</Label>
              <Input value={f.curriculum} onChange={(e) => set("curriculum", e.target.value)} placeholder="CBSE, IB, ICSE…" />
            </div>
            <div className="grid gap-1.5">
              <Label>City</Label>
              <Input value={f.city} onChange={(e) => set("city", e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label>Contact email *</Label>
              <Input type="email" value={f.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} placeholder="office@school.edu" />
            </div>
            <div className="grid gap-1.5">
              <Label>Phone</Label>
              <Input value={f.phone} onChange={(e) => set("phone", e.target.value)} />
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-5">
            <div className="grid grid-cols-3 gap-2">
              {PLANS.map((p) => (
                <button key={p.id} type="button" onClick={() => applyPlan(p.id)} className={cn("rounded-lg border p-3 text-left transition-colors", f.plan === p.id ? "border-primary bg-primary/5" : "hover:bg-muted")}>
                  <p className="text-sm font-semibold">{p.name}</p>
                  <p className="text-muted-foreground text-xs">₹{p.pricePerStudent}/student</p>
                </button>
              ))}
            </div>
            <p className="text-muted-foreground text-sm">
              <span className="text-foreground font-medium">{f.modules.length}</span> modules selected. Requirements are added automatically.
            </p>
            <ModulePicker plan={f.plan} value={f.modules} onToggle={(id: ModuleId, on) => set("modules", ModuleCatalog.toggle(f.modules, id, on))} />
          </div>
        )}

        {step === 2 && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label>Admin full name *</Label>
              <Input value={f.adminName} onChange={(e) => set("adminName", e.target.value)} autoFocus />
            </div>
            <div className="grid gap-1.5">
              <Label>Admin email *</Label>
              <Input type="email" value={f.adminEmail} onChange={(e) => set("adminEmail", e.target.value)} placeholder="principal@school.edu" />
            </div>
            <div className="grid gap-1.5">
              <Label>Temporary password *</Label>
              <Input value={f.adminPassword} onChange={(e) => set("adminPassword", e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label>Billing</Label>
              <label className="flex h-9 items-center justify-between rounded-md border px-3">
                <span className="text-sm">Start with 14-day trial</span>
                <Switch checked={f.trial} onCheckedChange={(v) => set("trial", v)} />
              </label>
            </div>
            <div className="bg-muted/60 rounded-lg p-3 text-sm sm:col-span-2">
              <p className="font-medium">{f.name || "New institution"}</p>
              <p className="text-muted-foreground">
                {ModuleCatalog.template(f.type).name} · {ModuleCatalog.plan(f.plan).name} plan · {f.modules.length} modules
              </p>
            </div>
          </div>
        )}

        <div className="flex justify-between gap-2 pt-2">
          <Button variant="outline" onClick={() => (step ? setStep(step - 1) : setOpen(false))}>
            {step ? <><ArrowLeft /> Back</> : "Cancel"}
          </Button>
          {step < STEPS.length - 1 ? (
            <Button disabled={!canNext} onClick={() => setStep(step + 1)}>
              Continue <ArrowRight />
            </Button>
          ) : (
            <Button disabled={!canNext || pending} onClick={submit}>
              {pending && <Loader2 className="animate-spin" />} Create institution
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
