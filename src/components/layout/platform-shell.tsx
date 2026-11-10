"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { Building2, LayoutDashboard, Puzzle } from "lucide-react";
import { Shell, type NavGroup } from "@/components/layout/shell";
import { BrandMark } from "@/components/layout/brand-mark";
import { FullScreenLoader } from "@/components/shared/loading";
import { useApp } from "@/providers/app-provider";

const GROUPS: NavGroup[] = [
  {
    label: "Platform",
    items: [
      { href: "/platform", label: "Overview", icon: LayoutDashboard, exact: true },
      { href: "/platform/institutions", label: "Institutions", icon: Building2 },
      { href: "/platform/modules", label: "Modules & plans", icon: Puzzle },
    ],
  },
];

export function PlatformShell({ children }: { children: React.ReactNode }) {
  const { ready, session, refreshSession } = useApp();
  const router = useRouter();
  const pathname = usePathname();
  const allowed = session?.user.role === "super_admin";

  React.useEffect(() => {
    if (!ready) return;
    if (!session) router.replace("/login");
    else if (!allowed) router.replace("/app");
    else if (session.user.mustChangePassword && pathname !== "/platform/profile") router.replace("/platform/profile");
  }, [ready, session, allowed, router, pathname]);

  React.useEffect(() => {
    if (!session?.user.mustChangePassword) return;
    const expiresAt = session.user.temporaryPasswordExpiresAt ? Date.parse(session.user.temporaryPasswordExpiresAt) : Number.NaN;
    const timeout = window.setTimeout(() => void refreshSession(), Math.max(0, expiresAt - Date.now() + 50));
    return () => window.clearTimeout(timeout);
  }, [session?.user.mustChangePassword, session?.user.temporaryPasswordExpiresAt, refreshSession]);

  if (!ready || !allowed) return <FullScreenLoader label="Opening platform console…" />;
  if (session?.user.mustChangePassword) {
    if (pathname !== "/platform/profile") return <FullScreenLoader />;
    return <main className="min-h-dvh bg-background">{children}</main>;
  }
  return (
    <Shell groups={GROUPS} tabs={GROUPS[0].items} brand={<BrandMark />}>
      {children}
    </Shell>
  );
}
