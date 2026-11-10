"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { BrandMark } from "@/components/layout/brand-mark";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { useApp } from "@/providers/app-provider";
import { AuthService } from "@/core/services/auth.service";
import { BRAND } from "@/config/brand";
import { quickDemoEnabled as isQuickDemoEnabled } from "@/core/data-driver";

const DEMO_ACCOUNTS = [
  { group: "Platform", email: "super@campusly.app", label: "Platform owner", hint: "Onboard institutions & assign modules" },
  { group: "Greenwood International (K-12)", email: "admin@greenwood.edu", label: "School admin", hint: "All modules · Enterprise" },
  { group: "Greenwood International (K-12)", email: "teacher@greenwood.edu", label: "Teacher", hint: "Priya Sharma · Mathematics" },
  { group: "Greenwood International (K-12)", email: "student@greenwood.edu", label: "Student", hint: "Aarav Patel · Grade 6 A" },
  { group: "Greenwood International (K-12)", email: "parent@greenwood.edu", label: "Parent", hint: "Rohan Patel" },
  { group: "Other institutions", email: "admin@littlesprouts.edu", label: "Preschool admin", hint: "Little Sprouts · Growth" },
  { group: "Other institutions", email: "admin@apex.edu", label: "Coaching admin", hint: "Apex Academy · Trial" },
];
const QUICK_DEMO_ACCOUNTS = DEMO_ACCOUNTS.filter((account) => account.email !== "super@campusly.app");

