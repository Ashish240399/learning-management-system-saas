"use client";

import * as React from "react";
import { Award, Camera, Heart, Lightbulb, NotebookPen, Plus, Sparkles, Trash2 } from "lucide-react";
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
import { useScope } from "@/hooks/use-scope";
import { useLiveQuery } from "@/hooks/use-live-query";
import { useAction } from "@/hooks/use-action";
import { useServices, useSession } from "@/providers/app-provider";
import type { PortfolioPost } from "@/core/domain/types";
import { formatDate } from "@/lib/utils";

const KIND = {
  note: { icon: NotebookPen, label: "Learning note", cls: "bg-sky-500/10 text-sky-600" },
  photo: { icon: Camera, label: "Photo moment", cls: "bg-pink-500/10 text-pink-600" },
  reflection: { icon: Lightbulb, label: "Reflection", cls: "bg-violet-500/10 text-violet-600" },
  achievement: { icon: Award, label: "Achievement", cls: "bg-amber-500/10 text-amber-600" },
} as const;

export default function PortfolioPage() {
  const services = useServices();
  const { user } = useSession();
  const { data: scope } = useScope();
  const { run } = useAction();
  const [student, setStudent] = React.useState("all");
  const [open, setOpen] = React.useState(false);
  const isLearner = user.role === "student" || user.role === "parent";
  const { data: posts } = useLiveQuery(async (s) => {
    if (!scope) return null;
    return s.portfolio.feed(isLearner ? scope.myStudents.map((x) => x.id) : undefined);
  }, [!!scope, isLearner]);

  if (!scope || !posts) return <PageSkeleton />;
  const studentPool = isLearner ? scope.myStudents : scope.students.filter((s) => user.role === "admin" || scope.myClasses.some((c) => c.id === s.classId));
  const visible = posts.filter((p) => (student === "all" || p.studentId === student) && (user.role !== "parent" || p.visibleToFamily) && studentPool.some((s) => s.id === p.studentId));

  return (
    <>
      <PageHeader
        title="Portfolio & Journal"
        description="Capture evidence of learning and share it with families."
        actions={user.role !== "parent" && <Button onClick={() => setOpen(true)}><Plus /> Add to portfolio</Button>}
      />
      {studentPool.length > 1 && (
        <Toolbar>
          <FilterSelect value={student} onChange={setStudent} options={[{ value: "all", label: "All students" }, ...studentPool.map((s) => ({ value: s.id, label: s.name }))]} className="sm:w-64" />
        </Toolbar>
      )}
      {!visible.length && <EmptyState icon={Sparkles} title="No portfolio posts yet" description="Moments of learning will show up here." />}
      <PaginatedItems items={visible} apiPage={{ collection: "portfolio", query: { where: student === "all" ? undefined : { studentId: student }, orderBy: { field: "createdAt", direction: "desc" } } }} getKey={(p) => p.id} className="columns-1 gap-4 sm:columns-2 xl:columns-3 [&>*]:mb-4" renderItem={(p) => <PostCard post={p} studentName={scope.personName(p.studentId)} author={scope.personName(p.authorId)} subject={p.subjectId ? scope.subjectName(p.subjectId) : undefined}
        canDelete={user.role === "admin" || p.authorId === user.id} onLike={() => run(() => services.portfolio.like(p.id))} onDelete={() => run(() => services.portfolio.remove(p.id), "Post removed")} />} />
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title="Add to portfolio"
        initial={{ kind: "note", visibleToFamily: true, studentId: user.role === "student" ? user.id : undefined }}
        fields={[
          { name: "studentId", label: "Student", type: "select", required: true, hidden: user.role === "student", options: studentPool.map((s) => ({ value: s.id, label: `${s.name} · ${scope.classLabel(s.classId)}` })) },
          { name: "kind", label: "Type", type: "select", required: true, options: Object.entries(KIND).map(([k, v]) => ({ value: k, label: v.label })) },
          { name: "title", label: "Title", required: true, full: true },
          { name: "body", label: "What happened? What was learned?", type: "textarea", required: true },
          { name: "subjectId", label: "Subject", type: "select", options: (user.role === "student" ? scope.mySubjects : scope.mySubjects.length ? scope.mySubjects : scope.subjects).filter((s) => !s.archived).map((s) => ({ value: s.id, label: `${s.name} · ${scope.classLabel(s.classId)}` })) },
          { name: "tags", label: "Tags", type: "tags", placeholder: "inquiry, teamwork" },
          { name: "visibleToFamily", label: "Share with family", type: "switch", full: true },
        ]}
        onSubmit={async (v) => {
          const res = await run(() => services.portfolio.create({ ...(v as PortfolioPost), studentId: v.studentId ?? user.id, authorId: user.id, tags: v.tags ?? [], likes: 0 }), "Added to portfolio");
          return res !== undefined;
        }}
      />
    </>
  );
}

function PostCard({ post, studentName, author, subject, canDelete, onLike, onDelete }: {
  post: PortfolioPost; studentName: string; author: string; subject?: string; canDelete: boolean; onLike: () => void; onDelete: () => void;
}) {
  const k = KIND[post.kind];
  return (
    <Card className="break-inside-avoid gap-3 p-4">
      <div className="flex items-center gap-2.5">
        <UserAvatar name={studentName} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{studentName}</p>
          <p className="text-muted-foreground truncate text-xs">by {author} · {formatDate(post.createdAt, { day: "numeric", month: "short" })}</p>
        </div>
        <span className={`grid size-8 place-items-center rounded-lg ${k.cls}`} title={k.label}><k.icon className="size-4" /></span>
      </div>
      <div>
        <p className="font-semibold">{post.title}</p>
        <p className="text-muted-foreground mt-1 text-sm whitespace-pre-line">{post.body}</p>
      </div>
      <div className="flex flex-wrap gap-1">
        {subject && <Badge variant="secondary">{subject}</Badge>}
        {post.tags.map((t) => <Badge key={t} variant="outline">#{t}</Badge>)}
      </div>
      <div className="flex items-center justify-between border-t pt-2">
        <Button variant="ghost" size="sm" onClick={onLike} className="text-muted-foreground -ml-2"><Heart className="text-pink-500" /> {post.likes}</Button>
        <div className="flex items-center gap-1">
          {!post.visibleToFamily && <Badge variant="outline">Private</Badge>}
          {canDelete && (
            <ConfirmAction title="Remove this post?" onConfirm={onDelete}>
              <Button variant="ghost" size="icon-sm" aria-label="Delete post" className="text-muted-foreground"><Trash2 /></Button>
            </ConfirmAction>
          )}
        </div>
      </div>
    </Card>
  );
}
