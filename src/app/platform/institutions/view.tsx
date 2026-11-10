"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { DataList } from "@/components/shared/data-list";
import { StatusBadge } from "@/components/shared/status-badge";
import { FilterSelect, SearchInput, Toolbar } from "@/components/shared/toolbar";
import { PageSkeleton } from "@/components/shared/loading";
import { InstitutionMark } from "@/components/layout/brand-mark";
import { NewInstitutionDialog } from "@/components/platform/new-institution-dialog";
import { NewInstitutionAccountDialog } from "@/components/platform/new-institution-account-dialog";
import { Button } from "@/components/ui/button";
import { useLiveQuery } from "@/hooks/use-live-query";
import { ModuleCatalog } from "@/core/modules/catalog";
import { formatCurrency, formatDate } from "@/lib/utils";
import type { InstitutionMetrics } from "@/core/services/analytics.service";

export default function InstitutionsPage() {
  const router = useRouter();
  const { data } = useLiveQuery((s) => s.platform.metrics());
  const [q, setQ] = React.useState("");
  const [status, setStatus] = React.useState("all");
  if (!data) return <PageSkeleton />;

  const rows = data.rows.filter(
    (r) => (status === "all" || r.institution.status === status) && r.institution.name.toLowerCase().includes(q.toLowerCase()),
  );

  return (
    <>
      <PageHeader
        title="Institutions"
        description="Onboard customers and decide which modules each one receives."
        actions={(
          <div className="flex flex-wrap justify-end gap-2">
            <NewInstitutionAccountDialog />
            <NewInstitutionDialog trigger={<Button variant="outline">New demo school</Button>} />
          </div>
        )}
      />
      <Toolbar>
        <SearchInput value={q} onChange={setQ} placeholder="Search institutions…" />
        <FilterSelect
          value={status}
          onChange={setStatus}
          options={[
            { value: "all", label: "All statuses" },
            { value: "active", label: "Active" },
            { value: "trial", label: "Trial" },
            { value: "suspended", label: "Suspended" },
          ]}
        />
      </Toolbar>
      <DataList<InstitutionMetrics>
        rows={rows}
        getKey={(r) => r.institution.id}
        onRowClick={(r) => router.push(`/platform/institutions/${r.institution.id}`)}
        columns={[
          {
            key: "name", header: "Institution", primary: true,
            cell: (r) => (
              <div className="flex min-w-0 items-center gap-3">
                <InstitutionMark name={r.institution.name} color={r.institution.logoColor} />
                <div className="min-w-0">
                  <p className="truncate font-medium">{r.institution.name}</p>
                  <p className="text-muted-foreground truncate text-xs">{r.institution.city ?? "—"} · {r.institution.curriculum ?? ""}</p>
                </div>
              </div>
            ),
          },
          { key: "type", header: "Use case", cell: (r) => ModuleCatalog.template(r.institution.type).name },
          { key: "plan", header: "Plan", cell: (r) => ModuleCatalog.plan(r.institution.plan).name },
          { key: "modules", header: "Modules", cell: (r) => `${r.institution.enabledModules.length} / ${ModuleCatalog.all().length}` },
          { key: "students", header: "Students", cell: (r) => r.students },
          { key: "mrr", header: "MRR", cell: (r) => formatCurrency(r.mrr), hideOnMobile: true },
          { key: "created", header: "Since", cell: (r) => formatDate(r.institution.createdAt), hideOnMobile: true },
          { key: "status", header: "Status", cell: (r) => <StatusBadge status={r.institution.status} /> },
        ]}
      />
    </>
  );
}
