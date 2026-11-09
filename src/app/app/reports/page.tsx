"use client";

import { CalendarCheck, GraduationCap, IndianRupee, UserPlus } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { PageHeader } from "@/components/shared/page-header";
import { PageSkeleton } from "@/components/shared/loading";
import { StatCard } from "@/components/shared/stat-card";
import { DonutChart, Legend, SimpleAreaChart, SimpleBarChart } from "@/components/shared/charts";
import { humanize } from "@/components/shared/status-badge";
import { useApp } from "@/providers/app-provider";
import { useLiveQuery } from "@/hooks/use-live-query";
import { formatCurrency, formatDate } from "@/lib/utils";

export default function ReportsPage() {
  const { canAccess } = useApp();
  const { data } = useLiveQuery(async (s) => ({
    headcount: await s.reports.headcount(),
    trend: canAccess("attendance") ? (await s.reports.attendanceTrend(20)).map((t) => ({ ...t, label: formatDate(t.date, { day: "numeric", month: "short" }) })) : [],
    performance: canAccess("assignments") || canAccess("exams") ? await s.reports.performanceBySubject() : [],
    fees: canAccess("fees") ? await s.reports.fees() : null,
    funnel: canAccess("admissions") ? await s.reports.admissionsFunnel() : [],
  }));
  if (!data) return <PageSkeleton />;
  const avgAttendance = data.trend.length ? Math.round(data.trend.reduce((s, t) => s + t.rate, 0) / data.trend.length) : null;
  const avgPerf = data.performance.length ? Math.round(data.performance.reduce((s, p) => s + p.average, 0) / data.performance.length) : null;

  return (
    <>
      <PageHeader title="Reports & Analytics" description="Cross-module insights for leadership. Only data from enabled modules is shown." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Active students" value={data.headcount.students} icon={GraduationCap} />
        {avgAttendance !== null && <StatCard label="Avg. attendance (20 days)" value={`${avgAttendance}%`} icon={CalendarCheck} tone="text-emerald-600 bg-emerald-500/10" />}
        {data.fees && <StatCard label="Fee collection" value={`${data.fees.collectionRate}%`} icon={IndianRupee} tone="text-amber-600 bg-amber-500/10" hint={`${formatCurrency(data.fees.outstanding)} outstanding`} />}
        {data.funnel.length > 0 && <StatCard label="Enrolled from enquiries" value={data.funnel.at(-1)!.count} hint={`of ${data.funnel[0].count} enquiries`} icon={UserPlus} tone="text-purple-600 bg-purple-500/10" />}
      </div>
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        {data.trend.length > 0 && (
          <Card className="lg:col-span-2">
            <CardHeader><CardTitle>Attendance trend</CardTitle><CardDescription>Daily attendance rate across all classes</CardDescription></CardHeader>
            <CardContent><SimpleAreaChart data={data.trend} x="label" y="rate" suffix="%" domain={[60, 100]} height={260} /></CardContent>
          </Card>
        )}
        {data.performance.length > 0 && (
          <Card>
            <CardHeader><CardTitle>Performance by subject</CardTitle><CardDescription>Average score across graded work and exams{avgPerf !== null && ` · overall ${avgPerf}%`}</CardDescription></CardHeader>
            <CardContent><SimpleBarChart data={data.performance} x="subject" y="average" suffix="%" layout="vertical" height={Math.max(220, data.performance.length * 34)} color="var(--chart-2)" /></CardContent>
          </Card>
        )}
        {data.fees && (
          <Card>
            <CardHeader><CardTitle>Fees by category</CardTitle><CardDescription>{formatCurrency(data.fees.collected)} collected of {formatCurrency(data.fees.billed)}</CardDescription></CardHeader>
            <CardContent className="grid items-center gap-4 sm:grid-cols-2">
              <DonutChart data={data.fees.byCategory} name="category" value="billed" />
              <div className="space-y-4">
                <Legend items={data.fees.byCategory.map((c) => ({ label: c.category, value: formatCurrency(c.billed) }))} />
                {data.fees.byCategory.map((c) => (
                  <div key={c.category} className="space-y-1">
                    <div className="flex justify-between text-xs"><span className="capitalize">{c.category}</span><span>{Math.round((c.collected / c.billed) * 100)}% collected</span></div>
                    <Progress value={(c.collected / c.billed) * 100} />
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}
        {data.funnel.length > 0 && (
          <Card>
            <CardHeader><CardTitle>Admissions funnel</CardTitle><CardDescription>Applicants that reached each stage</CardDescription></CardHeader>
            <CardContent className="space-y-3">
              {data.funnel.map((f) => (
                <div key={f.stage} className="space-y-1">
                  <div className="flex justify-between text-sm"><span>{humanize(f.stage)}</span><span className="font-medium">{f.count}</span></div>
                  <Progress value={data.funnel[0].count ? (f.count / data.funnel[0].count) * 100 : 0} indicatorClassName="bg-purple-500" />
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}
