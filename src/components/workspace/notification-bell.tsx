"use client";

import Link from "next/link";
import { Bell, CheckCheck, FilePenLine, GraduationCap, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePaginatedList } from "@/hooks/use-paginated-list";
import { PaginationControls } from "@/components/shared/pagination-controls";
import { useServices, useSession } from "@/providers/app-provider";
import { cn, formatDate } from "@/lib/utils";

const ICON = { result: GraduationCap, correction: FilePenLine, info: Info } as const;

export function NotificationBell() {
  const services = useServices();
  const { user } = useSession();
  const { data = [] } = useLiveQuery((s) => s.notifications.forUser(user.id), [user.id]);
  const page = usePaginatedList(data, undefined, { collection: "notifications", query: { where: { userId: user.id }, orderBy: { field: "createdAt", direction: "desc" } } });
  const unread = data.filter((n) => !n.read).length;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={`Notifications${unread ? ` (${unread} unread)` : ""}`}>
          <Bell className="size-4" />
          {unread > 0 && (
            <span className="bg-destructive absolute top-1 right-1 grid min-w-4 place-items-center rounded-full px-1 text-[10px] leading-4 font-semibold text-white">{unread > 9 ? "9+" : unread}</span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(22rem,calc(100vw-1.5rem))] p-0">
        <div className="flex items-center justify-between px-3 py-2">
          <DropdownMenuLabel className="p-0">Notifications</DropdownMenuLabel>
          {unread > 0 && (
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={(e) => { e.preventDefault(); void services.notifications.markAllRead(user.id); }}>
              <CheckCheck /> Mark all read
            </Button>
          )}
        </div>
        <DropdownMenuSeparator className="m-0" />
        <div className="max-h-96 overflow-y-auto">
          {!data.length && <p className="text-muted-foreground px-3 py-8 text-center text-sm">You&apos;re all caught up.</p>}
          {page.items.map((n) => {
            const Icon = ICON[n.kind];
            return (
              <DropdownMenuItem key={n.id} asChild className="items-start gap-3 rounded-none px-3 py-2.5">
                <Link href={n.link ?? "/app"} onClick={() => !n.read && void services.notifications.markRead(n.id)}>
                  <Icon className={cn("mt-0.5", !n.read && "text-primary")} />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-sm", !n.read && "font-semibold")}>{n.title}</span>
                    <span className="text-muted-foreground block text-xs whitespace-normal">{n.body}</span>
                    <span className="text-muted-foreground mt-0.5 block text-[11px]">{formatDate(n.createdAt, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>
                  </span>
                  {!n.read && <span className="bg-primary mt-1.5 size-2 shrink-0 rounded-full" />}
                </Link>
              </DropdownMenuItem>
            );
          })}
        </div>
        <PaginationControls {...page} className="p-2" />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
