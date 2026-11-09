# Campusly — Modular School & Learning Management SaaS

A multi-tenant LMS / school-management platform you can sell to schools and
institutions **module by module**. The platform owner onboards an institution,
picks a use-case template and plan, and toggles exactly the modules that
institution should get. Admins, teachers, students and parents then get a
role-aware, mobile-friendly workspace.

Built with **Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS v4 · shadcn/ui (Radix) · Recharts · Zod**.

> See [`docs/PLANNING.md`](docs/PLANNING.md) for the product research, module catalog, architecture and roadmap.

## Quick start

```bash
npm install
npm run dev
```

Open http://localhost:3000 → **Open demo**. All demo accounts use the password `demo123`:

| Persona | Email |
|---|---|
| Platform owner | `super@campusly.app` |
| School admin (K-12, Enterprise) | `admin@greenwood.edu` |
| Teacher | `teacher@greenwood.edu` |
| Student | `student@greenwood.edu` |
| Parent | `parent@greenwood.edu` |
| Preschool admin (Growth) | `admin@littlesprouts.edu` |
| Coaching admin (Trial) | `admin@apex.edu` |

Data is stored in your browser's `localStorage`. Use **account menu → Reset demo data** to start fresh.

## What's inside

**Platform console (`/platform`)**: MRR / adoption overview, onboarding wizard
(institution → plan & modules → admin), per-institution module toggles with
dependency + plan enforcement, status (active / trial / suspended), "Open
workspace" impersonation.

**Institution workspace (`/app`)** with 16 modules:
Dashboard · People · Classes · Attendance · Timetable · Curriculum Planner ·
Assignments · Gradebook · Exams & Report Cards · Portfolio & Journal ·
Announcements · Messages · Fees & Billing · Library · Admissions · Reports.
Disabled modules disappear from navigation and their routes show a locked screen.

**Mobile-first**: bottom tab bar + drawer below `lg`, tables become cards on
phones, one-handed attendance marking, day-by-day timetable, PWA manifest.

## Architecture (swap storage without touching the UI)

```
src/
  core/                     framework-agnostic domain (no React)
    domain/                 types & errors
    modules/catalog.ts      module catalog, plans, use-case templates
    infrastructure/         KeyValueStore (localStorage / memory), EventBus, ids, dates
    repositories/           IRepository + KeyValueRepository + HttpRepository
    services/               CrudService → TenantCrudService → domain services
    seed/                   deterministic demo data
    container.ts            composition root: picks the storage driver
  server/data-source.ts     server-side repositories for the REST API
  app/api/v1/…              REST route handlers used by the "api" driver
  providers/, hooks/        React bindings (useLiveQuery, useScope, useAction)
  components/ui             shadcn/ui primitives
  app/                      routes: /, /login, /platform/*, /app/*
```

Switch the driver with an env var — no code changes:

```bash
NEXT_PUBLIC_DATA_DRIVER=api npm run dev   # all reads/writes go through /api/v1
```

To use a real database, implement `RepositoryFactory` (e.g. with Prisma) and
return it from `src/server/data-source.ts`. Services, hooks and pages stay the same.

> ⚠️ The demo keeps auth and passwords on the client and the demo REST API has
> no authentication (it is opt-in via env). Move auth server-side before
> production — see Phase 2 in the planning doc.

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript check |
| `npm test` | Run the service-layer test suite (Vitest) |
