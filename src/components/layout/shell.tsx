"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import { LogOut, Menu, MoreHorizontal, RotateCcw, Undo2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { UserAvatar } from "@/components/shared/user-avatar";
import { humanize } from "@/components/shared/status-badge";
import { cn } from "@/lib/utils";
import { useApp } from "@/providers/app-provider";
import { ThemeToggle } from "./theme-toggle";
import { toast } from "sonner";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
}
export interface NavGroup {
  label?: string;
  items: NavItem[];
}

function isActive(pathname: string, item: NavItem) {
  return item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
}

function NavLinks({ groups, onNavigate }: { groups: NavGroup[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-5">
      {groups.map((g, i) => (
        <div key={g.label ?? i} className="flex flex-col gap-0.5">
          {g.label && <p className="text-muted-foreground px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider">{g.label}</p>}
          {g.items.map((item) => {
            const active = isActive(pathname, item);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
                )}
              >
                <item.icon className={cn("size-4 shrink-0", active ? "text-primary" : "text-muted-foreground")} />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function UserMenu() {
  const { session, services, signOut } = useApp();
  const router = useRouter();
  if (!session) return null;
  const { user, impersonator } = session;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="hover:bg-accent flex items-center gap-2 rounded-full p-0.5 pr-0.5 transition-colors sm:pr-2" aria-label="Account menu">
          <UserAvatar name={user.name} />
          <span className="hidden max-w-32 truncate text-sm font-medium sm:block">{user.name.split(" ")[0]}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="font-normal">
          <p className="truncate text-sm font-medium">{user.name}</p>
          <p className="text-muted-foreground truncate text-xs">{user.email}</p>
          <p className="text-primary mt-1 text-xs font-medium">{humanize(user.role)}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href={user.role === "super_admin" ? "/platform/profile" : "/app/profile"}>
            <UserRound /> My profile
          </Link>
        </DropdownMenuItem>
        {impersonator && (
          <DropdownMenuItem
            onClick={async () => {
              await services.auth.stopImpersonating();
              router.push("/platform");
            }}
          >
            <Undo2 /> Back to platform console
          </DropdownMenuItem>
        )}
        {services.isEphemeralDemo && (
          <DropdownMenuItem
            onClick={async () => {
              await services.resetDemo();
              toast.success("Demo data has been reset");
              router.push("/login");
            }}
          >
            <RotateCcw /> Reset demo data
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onClick={() => {
            signOut();
            router.push("/login");
          }}
        >
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Responsive application shell.
 *  • ≥ lg: fixed sidebar
 *  • < lg: top bar with a slide-in drawer + bottom tab bar for the main destinations
 */
export function Shell({ groups, tabs, brand, banner, headerActions, children }: {
  groups: NavGroup[];
  tabs: NavItem[];
  brand: React.ReactNode;
  banner?: React.ReactNode;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  const pathname = usePathname();
  const tabbed = tabs.slice(0, 4);

  return (
    <div className="bg-background min-h-dvh">
      {/* Desktop sidebar */}
      <aside className="bg-sidebar fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r lg:flex">
        <div className="flex h-16 items-center border-b px-4">{brand}</div>
        <div className="flex-1 overflow-y-auto px-3 py-4">
          <NavLinks groups={groups} />
        </div>
      </aside>

      {/* Mobile drawer */}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="bg-sidebar w-[82%] max-w-xs gap-0 p-0">
          <SheetHeader className="h-16 justify-center border-b px-4">
            <SheetTitle asChild>
              <div>{brand}</div>
            </SheetTitle>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto px-3 py-4">
            <NavLinks groups={groups} onNavigate={() => setOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>

      <div className="lg:pl-64">
        {banner}
        <header className="bg-background/85 sticky top-0 z-20 flex h-14 items-center gap-2 border-b px-3 backdrop-blur sm:h-16 sm:px-6">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setOpen(true)} aria-label="Open navigation">
            <Menu className="size-5" />
          </Button>
          <div className="min-w-0 flex-1 lg:hidden">{brand}</div>
          <div className="hidden flex-1 lg:block" />
          {headerActions}
          <ThemeToggle />
          <UserMenu />
        </header>
        <main className="mx-auto w-full max-w-7xl px-4 pt-5 pb-28 sm:px-6 sm:pt-6 lg:pb-10">{children}</main>
      </div>

      {/* Mobile bottom tab bar */}
      <nav className="bg-background/95 pb-safe fixed inset-x-0 bottom-0 z-30 border-t backdrop-blur lg:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {tabbed.map((t) => {
            const active = isActive(pathname, t);
            return (
              <Link key={t.href} href={t.href} className={cn("flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium", active ? "text-primary" : "text-muted-foreground")}>
                <t.icon className="size-5" />
                <span className="max-w-full truncate px-1">{t.label}</span>
              </Link>
            );
          })}
          <button onClick={() => setOpen(true)} className="text-muted-foreground flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium">
            <MoreHorizontal className="size-5" />
            More
          </button>
        </div>
      </nav>
    </div>
  );
}
