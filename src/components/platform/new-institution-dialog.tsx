"use client";

import { isApiDriver } from "@/core/data-driver";
import * as React from "react";
import Link from "next/link";
import { ArrowUpRight, Check, Copy, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAction } from "@/hooks/use-action";
import { useServices } from "@/providers/app-provider";
import type { DemoOrganizationResult } from "@/core/services/demo-organization.service";

function expiryLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export function NewInstitutionDialog({ trigger }: { trigger?: React.ReactNode }) {
  const services = useServices();
  const serverBacked = isApiDriver();
  const { run, pending } = useAction();
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [result, setResult] = React.useState<DemoOrganizationResult | null>(null);
  const [copied, setCopied] = React.useState(false);

  if (process.env.NODE_ENV === "production") return null;

  const createDemo = async () => {
    const created = await run(async () => {
      if (serverBacked) {
        const response = await fetch("/api/demo-organizations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        });
        const payload = await response.json() as DemoOrganizationResult | { error?: string };
        if (!response.ok) throw new Error("error" in payload ? payload.error || "Could not create the demo school" : "Could not create the demo school");
        if (!services.isEphemeralDemo) {
          services.events.emit({ collection: "institutions", type: "changed" });
          services.events.emit({ collection: "users", type: "changed" });
        }
        return payload as DemoOrganizationResult;
      }
      return services.demos.provision(name);
    }, "Demo school created");
    if (created) setResult(created);
  };

  const copyCredentials = async () => {
    if (!result) return;
    const text = [
      `${result.institution.name} demo logins`,
      `Demo data is deleted after ${expiryLabel(result.institution.demoExpiresAt!)}`,
      ...result.accounts.map((account) => `${account.label}: ${account.email} | Password: ${account.password}`),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success("Login details copied");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy login details");
    }
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setName("");
          setResult(null);
          setCopied(false);
        }
      }}
    >
      <SheetTrigger asChild>
        {trigger ?? <Button><Plus /> New demo school</Button>}
      </SheetTrigger>
      <SheetContent className="w-full max-w-xl gap-4 overflow-y-auto p-6 sm:max-w-xl">
        {!result ? (
          <>
            <SheetHeader className="p-0 text-left">
              <SheetTitle>Create a school demo</SheetTitle>
              <SheetDescription>Enter a school name. We’ll create ready-to-use admin, teacher, student and parent accounts.</SheetDescription>
            </SheetHeader>
            <div className="grid gap-2">
              <Label htmlFor="demo-school-name">School name</Label>
              <Input
                id="demo-school-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. Sunrise Public School"
                maxLength={80}
                autoFocus
              />
            </div>
            <p className="text-muted-foreground rounded-lg bg-muted/60 p-3 text-sm">
              This demo organization and all of its accounts and school data will be permanently deleted after 7 days.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button disabled={name.trim().length < 2 || pending} onClick={createDemo}>
                {pending ? <Loader2 className="animate-spin" /> : <Plus />}
                Create demo school
              </Button>
            </div>
          </>
        ) : (
          <>
            <SheetHeader className="p-0 text-left">
              <SheetTitle>{result.institution.name} is ready</SheetTitle>
              <SheetDescription>
                Use these demo logins to explore each role. The organization and its data will be deleted after {expiryLabel(result.institution.demoExpiresAt!)}.
              </SheetDescription>
            </SheetHeader>
            <div className="overflow-hidden rounded-lg border">
              <div className="grid grid-cols-[minmax(5rem,0.65fr)_minmax(0,1.35fr)] bg-muted/50 px-3 py-2 text-xs font-medium text-muted-foreground">
                <span>Role</span>
                <span>Login email</span>
              </div>
              {result.accounts.map((account) => (
                <div key={account.role} className="grid grid-cols-[minmax(5rem,0.65fr)_minmax(0,1.35fr)] items-center gap-2 border-t px-3 py-2.5 text-sm">
                  <span className="font-medium">{account.label}</span>
                  <span className="min-w-0 break-all font-mono text-xs">{account.email}</span>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between gap-3 rounded-lg bg-muted/60 px-3 py-2.5 text-sm">
              <span><span className="text-muted-foreground">Shared temporary password:</span> <code className="font-semibold">{result.accounts[0]?.password}</code></span>
              <Button variant="outline" size="sm" onClick={copyCredentials}>
                {copied ? <Check /> : <Copy />}{copied ? "Copied" : "Copy logins"}
              </Button>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              {!(serverBacked && services.isEphemeralDemo) && (
                <Button asChild variant="outline">
                  <Link href={`/platform/institutions/${result.institution.id}`} onClick={() => setOpen(false)}>
                    View school <ArrowUpRight />
                  </Link>
                </Button>
              )}
              <Button onClick={() => setOpen(false)}>Done</Button>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
