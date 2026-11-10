"use client";

import * as React from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/page-header";
import { FormDialog } from "@/components/shared/form-dialog";
import { UserAvatar } from "@/components/shared/user-avatar";
import { humanize } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRouter } from "next/navigation";
import { useScope } from "@/hooks/use-scope";
import { useAction } from "@/hooks/use-action";
import { useApp, useServices, useSession } from "@/providers/app-provider";
import { formatDate } from "@/lib/utils";

export default function ProfilePage() {
  const services = useServices();
  const { user, institution, impersonator } = useSession();
  const { signOut } = useApp();
  if (user.mustChangePassword) {
    return <RequiredPasswordChange user={user} institutionName={institution?.name} impersonating={!!impersonator} services={services} signOut={signOut} />;
  }
  if (user.role === "super_admin") return <PlatformProfileDetails user={user} services={services} />;
  return <ProfileDetails user={user} institutionName={institution?.name} services={services} />;
}

function PlatformProfileDetails({ user, services }: {
  user: ReturnType<typeof useSession>["user"];
  services: ReturnType<typeof useServices>;
}) {
  const { run } = useAction();
  return (
    <>
      <PageHeader title="My profile" description="Platform administrator account." />
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle className="text-lg">{user.name}</CardTitle>
          <CardDescription>{user.email}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <FormDialog
            title="Change password"
            trigger={<Button variant="outline">Change password</Button>}
            fields={[
              { name: "currentPassword", label: "Current password", type: "password", required: true, full: true },
              { name: "newPassword", label: "New password", type: "password", required: true, full: true, hint: "At least 12 characters" },
            ]}
            onSubmit={async (values) => {
              if (String(values.newPassword).length < 12) {
                await run(async () => { throw new Error("Password must be at least 12 characters"); });
                return false;
              }
              return (await run(() => services.auth.changePassword(String(values.currentPassword), String(values.newPassword)), "Password changed")) !== undefined;
            }}
          />
          <PasswordResetRequest email={user.email} requestedAt={user.passwordResetRequestedAt} services={services} />
        </CardContent>
      </Card>
    </>
  );
}

function ProfileDetails({ user, institutionName, services }: {
  user: ReturnType<typeof useSession>["user"];
  institutionName?: string;
  services: ReturnType<typeof useServices>;
}) {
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
            <p className="text-muted-foreground text-sm">{institutionName}</p>
            <Badge variant="secondary" className="mt-1">{humanize(user.role)}</Badge>
          </div>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-3 sm:grid-cols-2">
            {rows.filter(([, v]) => v).map(([k, v]) => (
              <div key={k}><dt className="text-muted-foreground text-xs">{k}</dt><dd className="text-sm font-medium">{v}</dd></div>
            ))}
          </dl>
          <div className="mt-6 flex flex-wrap gap-2">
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
              fields={[
                { name: "currentPassword", label: "Current password", type: "password", required: true, full: true },
                { name: "newPassword", label: "New password", type: "password", required: true, full: true, hint: "At least 12 characters" },
              ]}
              onSubmit={async (v) => {
                if (String(v.newPassword).length < 12) { await run(async () => { throw new Error("Password must be at least 12 characters"); }); return false; }
                return (await run(() => services.auth.changePassword(String(v.currentPassword), String(v.newPassword)), "Password changed")) !== undefined;
              }}
            />
            <PasswordResetRequest email={user.email} requestedAt={user.passwordResetRequestedAt} services={services} />
          </div>
        </CardContent>
      </Card>
    </>
  );
}

function PasswordResetRequest({ email, requestedAt, services }: {
  email: string;
  requestedAt?: string;
  services: ReturnType<typeof useServices>;
}) {
  const { run, pending } = useAction();
  const [submitted, setSubmitted] = React.useState(!!requestedAt);
  React.useEffect(() => setSubmitted(!!requestedAt), [requestedAt]);

  const requestReset = async () => {
    const result = await run(() => services.auth.requestPasswordReset(email), "Password reset request recorded");
    if (result) setSubmitted(true);
  };

  return (
    <div className="flex flex-col items-start gap-1">
      <Button type="button" variant="ghost" disabled={pending || submitted} onClick={() => void requestReset()}>
        {submitted ? "Reset request submitted" : "Forgot your password? Request reset"}
      </Button>
      {submitted && <p className="text-muted-foreground px-3 text-xs">Your request is recorded. Contact your administrator or platform support to receive a replacement temporary password.</p>}
    </div>
  );
}

function RequiredPasswordChange({ user, institutionName, impersonating, services, signOut }: {
  user: ReturnType<typeof useSession>["user"];
  institutionName?: string;
  impersonating: boolean;
  services: ReturnType<typeof useServices>;
  signOut: ReturnType<typeof useApp>["signOut"];
}) {
  const { run } = useAction();
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (newPassword.length < 12 || newPassword.length > 128) {
      setError("Choose a new password between 12 and 128 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("The new passwords do not match.");
      return;
    }
    setBusy(true);
    const result = await run(() => services.auth.changePassword(currentPassword, newPassword), "Password changed");
    setBusy(false);
    if (result) {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    }
  };

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col justify-center gap-5 px-4 py-10">
      <PageHeader title="Set your new password" description={institutionName ? `Secure your ${institutionName} account to continue.` : "Secure your account to continue."} />
      <Card>
        <CardHeader>
          <CardTitle>Password setup required</CardTitle>
          <CardDescription>
            Sign in with the temporary password, then choose a permanent password. This temporary password expires
            {user.temporaryPasswordExpiresAt ? ` on ${formatDate(user.temporaryPasswordExpiresAt, { dateStyle: "medium", timeStyle: "short" })}.` : " in 3 days."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4" onSubmit={(event) => void submit(event)}>
            <div className="grid gap-1.5">
              <Label htmlFor="temporary-password">Temporary password</Label>
              <Input id="temporary-password" type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="new-password">New password</Label>
              <Input id="new-password" type="password" autoComplete="new-password" minLength={12} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="confirm-password">Confirm new password</Label>
              <Input id="confirm-password" type="password" autoComplete="new-password" minLength={12} maxLength={128} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required />
            </div>
            {error && <p className="text-destructive text-sm" role="alert">{error}</p>}
            <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Change password"}</Button>
          </form>
          <div className="mt-4 border-t pt-4">
            {impersonating ? (
              <Button variant="outline" className="w-full" onClick={async () => { await services.auth.stopImpersonating(); router.replace("/platform"); }}>
                Exit institution preview
              </Button>
            ) : (
              <Button variant="outline" className="w-full" onClick={() => void signOut()}>Sign out</Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