export default function LoginPage() {
  const { session, ready, signIn, signInToQuickDemo, services } = useApp();
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [selectedQuickDemoEmail, setSelectedQuickDemoEmail] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [resetOpen, setResetOpen] = React.useState(false);
  const [resetEmail, setResetEmail] = React.useState("");
  const [resetStatus, setResetStatus] = React.useState<string | null>(null);
  const [resetError, setResetError] = React.useState<string | null>(null);
  const [resetBusy, setResetBusy] = React.useState(false);
  const quickDemoEnabled = isQuickDemoEnabled();

  React.useEffect(() => {
    if (ready && session) router.replace(session.user.mustChangePassword ? AuthService.passwordSetupFor(session.user.role) : AuthService.homeFor(session.user.role));
  }, [ready, session, router]);

  const login = async (e: string, p: string, quickDemo = false) => {
    setBusy(e);
    setError(null);
    try {
      const useQuickDemo = quickDemo || (quickDemoEnabled && selectedQuickDemoEmail === e.trim().toLowerCase());
      const s = useQuickDemo ? await signInToQuickDemo(e, quickDemo ? undefined : p) : await signIn(e, p);
      router.push(s.user.mustChangePassword ? AuthService.passwordSetupFor(s.user.role) : AuthService.homeFor(s.user.role));
    } catch (err) {
      if (quickDemo && quickDemoEnabled) {
        const normalizedEmail = e.trim().toLowerCase();
        setSelectedQuickDemoEmail(normalizedEmail);
        setEmail(e);
        setPassword("");
        setError(err instanceof Error ? err.message : "Quick demo sign-in failed");
      } else {
        setError(err instanceof Error ? err.message : "Login failed");
      }
    } finally {
      setBusy(null);
    }
  };

  const requestPasswordReset = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setResetBusy(true);
    setResetError(null);
    try {
      await services.auth.requestPasswordReset(resetEmail);
      setResetStatus("If an account matches that email, the reset request was recorded. Contact your institution administrator or platform support to receive a replacement temporary password in person.");
    } catch (err) {
      setResetError(err instanceof Error ? err.message : "Could not submit the request. Try again later.");
    } finally {
      setResetBusy(false);
    }
  };

  const groups = [...new Set(QUICK_DEMO_ACCOUNTS.map((a) => a.group))];

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="bg-primary text-primary-foreground relative hidden flex-col justify-between overflow-hidden p-10 lg:flex">
        <div className="absolute -top-32 -right-32 size-96 rounded-full bg-white/10" />
        <div className="absolute -bottom-40 -left-20 size-[28rem] rounded-full bg-white/5" />
        <Link href="/" className="relative">
          <BrandMark className="[&>span:first-child]:bg-white [&>span:first-child]:text-primary" />
        </Link>
        <div className="relative space-y-4">
          <h2 className="text-4xl font-bold tracking-tight text-balance">Plan, teach, assess and run your institution — from any device.</h2>
          <p className="text-primary-foreground/80 max-w-md">{BRAND.tagline}. Each institution only sees the modules it subscribed to.</p>
        </div>
        {quickDemoEnabled && <p className="text-primary-foreground/60 relative text-xs">Demo password for every account: demo123</p>}
      </div>

      <div className="flex flex-col">
        <div className="flex items-center justify-between p-4 sm:p-6">
          <Link href="/" className="lg:invisible">
            <BrandMark />
          </Link>
          <ThemeToggle />
        </div>
        <div className="flex flex-1 items-start justify-center px-4 pb-10 sm:items-center">
          <div className="w-full max-w-md space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-xl">Sign in</CardTitle>
                <CardDescription>Use your institution account or pick a demo persona below.</CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  className="grid gap-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void login(email, password);
                  }}
                >
                  <div className="grid gap-1.5">
                    <Label htmlFor="email">Email</Label>
                    <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => {
                      const value = e.target.value;
                      setEmail(value);
                      if (selectedQuickDemoEmail !== value.trim().toLowerCase()) setSelectedQuickDemoEmail(null);
                    }} placeholder="you@school.edu" required />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="password">Password</Label>
                    <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
                  </div>
                  {error && <p className="text-destructive bg-destructive/10 rounded-md px-3 py-2 text-sm">{error}</p>}
                  <Button type="submit" disabled={!!busy || !ready}>
                    {busy === email && <Loader2 className="animate-spin" />}
                    Sign in
                  </Button>
                  <button
                    type="button"
                    className="text-primary justify-self-center text-sm underline-offset-4 hover:underline"
                    onClick={() => { setResetEmail(email); setResetStatus(null); setResetError(null); setResetOpen(true); }}
                  >
                    Forgot your password?
                  </button>
                </form>
              </CardContent>
            </Card>

            {quickDemoEnabled && <div className="space-y-4">
              <p className="text-muted-foreground text-center text-xs font-medium uppercase tracking-wider">Quick demo access</p>
              {groups.map((g) => (
                <div key={g} className="space-y-2">
                  <p className="text-sm font-medium">{g}</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {QUICK_DEMO_ACCOUNTS.filter((a) => a.group === g).map((a) => (
                      <button
                        key={a.email}
                        disabled={!!busy || !ready}
                        onClick={() => void login(a.email, "", true)}
                        className="hover:border-primary/50 hover:bg-accent/50 bg-card flex items-center justify-between gap-2 rounded-lg border p-3 text-left transition-colors disabled:opacity-60"
                      >
                        <span className="min-w-0">
                          <span className="block text-sm font-medium">{a.label}</span>
                          <span className="text-muted-foreground block truncate text-xs">{a.hint}</span>
                        </span>
                        {busy === a.email ? <Loader2 className="size-4 shrink-0 animate-spin" /> : <ArrowRight className="text-muted-foreground size-4 shrink-0" />}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              <p className="text-muted-foreground text-center text-xs">
                <Badge variant="outline">demo123</Badge> is the password for all demo accounts.
              </p>
            </div>}
          </div>
        </div>
      </div>

      <Dialog open={resetOpen} onOpenChange={setResetOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Request a password reset</DialogTitle>
            <DialogDescription>Your administrator will prepare a temporary password for you to collect in person.</DialogDescription>
          </DialogHeader>
          {resetStatus ? (
            <div className="grid gap-4">
              <p className="text-sm">{resetStatus}</p>
              <Button onClick={() => setResetOpen(false)}>Done</Button>
            </div>
          ) : (
            <form className="grid gap-4" onSubmit={(event) => void requestPasswordReset(event)}>
              <div className="grid gap-1.5">
                <Label htmlFor="reset-email">Account email</Label>
                <Input id="reset-email" type="email" autoComplete="email" value={resetEmail} onChange={(event) => setResetEmail(event.target.value)} required />
              </div>
              {resetError && <p className="text-destructive text-sm" role="alert">{resetError}</p>}
              <Button type="submit" disabled={resetBusy}>{resetBusy ? "Submitting…" : "Request reset"}</Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
