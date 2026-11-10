# Campusly — Modular School & Learning Management SaaS

A multi-tenant LMS / school-management platform you can sell to schools and
institutions **module by module**. The platform owner onboards an institution,
picks a use-case template and plan, and toggles exactly the modules that
institution should get. Admins, teachers, students and parents then get a
role-aware, mobile-friendly workspace.

Built with **Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS v4 · shadcn/ui (Radix) · Recharts · Zod**.

> See [`docs/PLANNING.md`](docs/PLANNING.md) for the product research, module catalog, architecture and roadmap, and [`docs/TECHNICAL_REFERENCE.md`](docs/TECHNICAL_REFERENCE.md) for the full technical reference (roles, data model, APIs, security, and a blueprint for reusing the platform as an HRMS).

## Product demo

**Live demo:** https://campusly-lms.vercel.app → **Open demo** → pick a persona (no sign-up needed).

[![Campusly demo video](docs/demo/demo-preview.jpg)](docs/demo/Campusly-Demo-All-Roles.mp4)

- **Videos:** [all roles](docs/demo/Campusly-Demo-All-Roles.mp4) (6 min), or one role at a time: [school admin](docs/demo/Campusly-Demo-1-School-Admin.mp4), [teacher](docs/demo/Campusly-Demo-2-Teacher.mp4), [student](docs/demo/Campusly-Demo-3-Student.mp4), [parent](docs/demo/Campusly-Demo-4-Parent.mp4)
- **Usage guide (PDF):** [Campusly-Usage-Guide.pdf](docs/demo/Campusly-Usage-Guide.pdf), with click-by-click steps for every role, such as adding teachers and students, taking attendance and turning in homework

More details in [`docs/demo`](docs/demo/README.md).

## Quick start

```bash
npm install
npm run dev
```

Open http://localhost:3000 → **Open demo**. The built-in sample accounts use the password `demo123`. The Quick demo access personas also work on production deployments, because their data stays in the visitor's browser:

| Persona | Email |
|---|---|
| Platform owner | `super@campusly.app` |
| School admin (K-12, Enterprise) | `admin@greenwood.edu` |
| Teacher | `teacher@greenwood.edu` |
| Student | `student@greenwood.edu` |
| Parent | `parent@greenwood.edu` |
| Preschool admin (Growth) | `admin@littlesprouts.edu` |
| Coaching admin (Trial) | `admin@apex.edu` |

Sign in to the platform owner account using the main Login form (it is not shown as a Quick demo access card):

- Email: `super@campusly.app`
- Password: `demo123`

The **Quick demo access** accounts use a separate, namespaced browser `localStorage` store and start with a complete sample school. Changes remain available after sign-out and browser restarts; **account menu → Reset demo data** clears and restores this workspace. A platform admin can create a separate seven-day demo school backed by the configured server database. Its school admin can request a permanent account from **Settings & modules** before the demo expires. A pending request pauses expiry until the platform admin approves it or deletes the institution. **New institution** creates an active account without demo expiry.

Regular account sign-ins use the configured storage driver. The local driver stores data in `localStorage`; the API driver stores it in the server database.

## What's inside

**Platform console (`/platform`)**: MRR / adoption overview, regular institution
onboarding with use-case, plan, modules and an initial admin account, plus
one-field demo school creation with generated admin, teacher, student and parent
logins and seven-day expiry. Per-institution module toggles enforce plan
limits and dependencies, platform admins can approve permanent-account requests
or delete an institution with all its data, and platform owners can open workspaces.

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

## MongoDB setup

The server can persist all repository collections in MongoDB. Set these values in
`.env.local` (the file is ignored by Git):

```dotenv
NEXT_PUBLIC_DATA_DRIVER=api
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net/
MONGODB_DATABASE=campusly
# Optional, per application instance. Defaults: 100 connections and a 10s pool wait limit.
MONGODB_MAX_POOL_SIZE=100
MONGODB_WAIT_QUEUE_TIMEOUT_MS=10000
```

Tune the pool size against the number of application instances and the MongoDB
cluster's connection limit. The concurrency suite reports pool checkout waits
so staging measurements can guide these values.

Then run `npm run dev`. The app applies existing data migrations. The built-in
quick-access accounts seed their sample school in the browser only. To also seed
the shared database with those built-in sample accounts, explicitly set
`MONGODB_SEED_DEMO=true`.
The MongoDB connection remains on the server; the browser talks to the
authenticated `/api/v1` repository API. Development may use the in-memory
fallback, but production disables API access unless MongoDB, the API driver, and
the public HTTPS origin are configured.

