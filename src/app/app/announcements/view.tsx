"use client";

import * as React from "react";
import { Megaphone, Pin, PinOff, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { PageSkeleton } from "@/components/shared/loading";
import { EmptyState } from "@/components/shared/empty-state";
import { PaginatedItems } from "@/components/shared/paginated-items";
import { FormDialog } from "@/components/shared/form-dialog";
import { FilterSelect, Toolbar } from "@/components/shared/toolbar";
import { UserAvatar } from "@/components/shared/user-avatar";
import { ConfirmAction } from "@/components/shared/confirm-button";
import { humanize } from "@/components/shared/status-badge";
import { useScope } from "@/hooks/use-scope";
import { useLiveQuery } from "@/hooks/use-live-query";
import { useAction } from "@/hooks/use-action";
import { useServices, useSession } from "@/providers/app-provider";
import type { Announcement } from "@/core/domain/types";
import { cn, formatDate } from "@/lib/utils";

export default function AnnouncementsPage() {
  const services = useServices();
  const { user } = useSession();
  const { data: scope } = useScope();
  const { data: items } = useLiveQuery((s) => s.announcements.feed(user.role), [user.role]);
  const { run } = useAction();
  const [audience, setAudience] = React.useState("all");
  const [open, setOpen] = React.useState(false);
  const canPost = user.role === "admin" || user.role === "teacher";

  if (!items || !scope) return <PageSkeleton />;
  const isLearner = user.role === "student" || user.role === "parent";
  const rows = items.filter((a) => (audience === "all" || a.audience === audience) && (!isLearner || !a.classId || scope.myClasses.some((c) => c.id === a.classId)));

  return (
    <>
      <PageHeader title="Announcements" description="Notices and circulars for your community." actions={canPost && <Button onClick={() => setOpen(true)}><Plus /> New announcement</Button>} />
      {canPost && (
        <Toolbar>
          <FilterSelect value={audience} onChange={setAudience} options={[{ value: "all", label: "All audiences" }, ...["everyone", "teachers", "students", "parents"].map((a) => ({ value: a, label: humanize(a) }))]} />
        </Toolbar>
      )}
      {!rows.length && <EmptyState icon={Megaphone} title="No announcements" />}
      <PaginatedItems items={rows} getKey={(a) => a.id} className="grid gap-3" renderItem={(a) => (
          <Card key={a.id} className={cn("gap-3 p-4 sm:p-5", a.pinned && "border-primary/40 bg-primary/[0.03]")}>
            <div className="flex items-start gap-3">
              <UserAvatar name={scope.personName(a.authorId)} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {a.pinned && <Badge><Pin /> Pinned</Badge>}
                  <Badge variant="secondary">{humanize(a.audience)}</Badge>
                  {a.classId && <Badge variant="outline">{scope.classLabel(a.classId)}</Badge>}
                </div>
                <p className="mt-2 font-semibold">{a.title}</p>
                <p className="text-muted-foreground mt-1 text-sm whitespace-pre-line">{a.body}</p>
                <p className="text-muted-foreground mt-2 text-xs">{scope.personName(a.authorId)} · {formatDate(a.publishedAt, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</p>
              </div>
              {(user.role === "admin" || a.authorId === user.id) && (
                <div className="flex shrink-0">
                  {user.role === "admin" && (
                    <Button variant="ghost" size="icon-sm" aria-label={a.pinned ? "Unpin" : "Pin"} onClick={() => run(() => services.announcements.togglePin(a), a.pinned ? "Unpinned" : "Pinned")}>
                      {a.pinned ? <PinOff /> : <Pin />}
                    </Button>
                  )}
                  <ConfirmAction title="Delete announcement?" onConfirm={() => run(() => services.announcements.remove(a.id), "Deleted")}>
                    <Button variant="ghost" size="icon-sm" aria-label="Delete" className="text-muted-foreground"><Trash2 /></Button>
                  </ConfirmAction>
                </div>
              )}
            </div>
          </Card>
      )} />
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title="New announcement"
        initial={{ audience: "everyone", pinned: false }}
        fields={[
          { name: "title", label: "Title", required: true, full: true },
          { name: "body", label: "Message", type: "textarea", required: true },
          { name: "audience", label: "Audience", type: "select", required: true, options: ["everyone", "teachers", "students", "parents"].map((a) => ({ value: a, label: humanize(a) })) },
          { name: "classId", label: "Limit to class (optional)", type: "select", placeholder: "All classes", options: scope.classes.map((c) => ({ value: c.id, label: scope.classLabel(c.id) })) },
          { name: "pinned", label: "Pin to top", type: "switch", full: true, hidden: user.role !== "admin" },
        ]}
        onSubmit={async (v) => (await run(() => services.announcements.create({ ...(v as Announcement), pinned: !!v.pinned, authorId: user.id, publishedAt: new Date().toISOString() }), "Announcement posted")) !== undefined}
      />
    </>
  );
}
