# Campusly technical reference

This document describes how Campusly is built: its roles, modules, data model,
APIs, security model, storage layer and frontend. It is written so that it can
also serve as the starting point for a PRD for a different multi-tenant SaaS
product. **Section 13 maps every part of Campusly to a Human Resource
Management System (HRMS)** and lists what an HRMS PRD needs to add.

| | |
|---|---|
| Product | Campusly: modular, multi-tenant school management and learning platform |
| Live demo | https://campusly-lms.vercel.app (Open demo, then pick a persona) |
| Repository | `Ashish240399/learning-management-system-saas`, production branch `main` |
| Related docs | [`README.md`](../README.md) (setup), [`docs/PLANNING.md`](PLANNING.md) (product research and roadmap), [`docs/demo`](demo/README.md) (videos and usage guide) |
| Code facts as of | 10 November 2026 |

## Contents

1. [Product summary](#1-product-summary)
2. [Tech stack](#2-tech-stack)
3. [Repository layout](#3-repository-layout)
4. [Architecture](#4-architecture)
5. [Multi-tenancy and SaaS packaging](#5-multi-tenancy-and-saas-packaging)
6. [Roles and permissions](#6-roles-and-permissions)
7. [Data model](#7-data-model)
8. [Business rules and workflows](#8-business-rules-and-workflows)
9. [API reference](#9-api-reference)
10. [Security](#10-security)
11. [Persistence and data integrity](#11-persistence-and-data-integrity)
12. [Frontend](#12-frontend)
13. [Blueprint for an HRMS](#13-blueprint-for-an-hrms)
14. [Configuration, deployment and testing](#14-configuration-deployment-and-testing)
15. [Known limitations](#15-known-limitations)

---

## 1. Product summary

Campusly is sold to institutions **module by module**. A single deployment
serves many institutions (tenants). The **platform owner** creates an
institution, picks a use-case template (K-12, preschool, coaching, college or
custom) and a plan (Starter, Growth, Enterprise), and switches individual
modules on or off. People inside the institution (admins, teachers, students
and parents) then get a role-aware, mobile-friendly workspace that only shows
the modules their institution bought and their role may use.

Three ideas carry the whole design and are directly reusable for an HRMS:

1. **Row-level multi-tenancy.** Every tenant-owned record carries `institutionId`, and every read and write is scoped to it.
2. **A module catalog.** Navigation, permissions, plan gating and the data API are all derived from one declarative list of modules.
3. **Role-based and record-based access on the server.** Roles decide which collections a user can touch, and per-role scoping decides which records (for example, "only my children's results").

## 2. Tech stack

| Layer | Technology | Notes |
|---|---|---|
| Framework | **Next.js 16.4** (App Router, Turbopack) | Cache Components and Partial Prefetching enabled in `next.config.ts` |
| UI runtime | **React 19.3** | Client components for interactive pages |
| Language | **TypeScript 5** (strict) | Shared types between client and server |
| Styling | **Tailwind CSS v4**, `tw-animate-css` | Design tokens in `src/app/globals.css` |
| Components | **shadcn/ui** pattern on **Radix UI** primitives | 22 primitives in `src/components/ui` |
| Icons | `lucide-react` | Module icons mapped in `src/config/module-ui.ts` |
| Charts | **Recharts 3** | Wrapped in `src/components/shared/charts.tsx` |
| Theming | `next-themes` | Light and dark mode |
| Toasts | `sonner` | |
| Validation | **Zod 4** | Service schemas and API input schemas |
| Dates | `date-fns 4` | Helpers in `src/core/infrastructure/dates.ts` |
| Database | **MongoDB** (official driver 7.x) | Atlas in production; optional in development |
| Auth | Custom, server-side sessions | scrypt password hashing, opaque session tokens, HttpOnly cookie |
| Tests | **Vitest 3** | Unit tests plus an opt-in MongoDB concurrency integration suite |
| Lint | ESLint 9 with `eslint-config-next` | |
| Hosting | **Vercel** (Node.js runtime, Fluid Compute) | Production at `campusly-lms.vercel.app` |

No ORM, no external auth provider and no CSS-in-JS. Server code is guarded with
the `server-only` package so it can never be bundled into the browser.

## 3. Repository layout

```
src/
├── app/                      Next.js App Router
│   ├── page.tsx              Marketing landing page
│   ├── login/                Sign-in, quick demo personas, password reset request
│   ├── platform/             Platform owner console (overview, institutions, modules & plans)
│   ├── app/                  Institution workspace, one folder per module
│   │   ├── people/ classes/ attendance/ timetable/ curriculum/ assignments/
│   │   ├── gradebook/ exams/ portfolio/ announcements/ messages/ fees/
│   │   └── library/ admissions/ reports/ settings/ profile/
│   └── api/                  Route handlers (see section 9)
├── components/
│   ├── ui/                   Radix-based primitives (button, dialog, sheet, select, table…)
│   ├── shared/               App-level building blocks (data list, form dialog, stat card, charts…)
│   ├── layout/               Shells: workspace shell, platform shell, theme toggle
│   ├── platform/             Institution creation and detail screens
│   └── workspace/            Cross-module widgets (attendance module, notification bell, subjects)
├── config/                   Branding and per-module UI metadata (icon, route, colour)
├── core/                     Framework-free domain layer (runs in browser and server)
│   ├── domain/               types.ts (all entities), errors.ts
│   ├── modules/              catalog.ts (modules, plans, use-case templates)
│   ├── repositories/         IRepository contract, key-value driver, HTTP driver
│   ├── services/             Business logic, one service per aggregate
│   ├── infrastructure/       Event bus, key-value stores, ids, dates
│   ├── seed/                 Demo seeder and data migrations
│   └── container.ts          Composition root (wires drivers into services)
├── hooks/                    useLiveQuery, useScope, usePaginatedList, useAction
├── providers/                AppProvider (session, active container, permissions)
└── server/                   Server-only: auth, API authorisation, MongoDB, rate limits
```

## 4. Architecture

### 4.1 Layers

```mermaid
flowchart TB
  UI["Pages and components<br/>(src/app, src/components)"] --> Hooks["Hooks<br/>useLiveQuery · useScope · useAction"]
  Hooks --> Container["ServiceContainer<br/>(composition root)"]
  Container --> Services["Domain services<br/>(validation, business rules, events)"]
  Services --> Repo["IRepository&lt;T&gt; contract"]
  Repo --> KV["KeyValueRepository<br/>(browser localStorage / memory)"]
  Repo --> HTTP["HttpRepository<br/>(calls /api/v1)"]
  HTTP --> API["Route handlers<br/>(src/app/api)"]
  API --> Authz["Server authorisation<br/>(auth-security, api-security)"]
  Authz --> Mongo["MongoRepository<br/>(MongoDB)"]
  Services -. emit .-> Bus["EventBus"]
  Bus -. re-render .-> Hooks
```

- **Domain types** (`core/domain/types.ts`) are persistence-agnostic. Every record has `id`, `createdAt`, `updatedAt`; tenant-owned records also have `institutionId`.
- **Repositories** implement one contract (`IRepository<T>`): `findAll`, `findById`, `findOne`, `count`, `create`, `createMany`, `update`, `delete`, `deleteWhere`, plus optional atomic operations `updateIf` (compare-and-set), `increment`, `upsertBy` and `bulkUpsertBy`. Queries are deliberately limited to equality filters (an array value means "IN"), ordering, limit and offset, so the same query works on MongoDB, SQL or a REST query string.
- **Services** (`core/services`) hold all business rules. `CrudService<T>` adds Zod validation and change events; `TenantCrudService<T>` additionally scopes every read to the active tenant and stamps every write with it, so a module cannot leak data between tenants even if a page passes the wrong filter.
- **ServiceContainer** (`core/container.ts`) is the only place that knows which storage driver is in use. Swapping storage is a one-line change.
- **EventBus** is a tiny pub/sub. Services emit `{collection, type, id}` after every write; `useLiveQuery` re-runs affected queries, so every screen updates live without a state library.

### 4.2 Storage drivers

| Driver | Where data lives | Used for |
|---|---|---|
| `api` | MongoDB, through `/api/v1` and action endpoints | **Production.** Always selected when `NODE_ENV=production` |
| `local` | Browser `localStorage` | Local development without a database |
| `memory` | In-memory map | Tests |
| Quick demo | A separate, namespaced `localStorage` store | The public demo personas. Isolated from the real database in every environment |

The server has its own composition root (`server/data-source.ts`). It uses
`MongoRepositoryFactory` when `MONGODB_URI` is set and falls back to an
in-memory store otherwise.

### 4.3 Request flow (production)

1. A page calls a service method, for example `services.fees.recordPayment(id, amount)`.
2. Simple CRUD goes through `HttpRepository` to `GET/POST/PATCH/DELETE /api/v1/{collection}`. Multi-record business operations go to an action endpoint (`/api/operations`, `/api/assessment/results`) so they can run in one transaction.
3. The route handler checks the request origin, loads the session from the cookie (`getAuthContext`), verifies the module is enabled and the role is allowed, validates the body with Zod, applies record-level scoping, and writes through `MongoRepository`.
4. The service emits a change event and the UI refreshes.

## 5. Multi-tenancy and SaaS packaging

### 5.1 Tenant model

- The tenant is an **Institution** (`institutions` collection). All other collections except `users` and `institutions` are tenant-owned.
- Users belong to one institution through `institutionId`. Only the platform owner (`super_admin`) has no institution, and a unique partial index allows exactly one platform owner.
- Isolation is enforced twice: in `TenantCrudService` (client and server services) and in the server API layer, which overwrites `institutionId` from the session and never trusts it from the request body.
- Deleting an institution cascades through every tenant collection (`deleteInstitution` / `deleteWithData`).
- Institution status is `active`, `trial` or `suspended`. Sessions of users in an inaccessible institution are rejected.

### 5.2 Module catalog (`core/modules/catalog.ts`)

Each module is declared once:

```ts
{ id, name, tagline, description, category, roles, core?, requires?, minPlan, features }
```

| Module | Category | Roles that can open it | Requires | Min. plan |
|---|---|---|---|---|
| Dashboard | core (always on) | admin, teacher, student, parent | | Starter |
| People | core (always on) | admin, teacher | | Starter |
| Classes | core (always on) | admin, teacher | | Starter |
| Attendance | administration | all | Classes | Starter |
| Timetable | administration | all | Classes | Starter |
| Curriculum Planner | planning | admin, teacher | Classes | Growth |
| Assignments | teaching | all | Classes | Starter |
| Gradebook | assessment | all | Assignments | Growth |
| Exams & Report Cards | assessment | all | Classes | Growth |
| Portfolio & Journal | teaching | all | | Growth |
| Announcements | communication | all | | Starter |
| Messages | communication | all | | Growth |
| Fees & Billing | administration | admin, parent, student | | Growth |
| Library | administration | all | | Enterprise |
| Admissions | administration | admin | | Enterprise |
| Reports & Analytics | insights | admin | | Enterprise |

`ModuleCatalog` provides pure helpers: `resolve` (adds core modules and
transitive requirements), `toggle` (enabling pulls in requirements, disabling
cascades to dependents), `dependents`, `planIncludes` and `minimumPlanFor`.

Everything else derives from this list:
- **Navigation:** the workspace shell shows only modules where `canAccess(id)` is true (enabled for the institution and allowed for the role).
- **API access:** each collection maps to a module (`MODULE_FOR_COLLECTION`), and the API refuses requests for collections whose module is disabled or not allowed for the role.
- **Plan gating:** the module picker locks modules above the institution's plan.

### 5.3 Plans and templates

| Plan | Price per student per month | Seat limit |
|---|---|---|
| Starter | ₹49 | 300 |
| Growth | ₹99 | 1,500 |
| Enterprise | ₹149 | 10,000 |

Use-case templates (K-12, Preschool, Coaching, College, Custom) preselect a
module set and a recommended plan when an institution is created.

### 5.4 Demo organisations

The platform owner can create a **seven-day demo institution** backed by the
real database. It is deleted automatically (MongoDB TTL index on
`demoExpiresAt`, plus a cleanup sweep). Its admin can request conversion to a
permanent account, which pauses expiry until the platform owner decides.

## 6. Roles and permissions

### 6.1 Roles

| Role | Scope | Typical user | Lands on |
|---|---|---|---|
| `super_admin` | Platform | Platform owner | `/platform` |
| `admin` | One institution | Principal, office staff | `/app` |
| `teacher` | Own classes and subjects | Teacher | `/app` |
| `student` | Own records | Student | `/app` |
| `parent` | Linked children's records | Parent or guardian | `/app` |

Parents are linked to students through `User.childIds` (up to 10 children).
Teachers are linked to classes through `SchoolClass.homeroomTeacherId` and to
subjects through `Subject.teacherId`.

### 6.2 Three layers of authorisation (server, `server/api-security.ts`)

1. **Collection access.** `roleCanRead` / `roleCanWrite` combine the module's allowed roles with explicit lists:
   - Write: classes, subject catalogue, subjects, timetable, invoices, books, loans, admissions are **admin only**. Attendance, units, assignments, exams, exam results and mark corrections are **admin and teacher**. Submissions add **student**. Portfolio, messages and notifications allow **all four roles**.
   - Read: mark corrections and mark history are **admin and teacher** only; admissions is **admin** only.
   - The platform owner (when not impersonating) can only read and write `institutions` and `users`.
2. **Record scoping.** Before any query runs, a per-role `where` clause is merged in:
   - Teacher: only their classes, subjects, the assignments and exams of those subjects, and the students in those classes.
   - Student: only their own submissions, results, attendance, loans and portfolio.
   - Parent: the same, for their linked children only; portfolio posts only when `visibleToFamily` is true.
   - Everyone: only their own notifications; only messages they sent or received; announcements filtered by audience; students and parents see only published assignments.
3. **Field-level redaction and writable fields.** Students and parents receive only basic fields of other users (no email or phone). Teachers see contact details only for parents. `writableFields` restricts which fields each role may set; system fields (`id`, `institutionId`, `createdBy`, `gradedBy`, timestamps) are stamped by the server.

### 6.3 Impersonation

The platform owner can **sign in as an institution admin** for support
(`POST /api/auth/impersonate`) and return (`/api/auth/stop-impersonating`). The
session records both identities; it is invalidated if either password changes.

### 6.4 Account lifecycle

1. Platform owner creates an institution and its first admin with a **temporary password**.
2. The admin adds staff, students and parents. Each gets a generated temporary password, shown once in a dialog.
3. On first sign-in the user must choose a permanent password. Temporary passwords **expire after 3 days**.
4. Admins can view a pending temporary password again until it is changed (stored AES-GCM encrypted, rate limited).
5. Forgotten passwords: the user submits a reset request; the admin issues a new temporary password and hands it over in person.
6. The very first platform owner is created once through `POST /api/auth/bootstrap` with credentials from environment variables.

## 7. Data model

22 collections. Shared fields (`id`, `createdAt`, `updatedAt`, and
`institutionId` for tenant records) are omitted below.

| Collection | Entity | Key fields |
|---|---|---|
| `institutions` | Institution (tenant) | name, slug (unique), type, plan, status, enabledModules[], contactEmail, academicYear, seatLimit, trialEndsAt, demoExpiresAt |
| `users` | User (all roles) | name, email (unique), role, status, passwordHash, authVersion, mustChangePassword, temporaryPasswordExpiresAt; student: classId, rollNo, admissionNo, dateOfBirth, gender; parent: childIds[]; teacher: designation |
| `classes` | Section | name, section, grade, homeroomTeacherId, room, capacity |
| `subjectCatalog` | Master subject list | name, code (unique per tenant), colour |
| `subjects` | Subject taught in a section | classId, catalogId, teacherId, weeklyPeriods, archived |
| `attendance` | One register per class per day | classId, date (unique per class), entries {studentId: present/absent/late/excused}, markedBy |
| `timetable` | Period slot | classId, day (1–6), period, subjectId, room |
| `units` | Curriculum unit plan | subjectId, title, framework, objectives[], inquiryQuestions[], startDate, durationWeeks, status |
| `assignments` | Assignment | subjectId, classId, type, dueDate, maxPoints, status (draft/published/closed) |
| `submissions` | Student submission | assignmentId, studentId (unique pair), content, status, score, feedback, gradedBy |
| `exams` | Exam | name, term, classId, subjectId, date, maxMarks, status (scheduled/completed/published), editUnlocked |
| `examResults` | Mark | examId, studentId (unique pair), marks, remarks |
| `markCorrections` | Correction request | examId, studentId, oldMarks, newMarks, reason, status, requestedBy, reviewedBy |
| `markHistory` | Audit log of mark changes | examId, studentId, oldMarks, newMarks, reason, changedBy, source |
| `notifications` | In-app notification | userId, title, body, link, kind, read |
| `portfolio` | Learning journal post | studentId, authorId, kind, tags[], visibleToFamily, likes |
| `announcements` | Notice | title, body, audience, classId, pinned, publishedAt |
| `messages` | Direct message | threadId, fromId, toId, body, read |
| `invoices` | Fee invoice | studentId, category, amount, paidAmount, dueDate, status (unpaid/partial/paid/overdue) |
| `books` | Library title | title, author, isbn, totalCopies, availableCopies |
| `loans` | Book loan | bookId, borrowerId, issuedAt, dueAt, returnedAt |
| `admissions` | Admissions lead | studentName, gradeApplying, guardianName, source, stage (enquiry → enrolled/rejected) |

Server-only collections: `sessions` (hashed tokens, TTL) and `auth_rate_limits` (TTL).

```mermaid
erDiagram
  INSTITUTION ||--o{ USER : has
  INSTITUTION ||--o{ CLASS : has
  CLASS ||--o{ SUBJECT : offers
  SUBJECT_CATALOG ||--o{ SUBJECT : "defines"
  USER ||--o{ SUBJECT : "teaches (teacherId)"
  CLASS ||--o{ USER : "enrols (student.classId)"
  USER }o--o{ USER : "parent.childIds"
  CLASS ||--o{ ATTENDANCE : "daily register"
  CLASS ||--o{ TIMETABLE_SLOT : schedules
  SUBJECT ||--o{ ASSIGNMENT : sets
  ASSIGNMENT ||--o{ SUBMISSION : receives
  SUBJECT ||--o{ EXAM : examines
  EXAM ||--o{ EXAM_RESULT : records
  EXAM ||--o{ MARK_CORRECTION : "requests"
  EXAM ||--o{ MARK_CHANGE : "audit log"
  USER ||--o{ INVOICE : billed
  BOOK ||--o{ LOAN : lends
  USER ||--o{ NOTIFICATION : receives
```

## 8. Business rules and workflows

| Area | Rule | Where |
|---|---|---|
| Attendance | One register per class per day; saving again upserts it. "All present" then change exceptions. Attendance % per student and a 14-day trend | `AttendanceService.mark`, unique index |
| Timetable | A teacher can never be timetabled in two classes in the same day and period; assigning a teacher to a subject is checked against all their slots | `SchedulingService` |
| Subjects | A school-wide master list; a subject can be added to many sections at once. Removing a subject shows its impact (timetable slots, assignments, exams, results) and offers **archive** (keep history) or delete | `SubjectManagementService` |
| Assignments | Draft, published, closed. Students submit once per assignment (unique pair); teachers grade with score and feedback; gradebook averages are computed, not stored | `AssignmentService`, `GradebookService` |
| Exam results | Teachers enter marks, then results are **published and locked**. A locked mark can only change through a **correction request** that an admin approves or rejects, or through a temporary admin unlock. Every post-publication change is written to `markHistory`; families and admins are notified | `ResultControlService` |
| Report cards | A report card appears once every subject exam in a series is published, locked and has saved marks | `/api/assessment/report-cards` |
| Fees | Invoices for one student or a whole class; partial payments update `paidAmount` and status with compare-and-set updates; overdue tracking and collection statistics | `FeeService` |
| Library | Issue and return adjust available copies with compare-and-set updates, so two librarians cannot lend the last copy twice; overdue tracking; a title with any loan history cannot be removed | `LibraryService` |
| Admissions | Pipeline stages enquiry → applied → assessment → offered → enrolled / rejected, with lead source | `AdmissionService` |
| Announcements | Audience everyone / teachers / students / parents, optional class, pinning | `AnnouncementService` |
| Messages | 1:1 threads, unread counts, mark thread read | `MessageService` |
| Reports | Headcount, attendance trend, performance by subject, fee collection, admissions funnel (only for enabled modules) | `ReportService` |
| Platform | Institution metrics (count, active and trial, monthly recurring revenue estimated as students × plan price for active institutions) | `PlatformService` |

## 9. API reference

All endpoints are Next.js route handlers under `src/app/api`. JSON in and out.
Errors use one shape: `{ "error": "message", "code": "VALIDATION" | "NOT_FOUND" | "FORBIDDEN" | "AUTH" | "CONFLICT" | "INTERNAL" }`
with status 422, 404, 403, 401, 409 or 500. Request bodies are capped at 1 MB.

### 9.1 Authentication

| Method and path | Purpose |
|---|---|
| `POST /api/auth/login` | Email and password sign-in; sets the session cookie |
| `POST /api/auth/logout` | Ends the session |
| `GET /api/auth/session` | Current user, institution and impersonator (or `null`) |
| `POST /api/auth/password` | Change password (also completes temporary-password setup) |
| `POST /api/auth/password-reset-request` | Record a reset request (always answers the same, to avoid account discovery) |
| `GET, POST /api/auth/admin/temporary-password` | Admin views or issues a temporary password for a user |
| `POST /api/auth/impersonate`, `POST /api/auth/stop-impersonating` | Platform owner support sign-in |
| `POST /api/auth/bootstrap` | One-time creation of the platform owner |

### 9.2 Generic collection API

| Method and path | Purpose |
|---|---|
| `GET /api/v1/{collection}` | List with `q` (JSON query: where, orderBy, limit, offset); with `page` and `pageSize` it returns `{items, page, pageSize, total, totalPages}`; default limit 10 |
| `POST /api/v1/{collection}` | Create |
| `DELETE /api/v1/{collection}` | Delete matching records (scoped) |
| `GET, PATCH, DELETE /api/v1/{collection}/{id}` | Read, update, delete one record |

Every call goes through the three authorisation layers in section 6.2, and each
collection has a Zod schema in `api-security.ts`.

### 9.3 Action endpoints (multi-record, transactional)

| Endpoint | Actions |
|---|---|
| `POST /api/operations` | `markAttendance`, `submitAssignment`, `setAssignmentStatus`, `removeAssignment`, `recordPayment`, `issueBook`, `returnLoan`, `removeBook`, `likePortfolioPost` |
| `POST /api/assessment/results` | `saveMarks`, `publish`, `lock`, `unlock`, `requestCorrection`, `reviewCorrection`, `removeExam` |
| `GET /api/assessment/report-cards` | Exam series and report cards for a class |
| `POST /api/demo-organizations`, `PATCH /api/demo-organizations/{id}` | Create a demo institution; request conversion to permanent |
| `DELETE /api/platform/institutions/{id}` | Delete an institution and all its data |

## 10. Security

| Control | Implementation |
|---|---|
| Password storage | scrypt (N = 2¹⁷, r = 8, p = 1, 64-byte key) with per-user salt; legacy plaintext demo passwords are upgraded on first sign-in; the well-known demo password is always rejected in production |
| Sessions | 32-byte random token in an **HttpOnly, Secure, SameSite** cookie (`campusly_session`); only a SHA-256 digest is stored, in MongoDB with a TTL index; **8-hour** lifetime |
| Session invalidation | `authVersion` on the user increments on every password change, invalidating all sessions; sessions are also rejected if the user is inactive, the temporary password expired, or the institution is inaccessible |
| Temporary passwords | Expire after 3 days; stored AES-256-GCM encrypted with `TEMPORARY_PASSWORD_ENCRYPTION_KEY` so admins can re-display them |
| CSRF / origin | Every state-changing request must carry an `Origin` that matches `APP_ORIGIN` or this project's Vercel deployment URLs |
| Rate limits (MongoDB-backed) | Sign-in: 10 per email and 100 per IP per 15 min. Password reset requests: 4 per email and IP, 20 per IP per hour. Password change: 5 per hour. Temporary passwords: admin 20 per hour, per target 5 per hour, reads 60 per hour. Bootstrap: 5 per hour |
| Input validation | Zod schemas for every collection; query filters limited to scalars and short arrays; 1 MB body cap |
| Tenant isolation | `institutionId` always taken from the session; per-role record scoping; field redaction |
| HTTP headers | `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, strict `Referrer-Policy`, `Permissions-Policy`, HSTS in production |
| Secrets | Only in environment variables; server modules marked `server-only` |

## 11. Persistence and data integrity

- **MongoDB**, one collection per entity, documents keyed by an application `id` (unique index).
- **Indexes** on every tenant query path, plus **uniqueness guarantees**: one email per user, one platform owner, one institution slug, one subject code per tenant, one attendance register per class and day, one submission per student and assignment, one result per student and exam.
- **Atomic operations**: compare-and-set updates (`updateIf`) for library copies, payments, assignment status and result locking; upserts (`upsertBy`, `bulkUpsertBy`) for attendance registers and marks. The contract also defines `increment` for atomic counters.
- **Transactions**: multi-record actions run inside a MongoDB transaction when the repository supports it (`withRepositoryTransaction`).
- **TTL cleanup**: sessions, rate-limit buckets and demo institutions expire automatically.
- **Connection pooling**: `MONGODB_MAX_POOL_SIZE` (default 100) and `MONGODB_WAIT_QUEUE_TIMEOUT_MS` (default 10 s) per instance.
- **Concurrency suite**: `npm run test:concurrency` runs parallel writes against a disposable database to prove the uniqueness and atomicity guarantees.

## 12. Frontend

- **Routing.** `/` (landing), `/login`, `/platform/*` (platform owner), `/app/*` (institution workspace, one route per module), `/app/people/[id]`, `/platform/institutions/[id]`.
- **Shells.** `WorkspaceShell` builds the sidebar from the module catalog, grouped by category, with a bottom tab bar on phones ordered by role (`TAB_PRIORITY`). `PlatformShell` serves the platform console.
- **State.** `AppProvider` holds the active `ServiceContainer`, the session and `canAccess(moduleId)`. Pages read data with `useLiveQuery(fn, deps)`, which re-runs when the event bus reports a change to a relevant collection. `useScope` gives each page role-aware lookups (my classes, my students, people by id). `usePaginatedList` pages large lists through the API. `useAction` wraps mutations with pending state and toasts.
- **Shared building blocks.** Page header, toolbar, data list with pagination, form dialog, confirm button, stat card, status badge, empty state, charts.
- **Design.** Mobile-first, light and dark themes, Radix accessibility primitives, drawers (sheets) for long forms with a fixed header, a single scroll area and pinned action buttons.

## 13. Blueprint for an HRMS

Campusly's foundation (multi-tenancy, module catalog, plans, role and record
scoping, temporary-password onboarding, audit-logged approvals, transactional
actions) is domain-neutral. An HRMS can reuse it and replace the school domain.

### 13.1 Concept mapping

| Campusly concept | HRMS equivalent | Notes |
|---|---|---|
| Institution (tenant) | **Company / organisation** | Same row-level tenancy; add legal entities and locations inside a company |
| Platform owner (`super_admin`) | **Platform owner** (SaaS vendor) | Same, including impersonation for support |
| Admin | **HR admin** | Full access within the company |
| Teacher | **Manager / team lead** | Scoped to their reports, as teachers are scoped to their classes |
| Student | **Employee** | Self-service, scoped to own records |
| Parent (linked to children) | **Optional:** reporting-line viewer, or drop | The parent → child link is the pattern for "manager → direct reports" or "HR business partner → assigned employees" |
| Class / section | **Department / team** | `homeroomTeacherId` → department head |
| Subject catalogue (master list) | **Job titles / designations / skills catalogue** | Same master-list + per-team assignment pattern |
| Student enrolment (`classId`) | Employee's department and team | |
| `childIds` (parent links) | `reportsTo` / direct reports | Prefer a `managerId` on the employee for a tree |
| Use-case templates (K-12, preschool…) | **Company templates** (startup, enterprise, manufacturing, retail with shifts) | Preselect modules |
| Plans priced per student | **Plans priced per employee** | Same seat-limit and plan-gating code |

### 13.2 Module mapping

| Campusly module | HRMS module | What to reuse | What to change or add |
|---|---|---|---|
| People | **Employee directory / Core HR** | Directory, profiles, add user with temporary password, status | Employment details: employee ID, joining date, employment type, department, manager, location, compensation, documents, emergency contacts, bank details (encrypted) |
| Classes | **Departments & teams** | Sections, head, capacity | Org chart, cost centres, locations |
| Attendance | **Attendance** | Daily register, one record per day, present/absent/late/excused, trends | Per-employee check-in/out times, geo or IP check-in, regularisation requests, overtime |
| Timetable + clash detection | **Shift scheduling / rosters** | Period grid, "never double-book a teacher" rule | Shift templates, weekly offs, rotation, swap requests |
| — (new) | **Leave management** | Approval workflow from mark corrections (request → approve/reject → audit) | Leave types, balances, accrual, carry-forward, holiday calendar, half days, approval chains |
| Fees & Billing | **Payroll** (or expenses) | Invoices with partial payments, overdue tracking, collection stats | Salary structures, components, payslips, statutory deductions (India: PF, ESI, PT, TDS), payroll runs with lock and approval, bank export |
| Fees & Billing (alternative) | **Expense claims & reimbursements** | Same invoice and payment model | Receipts upload, categories, approval chain, policy limits |
| Exams + result locking + corrections + mark history | **Performance reviews** | Review cycles, entering ratings, **publish and lock**, correction requests, full audit trail, notifications | Goals/OKRs, self and manager review, 360 feedback, calibration |
| Curriculum Planner | **Learning & development** | Unit plans with objectives and status workflow | Courses, enrolment, completion tracking, certifications |
| Assignments + submissions | **Tasks / onboarding & offboarding checklists / training assignments** | Assign work, submit, review with feedback | Checklist templates triggered by joining or exit |
| Gradebook | **Skills / competency matrix** | Auto-computed roll-ups per person and category | |
| Portfolio & Journal | **Recognition & kudos** | Posts, likes, tags, visibility control | Badges, peer recognition |
| Admissions (pipeline) | **Recruitment / ATS** | Pipeline stages, lead source, kanban and list views | Job openings, candidates, interviews, scorecards, offers, convert hire to employee |
| Library (copies, issue/return, overdue) | **Asset management** | Inventory with copies, issue and return, overdue tracking | Asset types, serial numbers, assignment to employee, return on exit |
| Announcements | **Company announcements** | Audience targeting, pinning | Target by department or location; acknowledgements for policies |
| Messages | **Manager ↔ employee messaging** | 1:1 threads, unread counts | |
| Notifications | **Notifications** | As is | Email and push channels |
| Reports & Analytics | **HR analytics** | Cross-module dashboards | Headcount, attrition, hiring funnel, leave liability, payroll cost, attendance |
| Settings & modules | **Company settings** | As is | Policies, work week, holidays, payroll calendar |

### 13.3 Suggested HRMS role model

| Role | Derived from | Scope |
|---|---|---|
| Platform owner | `super_admin` | All companies (tenant management, impersonation) |
| HR admin | `admin` | Whole company |
| Payroll / finance admin | new, specialised `admin` | Payroll, expenses, compensation fields |
| Recruiter | new | Recruitment module only |
| Manager | `teacher` | Their direct and indirect reports (record scoping by reporting line) |
| Employee | `student` | Self-service: own profile, attendance, leave, payslips, goals |
| Auditor (optional) | new | Read-only, including audit logs |

Implement it the same way: a role list on each module definition, explicit
read/write role lists per collection, and a per-role scoping function (for a
manager, "employees whose reporting chain includes me"). Sensitive fields
(salary, bank details, government IDs) need field-level redaction like Campusly
applies to contact details, plus encryption at rest.

### 13.4 Keep, change, add

**Keep as is:** Next.js and TypeScript stack, repository and service layers,
`TenantCrudService`, module catalog and plan gating, session and password
security, temporary-password onboarding, rate limiting, origin checks, Zod
validation, transactional action endpoints, audit-log pattern (`markHistory`),
publish-and-lock pattern, event-bus live updates, UI kit and shells.

**Change:** domain types and collections, role names and scoping rules, module
list and templates, pricing unit (per employee), seed data, labels and copy.

**Add (not present in Campusly):**
- File storage for documents, receipts and photos (for example Vercel Blob or S3) with access control.
- Approval-chain engine (multi-level, delegation, escalation), generalising the single-step correction review.
- Scheduled jobs: leave accrual, payroll runs, reminders, probation and contract alerts (for example Vercel Cron).
- Email and push notifications.
- Hierarchical scoping (reporting tree) instead of flat links.
- Field-level encryption for salary, bank and identity data, and a data-retention policy.
- Audit log for every sensitive change, not only results.
- Bulk import and export (CSV and Excel) for employees and payroll.
- Statutory compliance and payroll calculation for each country you sell in.
- SSO (SAML / OIDC) and optional multi-factor authentication for larger customers.
- Localisation (currency, date formats, languages, time zones).

### 13.5 Checklist for the HRMS PRD

Use this list to structure the PRD; each item has a Campusly reference above.

1. Target customers, company sizes and templates (section 13.1, 5.3).
2. Roles and permission matrix, including record scoping and sensitive fields (sections 6, 13.3).
3. Module list with plan tiers, dependencies and roles (sections 5.2, 13.2).
4. Data model per module (section 7 as the pattern).
5. Workflows and approval rules: leave, attendance regularisation, payroll run, review cycle, hiring (section 8 patterns).
6. Onboarding and account lifecycle (section 6.4).
7. Notifications and communication channels.
8. Reports and dashboards per role.
9. Security, privacy and compliance requirements (section 10, plus the additions in 13.4).
10. Non-functional requirements: performance targets, availability, data residency, backups (section 11).
11. Integrations: payroll banks, accounting, biometric devices, SSO, email.
12. Pricing and plans (section 5.3).
13. Release phases (see `docs/PLANNING.md` for Campusly's phased approach).

## 14. Configuration, deployment and testing

### 14.1 Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `NEXT_PUBLIC_DATA_DRIVER` | No (production always uses `api`) | `local`, `memory` or `api` in development |
| `MONGODB_URI` | Production | MongoDB connection string |
| `MONGODB_DATABASE` | Production | Database name (production uses `campusly_production`) |
| `APP_ORIGIN` | Production | Canonical HTTPS origin; Vercel deployment URLs are also trusted automatically |
| `TEMPORARY_PASSWORD_ENCRYPTION_KEY` | Production | 64 hex characters; keep stable |
| `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD` | Only for first setup | Create the platform owner, then remove |
| `MONGODB_MAX_POOL_SIZE`, `MONGODB_WAIT_QUEUE_TIMEOUT_MS` | No | Pool tuning |
| `MONGODB_SEED_DEMO` | No (never in production) | Seed sample data into a development database |
| `NEXT_PUBLIC_DISABLE_QUICK_DEMO` | No | `true` hides the browser-only demo personas |
| `MONGODB_TEST_URI`, `MONGODB_TEST_DATABASE` | Tests only | Concurrency integration suite |

### 14.2 Deployment

- Vercel project `campusly-lms`, production branch **`main`**, Node.js runtime.
- `npm run build` must pass; production builds force the API driver.
- MongoDB Atlas must allow Vercel's outbound addresses (Network Access).

### 14.3 Scripts and tests

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build`, `npm start` | Production build and server |
| `npm run typecheck` | Route type generation and `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm test` | Vitest unit suite (repositories, catalog, tenant auth, API security, scheduling, subjects, assessment, operations, rate limits, origin checks) |
| `npm run test:concurrency` | MongoDB concurrency integration suite |

## 15. Known limitations

- Queries support equality filters only (no ranges or full-text search); date ranges and text search are done in services or the UI after loading.
- Sessions and rate limits fall back to in-memory storage without MongoDB, which is not shared between server instances.
- Notifications are in-app only (no email or push).
- No file uploads; portfolio "photos" are text entries.
- Single-step approvals only (mark corrections).
- No payments gateway; fee payments are recorded manually.
- No scheduled background jobs beyond TTL expiry and on-request cleanup.
- Single language (English) and a single currency per deployment (INR in the plans).
