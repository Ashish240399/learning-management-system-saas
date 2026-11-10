"use client";

import Link from "next/link";
import { ArrowRight, Building2, GraduationCap, IndianRupee, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { PageSkeleton } from "@/components/shared/loading";
import { StatusBadge } from "@/components/shared/status-badge";
import { DonutChart, Legend, SimpleBarChart } from "@/components/shared/charts";
import { InstitutionMark } from "@/components/layout/brand-mark";
import { useLiveQuery } from "@/hooks/use-live-query";
import { formatCurrency } from "@/lib/utils";
import { ModuleCatalog } from "@/core/modules/catalog";
import { NewInstitutionDialog } from "@/components/platform/new-institution-dialog";
import { NewInstitutionAccountDialog } from "@/components/platform/new-institution-account-dialog";

export default function PlatformOverview() {
  const { data } = useLiveQuery((s) => s.platform.metrics());
  if (!data) return <PageSkeleton />;
  const { totals, rows, adoption, byPlan } = data;

  return (
    <>
      <PageHeader
        title="Platform overview"
        description="Every institution running on your SaaS, at a glance."
        actions={(
          <div className="flex flex-wrap justify-end gap-2">
            <NewInstitutionAccountDialog />
            <NewInstitutionDialog trigger={<Button variant="outline">New demo school</Button>} />
          </div>
        )}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Institutions" value={totals.institutions} hint={`${totals.active} active · ${totals.trial} on trial`} icon={Building2} />
        <StatCard label="Students" value={totals.students} icon={GraduationCap} tone="text-emerald-600 bg-emerald-500/10" />
        <StatCard label="Teachers" value={totals.teachers} icon={Users} tone="text-sky-600 bg-sky-500/10" />
        <StatCard label="Monthly revenue" value={formatCurrency(totals.mrr)} hint="Active institutions only" icon={IndianRupee} tone="text-amber-600 bg-amber-500/10" />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Module adoption</CardTitle>
            <CardDescription>Number of institutions that have each module enabled</CardDescription>
          </CardHeader>
          <CardContent>
            <SimpleBarChart data={adoption} x="module" y="count" layout="vertical" height={Math.max(240, adoption.length * 26)} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Plans</CardTitle>
            <CardDescription>Distribution of subscriptions</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <DonutChart data={byPlan} name="plan" value="count" />
            <Legend items={byPlan.map((p) => ({ label: p.plan, value: p.count }))} />
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Institutions</CardTitle>
          <CardDescription>Most recently onboarded first</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2">
          {rows.slice(0, 6).map(({ institution: i, students, mrr }) => (
            <Link key={i.id} href={`/platform/institutions/${i.id}`} className="hover:bg-muted/60 flex items-center gap-3 rounded-lg border p-3 transition-colors">
              <InstitutionMark name={i.name} color={i.logoColor} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{i.name}</p>
                <p className="text-muted-foreground truncate text-xs">
                  {ModuleCatalog.template(i.type).name} · {ModuleCatalog.plan(i.plan).name} · {i.enabledModules.length} modules · {students} students
                </p>
              </div>
              <div className="hidden text-right sm:block">
                <p className="text-sm font-medium">{formatCurrency(mrr)}</p>
                <p className="text-muted-foreground text-xs">per month</p>
              </div>
              <StatusBadge status={i.status} />
            </Link>
          ))}
          <Button asChild variant="ghost" className="justify-self-start">
            <Link href="/platform/institutions">
              View all institutions <ArrowRight />
            </Link>
          </Button>
        </CardContent>
      </Card>
    </>
  );
}
