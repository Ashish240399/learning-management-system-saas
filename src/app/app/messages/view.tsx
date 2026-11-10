"use client";

import * as React from "react";
import { ArrowLeft, MessagesSquare, Plus, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { PageHeader } from "@/components/shared/page-header";
import { PageSkeleton } from "@/components/shared/loading";
import { EmptyState } from "@/components/shared/empty-state";
import { PaginatedItems } from "@/components/shared/paginated-items";
import { SearchInput } from "@/components/shared/toolbar";
import { PersonCell, UserAvatar } from "@/components/shared/user-avatar";
import { humanize } from "@/components/shared/status-badge";
import { useScope } from "@/hooks/use-scope";
import { useLiveQuery } from "@/hooks/use-live-query";
import { useAction } from "@/hooks/use-action";
import { useServices, useSession } from "@/providers/app-provider";
import { cn, formatDate } from "@/lib/utils";

export default function MessagesPage({ initialParentId }: { initialParentId?: string }) {
  const services = useServices();
  const { user } = useSession();
  const { data: scope } = useScope();
  const { run } = useAction();
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [text, setText] = React.useState("");
  const [picker, setPicker] = React.useState(false);
  const [q, setQ] = React.useState("");
  const endRef = React.useRef<HTMLDivElement>(null);

  const { data: convos } = useLiveQuery((s) => s.messages.conversations(user.id), [user.id]);
  const { data: thread } = useLiveQuery((s) => (activeId ? s.messages.thread(user.id, activeId) : Promise.resolve([])), [activeId, user.id]);

  React.useEffect(() => {
    if (activeId && thread?.some((m) => m.toId === user.id && !m.read)) void services.messages.markThreadRead(user.id, activeId);
    endRef.current?.scrollIntoView({ block: "end" });
  }, [thread, activeId, user.id, services]);

  React.useEffect(() => {
    if (!scope || !initialParentId || (user.role !== "admin" && user.role !== "teacher")) return;
    const parent = scope.people.get(initialParentId);
    if (parent?.role === "parent" && parent.status === "active") setActiveId(parent.id);
  }, [initialParentId, scope, user.role]);

  if (!scope || !convos) return <PageSkeleton />;

  const contacts = [...scope.people.values()].filter((p) => {
    if (p.id === user.id || p.status !== "active") return false;
    if (user.role === "student" || user.role === "parent") return p.role === "teacher" || p.role === "admin";
    if (user.role === "teacher") return p.role !== "student" || scope.myClasses.some((c) => c.id === p.classId);
    return true;
  });
  const other = activeId ? scope.people.get(activeId) : undefined;

  const send = async () => {
    if (!activeId || !text.trim()) return;
    const ok = await run(() => services.messages.send(user.id, activeId, text));
    if (ok) setText("");
  };

  return (
    <>
      <PageHeader title="Messages" description="Private conversations between staff and families." actions={<Button onClick={() => setPicker(true)}><Plus /> New message</Button>} />
      <Card className="grid h-[calc(100dvh-16rem)] min-h-[420px] gap-0 overflow-hidden py-0 md:grid-cols-[300px_1fr] lg:h-[calc(100dvh-13rem)]">
        <aside className={cn("flex min-h-0 flex-col border-r", activeId && "hidden md:flex")}>
          <div className="text-muted-foreground border-b px-4 py-3 text-xs font-semibold uppercase tracking-wide">Conversations</div>
          <div className="flex-1 overflow-y-auto">
            {!convos.length && <EmptyState icon={MessagesSquare} title="No conversations" className="m-4" />}
            <PaginatedItems items={convos} getKey={(c) => c.threadId} className="grid gap-0" renderItem={(c) => {
              const p = scope.people.get(c.otherId);
              return (
                <button onClick={() => setActiveId(c.otherId)} className={cn("hover:bg-muted/60 flex w-full items-center gap-3 border-b px-4 py-3 text-left", activeId === c.otherId && "bg-accent")}>
                  <UserAvatar name={p?.name ?? "?"} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-medium">{p?.name ?? "Unknown"}</p>
                      <span className="text-muted-foreground shrink-0 text-[11px]">{formatDate(c.last.createdAt, { day: "numeric", month: "short" })}</span>
                    </div>
                    <p className="text-muted-foreground truncate text-xs">{c.last.fromId === user.id ? "You: " : ""}{c.last.body}</p>
                  </div>
                  {c.unread > 0 && <Badge className="rounded-full px-1.5">{c.unread}</Badge>}
                </button>
              );
            }} />
          </div>
        </aside>
        <section className={cn("flex min-h-0 flex-col", !activeId && "hidden md:flex")}>
          {other ? (
            <>
              <div className="flex items-center gap-2 border-b px-3 py-2.5">
                <Button variant="ghost" size="icon-sm" className="md:hidden" onClick={() => setActiveId(null)} aria-label="Back"><ArrowLeft /></Button>
                <PersonCell name={other.name} sub={humanize(other.role)} />
              </div>
              <div className="bg-muted/30 flex-1 space-y-2 overflow-y-auto p-4">
                {(thread ?? []).map((m) => {
                  const mine = m.fromId === user.id;
                  return (
                    <div key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
                      <div className={cn("max-w-[80%] rounded-2xl px-3.5 py-2 text-sm shadow-xs", mine ? "bg-primary text-primary-foreground rounded-br-md" : "bg-card rounded-bl-md border")}>
                        <p className="whitespace-pre-line">{m.body}</p>
                        <p className={cn("mt-1 text-[10px]", mine ? "text-primary-foreground/70" : "text-muted-foreground")}>{formatDate(m.createdAt, { hour: "numeric", minute: "2-digit", day: "numeric", month: "short" })}</p>
                      </div>
                    </div>
                  );
                })}
                <div ref={endRef} />
              </div>
              <form className="flex gap-2 border-t p-3" onSubmit={(e) => { e.preventDefault(); void send(); }}>
                <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={`Message ${other.name.split(" ")[0]}…`} />
                <Button type="submit" size="icon" aria-label="Send" disabled={!text.trim()}><Send /></Button>
              </form>
            </>
          ) : (
            <EmptyState icon={MessagesSquare} title="Select a conversation" description="Or start a new one." className="m-6 flex-1 border-none" />
          )}
        </section>
      </Card>

      <Sheet open={picker} onOpenChange={setPicker}>
        <SheetContent className="w-full max-w-md gap-4 overflow-y-auto p-6 sm:max-w-md">
          <SheetHeader className="p-0 text-left"><SheetTitle>New message</SheetTitle></SheetHeader>
          <SearchInput value={q} onChange={setQ} placeholder="Search people…" className="sm:max-w-none" />
          <PaginatedItems items={contacts.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()))} getKey={(c) => c.id} className="max-h-[calc(100dvh-10rem)] space-y-1 overflow-y-auto" renderItem={(c) => (
              <button onClick={() => { setActiveId(c.id); setPicker(false); }} className="hover:bg-muted flex w-full items-center justify-between rounded-md p-2 text-left">
                <PersonCell name={c.name} sub={c.role === "student" ? scope.classLabel(c.classId) : c.designation ?? humanize(c.role)} />
                <Badge variant="outline">{humanize(c.role)}</Badge>
              </button>
          )} />
        </SheetContent>
      </Sheet>
    </>
  );
}
