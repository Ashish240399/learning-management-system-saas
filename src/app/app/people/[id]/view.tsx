"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Mail, MessageSquare, Phone, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { PageSkeleton } from "@/components/shared/loading";
import { PersonCell } from "@/components/shared/user-avatar";
import { useScope } from "@/hooks/use-scope";
import { useApp, useSession } from "@/providers/app-provider";

export function StudentDetails({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params);
  const { data: scope } = useScope();
  const { user } = useSession();
  const { canAccess } = useApp();

  if (!scope) return <PageSkeleton />;
  if (user.role !== "admin" && user.role !== "teacher") {
    return <EmptyState title="Student details are for staff" description="Only school administrators and teachers can view this page." />;
  }

  const student = scope.students.find((person) => person.id === id);
  if (!student) {
    return (
      <EmptyState
        title="Student not found"
        description="You may not have access to this student."
        action={<Button asChild variant="outline"><Link href="/app/people"><ArrowLeft /> Back to people</Link></Button>}
      />
    );
  }

  const parents = [...scope.people.values()]
    .filter((person) => person.role === "parent" && person.childIds?.includes(student.id))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-3 -ml-2">
        <Link href="/app/people"><ArrowLeft /> People</Link>
      </Button>
      <PageHeader title={student.name} description={`${scope.classLabel(student.classId)}${student.admissionNo ? ` · Admission ${student.admissionNo}` : ""}`} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Student information</CardTitle>
            <CardDescription>Academic and contact details on file.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Detail label="Class" value={scope.classLabel(student.classId)} />
              <Detail label="Roll number" value={student.rollNo} />
              <Detail label="Admission number" value={student.admissionNo} />
              <Detail label="Date of birth" value={student.dateOfBirth} />
              <Detail label="Email" value={student.email} />
              <Detail label="Phone" value={student.phone} />
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Parents and guardians</CardTitle>
            <CardDescription>Contact the family members linked to this student.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            {!parents.length ? (
              <EmptyState
                icon={UsersRound}
                title="No parent linked yet"
                description="An administrator can add or link a parent account from People → Parents."
                className="py-8"
              />
            ) : parents.map((parent) => (
              <div key={parent.id} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div className="min-w-0">
                  <PersonCell name={parent.name} sub={parent.status === "active" ? "Parent / guardian" : "Parent / guardian · inactive account"} />
                  <div className="mt-3 grid gap-1 text-sm">
                    {parent.email
                      ? <p className="text-muted-foreground inline-flex min-w-0 items-center gap-2 truncate"><Mail className="size-4 shrink-0" /> <span className="truncate">{parent.email}</span></p>
                      : <p className="text-muted-foreground">No email on file</p>}
                    {parent.phone
                      ? <p className="text-muted-foreground inline-flex items-center gap-2"><Phone className="size-4 shrink-0" /> {parent.phone}</p>
                      : <p className="text-muted-foreground">No phone on file</p>}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {canAccess("messages") && parent.status === "active" && (
                    <Button asChild size="sm">
                      <Link href={`/app/messages?parent=${encodeURIComponent(parent.id)}`}><MessageSquare /> Message</Link>
                    </Button>
                  )}
                  {parent.email && (
                    <Button asChild size="sm" variant="outline">
                      <a href={`mailto:${parent.email}`}><Mail /> Email</a>
                    </Button>
                  )}
                  {parent.phone && (
                    <Button asChild size="sm" variant="outline">
                      <a href={`tel:${parent.phone}`}><Phone /> Call</a>
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

function Detail({ label, value }: { label: string; value?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted-foreground text-xs font-medium uppercase tracking-wide">{label}</dt>
      <dd className="mt-1 truncate text-sm">{value || "—"}</dd>
    </div>
  );
}
