"use client";

import { Check, Minus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shared/page-header";
import { MODULE_UI } from "@/config/module-ui";
import { ModuleCatalog, PLANS, USE_CASES } from "@/core/modules/catalog";
import { useLiveQuery } from "@/hooks/use-live-query";
import { cn } from "@/lib/utils";

export default function ModulesPage() {
  const { data } = useLiveQuery((s) => s.platform.metrics());
  const adoption = new Map(data?.adoption.map((a) => [a.id, a.count]));
  return (
    <>
      <PageHeader title="Modules & plans" description="The product catalog you package for each institution." />
      <div className="space-y-6">
        {ModuleCatalog.byCategory().map((g) => (
          <section key={g.category}>
            <h2 className="mb-1 font-semibold">{g.label}</h2>
            <p className="text-muted-foreground mb-3 text-sm">{g.description}</p>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {g.modules.map((m) => {
                const ui = MODULE_UI[m.id];
                return (
                  <Card key={m.id} className="gap-3 p-4">
                    <div className="flex items-center gap-3">
                      <span className={cn("grid size-9 place-items-center rounded-lg", ui.color)}>
                        <ui.icon className="size-4.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">{m.name}</p>
                        <p className="text-muted-foreground text-xs">{m.core ? "Always included" : `Used by ${adoption.get(m.id) ?? 0} institution(s)`}</p>
                      </div>
                      <Badge variant={m.core ? "secondary" : "outline"} className="capitalize">{m.core ? "Core" : `${m.minPlan}+`}</Badge>
                    </div>
                    <p className="text-muted-foreground text-sm">{m.description}</p>
                    <div className="flex flex-wrap gap-1">
                      {m.features.map((f) => <Badge key={f} variant="secondary" className="font-normal">{f}</Badge>)}
                    </div>
                    <p className="text-muted-foreground text-xs">Roles: {m.roles.join(", ")}{m.requires ? ` · Requires ${m.requires.map((r) => ModuleCatalog.get(r)?.name).join(", ")}` : ""}</p>
                  </Card>
                );
              })}
            </div>
          </section>
        ))}

        <Card>
          <CardHeader>
            <CardTitle>Plan matrix</CardTitle>
            <CardDescription>Which modules each plan unlocks</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Module</TableHead>
                  {PLANS.map((p) => <TableHead key={p.id} className="text-center">{p.name}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {ModuleCatalog.all().map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="font-medium">{m.name}</TableCell>
                    {PLANS.map((p) => (
                      <TableCell key={p.id} className="text-center">
                        {ModuleCatalog.planIncludes(p.id, m.id) ? <Check className="text-success mx-auto size-4" /> : <Minus className="text-muted-foreground mx-auto size-4" />}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Use-case templates</CardTitle>
            <CardDescription>Pre-selected module bundles used during onboarding</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-2">
            {USE_CASES.map((u) => (
              <div key={u.id} className="rounded-lg border p-3">
                <p className="font-medium">{u.name} <span className="text-muted-foreground text-xs font-normal">· recommended {ModuleCatalog.plan(u.recommendedPlan).name}</span></p>
                <p className="text-muted-foreground mb-2 text-sm">{u.description}</p>
                <div className="flex flex-wrap gap-1">
                  {u.modules.map((m) => <Badge key={m} variant="secondary">{ModuleCatalog.get(m)?.name}</Badge>)}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
