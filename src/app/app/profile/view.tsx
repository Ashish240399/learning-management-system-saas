"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/page-header";
import { FormDialog } from "@/components/shared/form-dialog";
import { UserAvatar } from "@/components/shared/user-avatar";
import { humanize } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { useScope } from "@/hooks/use-scope";
import { useAction } from "@/hooks/use-action";
import { useServices, useSession } from "@/providers/app-provider";
import { formatDate } from "@/lib/utils";

export default function ProfilePage() {
  const services = useServices();
  const { user, institution } = useSession();
  const { data: scope } = useScope();
  const { run } = useAction();
  const rows: [string, string | undefined][] = [
    ["Email", user.email],
    ["Phone", user.phone],
    ["Role", humanize(user.role)],
    ["Designation", user.designation],
    ["Class", user.classId ? scope?.classLabel(user.classId) : undefined],
    ["Roll no.", user.rollNo],
    ["Admission no.", user.admissionNo],
    ["Date of birth", user.dateOfBirth ? formatDate(user.dateOfBirth) : undefined],
    ["Children", user.childIds?.map((c) => scope?.personName(c)).join(", ")],
  ];
  return (
    <>
      <PageHeader title="My profile" />
      <Card className="max-w-2xl">
        <CardHeader className="flex flex-row items-center gap-4">
          <UserAvatar name={user.name} className="size-14 text-base" />
          <div className="min-w-0 flex-1">
            <CardTitle className="text-lg">{user.name}</CardTitle>
            <p className="text-muted-foreground text-sm">{institution?.name}</p>
            <Badge variant="secondary" className="mt-1">{humanize(user.role)}</Badge>
          </div>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-3 sm:grid-cols-2">
            {rows.filter(([, v]) => v).map(([k, v]) => (
              <div key={k}><dt className="text-muted-foreground text-xs">{k}</dt><dd className="text-sm font-medium">{v}</dd></div>
            ))}
          </dl>
          <div className="mt-6 flex gap-2">
            <FormDialog
              title="Update contact details"
              trigger={<Button variant="outline">Edit details</Button>}
              initial={user}
              fields={[{ name: "phone", label: "Phone", full: true }]}
              onSubmit={async (v) => (await run(() => services.people.updatePerson(user.id, { phone: v.phone }), "Profile updated")) !== undefined}
            />
            <FormDialog
              title="Change password"
              trigger={<Button variant="ghost">Change password</Button>}
              fields={[{ name: "password", label: "New password", type: "password", required: true, full: true, hint: "At least 6 characters" }]}
              onSubmit={async (v) => {
                if (String(v.password).length < 6) { await run(async () => { throw new Error("Password must be at least 6 characters"); }); return false; }
                return (await run(() => services.people.updatePerson(user.id, { password: v.password }), "Password changed")) !== undefined;
              }}
            />
          </div>
        </CardContent>
      </Card>
    </>
  );
}
