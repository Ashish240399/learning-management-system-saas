"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Lock, Settings, Undo2 } from "lucide-react";
import { Shell, type NavGroup, type NavItem } from "@/components/layout/shell";
import { InstitutionMark } from "@/components/layout/brand-mark";
import { FullScreenLoader } from "@/components/shared/loading";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { useApp } from "@/providers/app-provider";
import { NotificationBell } from "@/components/workspace/notification-bell";
import { MODULE_UI } from "@/config/module-ui";
import { MODULE_CATEGORIES, ModuleCatalog } from "@/core/modules/catalog";
import type { ModuleCategory, ModuleId, Role } from "@/core/domain/types";

const TAB_PRIORITY: Record<Role, ModuleId[]> = {
  super_admin: [],
  admin: ["people", "attendance", "reports", "fees"],
  teacher: ["attendance", "assignments", "timetable", "gradebook"],
  student: ["assignments", "timetable", "gradebook", "portfolio"],
  parent: ["announcements", "portfolio", "fees", "attendance"],
};

/** Segments under /app that are not modules. */
const NON_MODULE_SEGMENTS = new Set(["settings", "profile"]);

export function WorkspaceShell({ children }: { children: React.ReactNode }) {
  const { ready, session, canAccess, services, refreshSession } = useApp();
  const router = useRouter();
  const pathname = usePathname();

  React.useEffect(() => {
    if (!ready) return;
    if (!session) router.replace("/login");
    else if (!session.institution) router.replace("/platform");
    else if (session.user.mustChangePassword && pathname !== "/app/profile") router.replace("/app/profile");
  }, [ready, session, router, pathname]);

  React.useEffect(() => {
    if (!session?.user.mustChangePassword) return;
    const expiresAt = session.user.temporaryPasswordExpiresAt ? Date.parse(session.user.temporaryPasswordExpiresAt) : Number.NaN;
    const timeout = window.setTimeout(() => void refreshSession(), Math.max(0, expiresAt - Date.now() + 50));
    return () => window.clearTimeout(timeout);
  }, [session?.user.mustChangePassword, session?.user.temporaryPasswordExpiresAt, refreshSession]);

  const nav = React.useMemo(() => {
    if (!session?.institution) return { groups: [] as NavGroup[], tabs: [] as NavItem[] };
    const accessible = ModuleCatalog.all().filter((m) => canAccess(m.id));
    const item = (id: ModuleId): NavItem => ({ href: MODULE_UI[id].href, label: ModuleCatalog.get(id)!.name, icon: MODULE_UI[id].icon, exact: id === "dashboard" });
    const groups: NavGroup[] = (Object.keys(MODULE_CATEGORIES) as ModuleCategory[])
      .map((c) => ({ label: c === "core" ? undefined : MODULE_CATEGORIES[c].label, items: accessible.filter((m) => m.category === c).map((m) => item(m.id)) }))
      .filter((g) => g.items.length);
    if (session.user.role === "admin") groups.push({ label: "Institution", items: [{ href: "/app/settings", label: "Settings & modules", icon: Settings }] });
    const prioritized = TAB_PRIORITY[session.user.role].filter((id) => canAccess(id));
    const fallback = accessible.map((m) => m.id).filter((id) => id !== "dashboard" && !prioritized.includes(id));
    const tabs = [item("dashboard"), ...[...prioritized, ...fallback].slice(0, 3).map(item)];
    return { groups, tabs };
  }, [session, canAccess]);

  if (!ready || !session?.institution) return <FullScreenLoader />;
  if (session.user.mustChangePassword) {
    if (pathname !== "/app/profile") return <FullScreenLoader />;
    return <main className="min-h-dvh bg-background">{children}</main>;
  }
  const { institution, impersonator } = session;

  const segment: string | undefined = pathname.split("/")[2];
  const moduleId: ModuleId | null = !segment ? "dashboard" : NON_MODULE_SEGMENTS.has(segment) ? null : (segment as ModuleId);
  const def = moduleId ? ModuleCatalog.get(moduleId) : null;
  const blocked = moduleId && def && !canAccess(moduleId);
  const settingsBlocked = segment === "settings" && session.user.role !== "admin";

  const brand = (
    <Link href="/app" className="flex min-w-0 items-center gap-2.5">
      <InstitutionMark name={institution.name} color={institution.logoColor} />
      <span className="min-w-0">
        <span className="block truncate text-sm leading-tight font-semibold">{institution.name}</span>
        <span className="text-muted-foreground block truncate text-[11px] leading-tight">{institution.academicYear} · {ModuleCatalog.plan(institution.plan).name}</span>
      </span>
    </Link>
  );

  const banner = impersonator ? (
    <div className="bg-amber-500/15 text-amber-900 dark:text-amber-200 flex items-center justify-center gap-3 px-4 py-2 text-xs sm:text-sm">
      <span className="truncate">Viewing as {session.user.name} (platform owner session)</span>
      <button
        className="inline-flex items-center gap-1 font-semibold underline-offset-2 hover:underline"
        onClick={async () => {
          await services.auth.stopImpersonating();
          router.push("/platform");
        }}
      >
        <Undo2 className="size-3.5" /> Exit
      </button>
    </div>
  ) : null;

  return (
    <Shell groups={nav.groups} tabs={nav.tabs} brand={brand} banner={banner} headerActions={<NotificationBell />}>
      {blocked || settingsBlocked ? (
        <EmptyState
          icon={Lock}
          title={def ? `${def.name} is not available` : "Not available"}
          description={
            def && !session.institution.enabledModules.includes(def.id)
              ? `This module isn't part of ${institution.name}'s subscription. Ask your administrator to request it from ${"the platform owner"}.`
              : "Your role does not have access to this area."
          }
          action={
            <Button asChild variant="outline">
              <Link href="/app">Go to dashboard</Link>
            </Button>
          }
          className="mt-10"
        />
      ) : (
        children
      )}
    </Shell>
  );
}