Create a demo school from **Platform → New demo school** by entering its name.
The platform creates one login each for admin, teacher, student and parent,
shows their generated email addresses and shared temporary password, and seeds
sample classes, subjects, schedules, attendance, assignments, exams, fees,
announcements, messages, library records and portfolio work. These generated
school accounts use the configured server database and expire exactly seven
days after creation unless the school admin requests permanent access from
Settings before expiry. A pending request clears the expiry from the institution
and its linked records so MongoDB TTL cleanup preserves the data while the
platform admin reviews it. Approval makes the institution active and permanent.
Without a request, MongoDB TTL indexes and the local cleanup worker remove the
organization and its linked records after seven days. The platform admin can
also delete the institution and all its data at any time.
Public demo-school creation is development-only. In production, API requests use
an opaque, random server-side session stored in MongoDB and held in a short-lived
HttpOnly, Secure, SameSite cookie. Route handlers enforce tenant and role access,
passwords are stored with scrypt hashes, and legacy plaintext passwords are
upgraded after a successful sign-in. The platform-owner bootstrap route works
only while no platform owner exists and the temporary bootstrap credentials are
configured.

### Production configuration

Set these values in the production environment before building and deploying:

```dotenv
NEXT_PUBLIC_DATA_DRIVER=api
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net/
MONGODB_DATABASE=campusly
APP_ORIGIN=https://app.example.com
TEMPORARY_PASSWORD_ENCRYPTION_KEY=<random 32-byte key encoded as 64 hex characters>
BOOTSTRAP_ADMIN_EMAIL=owner@example.com
BOOTSTRAP_ADMIN_PASSWORD=<temporary password with at least 12 characters>
```

Call `POST /api/auth/bootstrap` once with the configured email, password, and
`Origin: https://app.example.com`. The route creates the initial platform owner
and signs that browser in. The configured password is temporary; the platform
owner must change it within 3 days. Remove `BOOTSTRAP_ADMIN_EMAIL` and
`BOOTSTRAP_ADMIN_PASSWORD` from deployment secrets after setup. Do not set
`MONGODB_SEED_DEMO=true` in production. Use a dedicated MongoDB database user
with access only to this application's database, enable automated backups, and
serve the site only over HTTPS. The trusted reverse proxy must overwrite client
supplied forwarding headers before passing requests to Next.js. The app uses
those headers for sign-in rate limits; production sign-in and bootstrap requests
without a trusted client address fail temporarily with HTTP 503. `APP_ORIGIN`
must be the exact HTTPS origin, without a trailing slash or path.
Keep `TEMPORARY_PASSWORD_ENCRYPTION_KEY` stable; it encrypts temporary passwords
that institution admins can retrieve until users change them. For a platform
owner password recovery, the owner submits a reset request from the login page.
Then configure a new temporary value for `BOOTSTRAP_ADMIN_PASSWORD` and submit
`POST /api/auth/bootstrap` again with the owner email and that value. The route
issues a replacement only when the reset request exists. Remove both bootstrap
values after issuing it and share the configured password with the owner.

Before launch, replace any development or demo accounts in the production
database and provision unique passwords of at least 12 characters. The known
`demo123` fixture password is rejected in production, even if a copied demo
database contains it. Confirm that every tenant has an active administrator,
and test restoring a database backup in a separate environment.

## Storage drivers

Switch the driver with an env var — no service or UI changes:

```bash
NEXT_PUBLIC_DATA_DRIVER=api npm run dev   # all reads/writes go through /api/v1
```

The MongoDB repository factory implements the same `RepositoryFactory` used by
the other storage drivers, so services, hooks and pages stay the same.

Production MongoDB must run as a replica set or sharded cluster because the
application uses multi-document transactions for marks, correction reviews,
and library loans. Assignment submissions use a single-document natural-key
upsert. The first request touching a
collection creates its indexes, including unique business-key indexes. Before
deploying this change against an existing database, check and resolve duplicate
exam/student results, assignment/student submissions, pending corrections,
class/day attendance registers, and subject catalog codes; MongoDB will refuse
to build a unique index while duplicates exist.

In-app notifications are MongoDB records written in the same transaction as
result corrections. If email, SMS, or push delivery is added, persist an outbox
record in that transaction and let a worker deliver it after commit.

## Concurrency checks

The MongoDB concurrency suite is opt-in and creates a unique temporary database
under the configured test database prefix, then drops that temporary database.
Use a dedicated staging/test cluster and a database user allowed to create and
drop databases. Set `MONGODB_TEST_URI` and `MONGODB_TEST_DATABASE` (the
database prefix must include `test` or `staging`, and differ from
`MONGODB_DATABASE`) and run:

```bash
npm run test:concurrency
```

The suite races payments, the last available book copy, submissions, mark
sheets, and correction approvals. It reports request latency percentiles and
MongoDB connection-pool checkout waits, and checks the submission query plan
uses its natural-key index. The normal unit suite skips these staging checks
when the dedicated variables are absent.

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript check |
| `npm test` | Run the service-layer test suite (Vitest) |
