"use client";

import * as React from "react";
import { IndianRupee, Plus, Receipt, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { PageHeader } from "@/components/shared/page-header";
import { PageSkeleton } from "@/components/shared/loading";
import { EmptyState } from "@/components/shared/empty-state";
import { StatCard } from "@/components/shared/stat-card";
import { StatusBadge, humanize } from "@/components/shared/status-badge";
import { DataList } from "@/components/shared/data-list";
import { FormDialog } from "@/components/shared/form-dialog";
import { FilterSelect, SearchInput, Toolbar } from "@/components/shared/toolbar";
import { PersonCell } from "@/components/shared/user-avatar";
import { RowActions } from "@/components/workspace/row-actions";
import { useScope } from "@/hooks/use-scope";
import { useLiveQuery } from "@/hooks/use-live-query";
import { useAction } from "@/hooks/use-action";
import { useServices, useSession } from "@/providers/app-provider";
import { FeeService } from "@/core/services/operations.service";
import type { FeeInvoice } from "@/core/domain/types";
import { addDays, formatCurrency, formatDate } from "@/lib/utils";

const CATEGORIES = ["tuition", "transport", "activity", "exam", "other"];

export default function FeesPage() {
  const services = useServices();
  const { user } = useSession();
  const { data: scope } = useScope();
  const { data: invoices } = useLiveQuery((s) => s.fees.list({ orderBy: { field: "dueDate", direction: "desc" } }));
  const { run } = useAction();
  const [q, setQ] = React.useState("");
  const [status, setStatus] = React.useState("all");
  const [raise, setRaise] = React.useState(false);
  const [paying, setPaying] = React.useState<FeeInvoice | null>(null);
  const isAdmin = user.role === "admin";

  if (!scope || !invoices) return <PageSkeleton />;
  const myIds = new Set(scope.myStudents.map((s) => s.id));
  const scoped = isAdmin ? invoices : invoices.filter((i) => myIds.has(i.studentId));
  const withStatus = scoped.map((i) => ({ ...i, status: FeeService.statusFor(i) }));
  const rows = withStatus.filter((i) => (status === "all" || i.status === status) && `${scope.personName(i.studentId)} ${i.title}`.toLowerCase().includes(q.toLowerCase()));
  const stats = FeeService.stats(scoped);

  return (
    <>
      <PageHeader
        title="Fees & Billing"
        description={isAdmin ? "Raise invoices, record payments and track dues." : "Your invoices and payment history."}
        actions={isAdmin && <Button onClick={() => setRaise(true)}><Plus /> Raise invoice</Button>}
      />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Billed" value={formatCurrency(stats.billed)} icon={Receipt} />
        <StatCard label="Collected" value={formatCurrency(stats.collected)} icon={Wallet} tone="text-success bg-success/10" />
        <StatCard label="Outstanding" value={formatCurrency(stats.outstanding)} icon={IndianRupee} tone="text-amber-600 bg-amber-500/10" />
        <StatCard label="Overdue invoices" value={stats.overdueCount} tone="text-destructive bg-destructive/10" />
      </div>
      {isAdmin && (
        <Card className="mb-6 gap-3">
          <CardHeader><CardTitle>Collection progress</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            <Progress value={stats.collectionRate} className="h-3" />
            <p className="text-muted-foreground text-sm">{stats.collectionRate}% of billed fees collected</p>
          </CardContent>
        </Card>
      )}
      <Toolbar>
        {isAdmin && <SearchInput value={q} onChange={setQ} placeholder="Search student or invoice…" />}
        <FilterSelect value={status} onChange={setStatus} options={[{ value: "all", label: "All invoices" }, ...["unpaid", "partial", "overdue", "paid"].map((s) => ({ value: s, label: humanize(s) }))]} />
      </Toolbar>
      <DataList
        rows={rows}
        getKey={(i) => i.id}
        empty={<EmptyState icon={Receipt} title="No invoices" />}
        columns={[
          { key: "student", header: "Student", primary: true, cell: (i) => <PersonCell name={scope.personName(i.studentId)} sub={i.title} /> },
          { key: "cat", header: "Category", cell: (i) => humanize(i.category) },
          { key: "due", header: "Due", cell: (i) => formatDate(i.dueDate) },
          { key: "amount", header: "Amount", cell: (i) => formatCurrency(i.amount), align: "right" },
          { key: "balance", header: "Balance", cell: (i) => <span className={i.amount - i.paidAmount > 0 ? "font-medium" : "text-muted-foreground"}>{formatCurrency(i.amount - i.paidAmount)}</span>, align: "right" },
          { key: "status", header: "Status", cell: (i) => <StatusBadge status={i.status} /> },
        ]}
        actions={(i) =>
          i.status === "paid" ? null : isAdmin ? (
            <RowActions onDelete={() => run(() => services.fees.remove(i.id), "Invoice deleted")} deleteLabel="this invoice" extra={[{ label: "Record payment", icon: Wallet, onClick: () => setPaying(i) }]} />
          ) : (
            <Button size="sm" onClick={() => setPaying(i)}>Pay now</Button>
          )
        }
      />

      <FormDialog
        open={raise}
        onOpenChange={setRaise}
        title="Raise invoice"
        description="Bill a single student or a whole class at once."
        initial={{ category: "tuition", dueDate: addDays(15), target: "class" }}
        fields={[
          { name: "title", label: "Invoice title", required: true, full: true, placeholder: "Term 3 Tuition Fee" },
          { name: "classId", label: "Bill whole class", type: "select", placeholder: "— choose class or student —", options: scope.classes.map((c) => ({ value: c.id, label: scope.classLabel(c.id) })) },
          { name: "studentId", label: "…or a single student", type: "select", placeholder: "—", options: scope.students.map((s) => ({ value: s.id, label: `${s.name} · ${scope.classLabel(s.classId)}` })) },
          { name: "category", label: "Category", type: "select", required: true, options: CATEGORIES.map((c) => ({ value: c, label: humanize(c) })) },
          { name: "amount", label: "Amount (₹)", type: "number", required: true },
          { name: "dueDate", label: "Due date", type: "date", required: true },
        ]}
        onSubmit={async (v) => {
          const res = await run(async () => {
            const ids = v.studentId ? [v.studentId] : v.classId ? scope.students.filter((s) => s.classId === v.classId).map((s) => s.id) : [];
            if (!ids.length) throw new Error("Choose a class or a student");
            return services.fees.raiseBulk(ids, { title: v.title, category: v.category, amount: v.amount, dueDate: v.dueDate });
          }, "Invoice(s) raised");
          return res !== undefined;
        }}
      />
      {paying && (
        <FormDialog
          open
          onOpenChange={(o) => !o && setPaying(null)}
          title={isAdmin ? "Record payment" : "Pay invoice"}
          description={`${paying.title} · balance ${formatCurrency(paying.amount - paying.paidAmount)}${isAdmin ? "" : " (demo — no real payment is taken)"}`}
          initial={{ amount: paying.amount - paying.paidAmount }}
          submitLabel={isAdmin ? "Record" : "Pay"}
          fields={[{ name: "amount", label: "Amount (₹)", type: "number", required: true, full: true }]}
          onSubmit={async (v) => (await run(() => services.fees.recordPayment(paying.id, v.amount), "Payment recorded")) !== undefined}
        />
      )}
    </>
  );
}
