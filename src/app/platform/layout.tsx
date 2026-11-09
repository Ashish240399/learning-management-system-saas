"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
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

export default function PlatformLayout({ children }: { children: React.ReactNode }) {
  const { ready, session } = useApp();
  const router = useRouter();
  const allowed = session?.user.role === "super_admin";

  React.useEffect(() => {
    if (!ready) return;
    if (!session) router.replace("/login");
    else if (!allowed) router.replace("/app");
  }, [ready, session, allowed, router]);

  if (!ready || !allowed) return <FullScreenLoader label="Opening platform console…" />;
  return (
    <Shell groups={GROUPS} tabs={GROUPS[0].items} brand={<BrandMark />}>
      {children}
    </Shell>
  );
}
