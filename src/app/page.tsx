import Link from "next/link";
import { ArrowRight, Building2, Check, LayoutGrid, Layers, ShieldCheck, Smartphone, ToggleRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { BrandMark } from "@/components/layout/brand-mark";
import { BRAND } from "@/config/brand";
import { MODULE_UI } from "@/config/module-ui";
import { ModuleCatalog, PLANS, USE_CASES } from "@/core/modules/catalog";
import { cn } from "@/lib/utils";

const STEPS = [
  { icon: Building2, title: "Onboard an institution", text: "Create a school, preschool, coaching centre or college workspace with its own admin in under a minute." },
  { icon: LayoutGrid, title: "Pick a use-case template", text: "Start from K-12, Preschool, Coaching or College presets — each pre-selects the right modules." },
  { icon: ToggleRight, title: "Toggle modules any time", text: "Enable or disable modules per institution. Dependencies and plan limits are handled automatically." },
  { icon: Smartphone, title: "Everyone goes live", text: "Admins, teachers, students and parents get a role-aware, mobile-first workspace instantly." },
];

export default function LandingPage() {
  const groups = ModuleCatalog.byCategory().filter((g) => g.modules.length);
  return (
    <div className="bg-background">
      <header className="bg-background/80 sticky top-0 z-30 border-b backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <BrandMark />
          <nav className="text-muted-foreground hidden items-center gap-6 text-sm md:flex">
            <a href="#modules" className="hover:text-foreground">Modules</a>
            <a href="#use-cases" className="hover:text-foreground">Use cases</a>
            <a href="#pricing" className="hover:text-foreground">Pricing</a>
          </nav>
          <Button asChild size="sm">
            <Link href="/login">
              Open demo <ArrowRight />
            </Link>
          </Button>
        </div>
      </header>

      <section className="relative overflow-hidden">
        <div className="from-primary/10 pointer-events-none absolute inset-0 bg-gradient-to-b to-transparent" />
        <div className="relative mx-auto max-w-6xl px-4 pt-16 pb-14 text-center sm:px-6 sm:pt-24">
          <Badge variant="secondary" className="mb-5">
            <Layers /> Modular · Multi-tenant · Mobile-first
          </Badge>
          <h1 className="mx-auto max-w-3xl text-4xl font-bold tracking-tight text-balance sm:text-6xl">
            One platform. <span className="text-primary">Every kind of institution.</span>
          </h1>
          <p className="text-muted-foreground mx-auto mt-5 max-w-2xl text-base text-balance sm:text-lg">
            {BRAND.name} is a learning & school management SaaS you can package per customer — curriculum planning, assessment, portfolios,
            family communication and operations, enabled module by module.
          </p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Button asChild size="lg">
              <Link href="/login">
                Try the live demo <ArrowRight />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <a href="#modules">Explore modules</a>
            </Button>
          </div>
          <p className="text-muted-foreground mt-4 text-xs">No sign-up needed — demo data lives in your browser.</p>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <h2 className="text-center text-2xl font-semibold tracking-tight sm:text-3xl">How packaging works</h2>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s, i) => (
            <Card key={s.title} className="gap-3 p-5">
              <div className="flex items-center gap-3">
                <span className="bg-primary/10 text-primary grid size-9 place-items-center rounded-lg">
                  <s.icon className="size-4.5" />
                </span>
                <span className="text-muted-foreground text-xs font-semibold">STEP {i + 1}</span>
              </div>
              <p className="font-semibold">{s.title}</p>
              <p className="text-muted-foreground text-sm">{s.text}</p>
            </Card>
          ))}
        </div>
      </section>

      <section id="modules" className="bg-muted/40 border-y">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <h2 className="text-center text-2xl font-semibold tracking-tight sm:text-3xl">{ModuleCatalog.all().length} modules, grouped the way schools work</h2>
          <p className="text-muted-foreground mx-auto mt-3 max-w-2xl text-center text-sm sm:text-base">
            Inspired by how leading platforms organise planning, teaching, assessment and operations — but fully modular.
          </p>
          <div className="mt-10 space-y-10">
            {groups.map((g) => (
              <div key={g.category}>
                <div className="mb-3 flex items-baseline gap-3">
                  <h3 className="font-semibold">{g.label}</h3>
                  <p className="text-muted-foreground text-sm">{g.description}</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {g.modules.map((m) => {
                    const ui = MODULE_UI[m.id];
                    return (
                      <Card key={m.id} className="gap-2 p-4">
                        <div className="flex items-center gap-3">
                          <span className={cn("grid size-9 place-items-center rounded-lg", ui.color)}>
                            <ui.icon className="size-4.5" />
                          </span>
                          <div className="min-w-0">
                            <p className="font-medium">{m.name}</p>
                            <p className="text-muted-foreground text-xs">{m.tagline}</p>
                          </div>
                          {m.core ? <Badge variant="secondary" className="ml-auto">Core</Badge> : <Badge variant="outline" className="ml-auto capitalize">{m.minPlan}+</Badge>}
                        </div>
                        <p className="text-muted-foreground text-sm">{m.description}</p>
                      </Card>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="use-cases" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <h2 className="text-center text-2xl font-semibold tracking-tight sm:text-3xl">Ready-made templates per use case</h2>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {USE_CASES.filter((u) => u.id !== "custom").map((u) => (
            <Card key={u.id} className="gap-3 p-5">
              <p className="font-semibold">{u.name}</p>
              <p className="text-muted-foreground text-sm">{u.description}</p>
              <div className="flex flex-wrap gap-1.5">
                {u.modules.map((id) => (
                  <Badge key={id} variant="secondary">{ModuleCatalog.get(id)?.name}</Badge>
                ))}
              </div>
            </Card>
          ))}
        </div>
      </section>

      <section id="pricing" className="bg-muted/40 border-y">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <h2 className="text-center text-2xl font-semibold tracking-tight sm:text-3xl">Simple per-student pricing</h2>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {PLANS.map((p) => {
              const included = ModuleCatalog.all().filter((m) => ModuleCatalog.planIncludes(p.id, m.id));
              return (
                <Card key={p.id} className={cn("gap-4 p-6", p.highlight && "border-primary ring-primary/20 ring-4")}>
                  <div className="flex items-center justify-between">
                    <p className="text-lg font-semibold">{p.name}</p>
                    {p.highlight && <Badge>Popular</Badge>}
                  </div>
                  <p>
                    <span className="text-3xl font-bold">₹{p.pricePerStudent}</span>
                    <span className="text-muted-foreground text-sm"> / student / month</span>
                  </p>
                  <p className="text-muted-foreground text-sm">{p.description}</p>
                  <ul className="space-y-1.5 text-sm">
                    {included.map((m) => (
                      <li key={m.id} className="flex items-center gap-2">
                        <Check className="text-success size-4" /> {m.name}
                      </li>
                    ))}
                  </ul>
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16 text-center sm:px-6">
        <ShieldCheck className="text-primary mx-auto size-8" />
        <h2 className="mt-3 text-2xl font-semibold tracking-tight">Built to grow from demo to production</h2>
        <p className="text-muted-foreground mx-auto mt-3 max-w-2xl text-sm sm:text-base">
          Clean architecture with repository & service layers: the demo stores data in localStorage, and switching to a REST API or a database is a
          configuration change — no UI rewrite.
        </p>
        <Button asChild size="lg" className="mt-6">
          <Link href="/login">
            Launch the demo <ArrowRight />
          </Link>
        </Button>
      </section>

      <footer className="text-muted-foreground border-t py-8 text-center text-xs">
        © {BRAND.name}. Demo build.
      </footer>
    </div>
  );
}
