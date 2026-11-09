# Campusly — Product & Technical Plan

A modular, multi-tenant Learning & School Management SaaS. The platform owner
onboards institutions (schools, preschools, coaching centres, colleges) and
decides — per institution — which modules they receive.

---

## 1. Market research: how leading platforms are organised

| Platform | What they do well | What we borrow |
|---|---|---|
| **Toddle** (toddleapp.com) | Curriculum-first (IB PYP/MYP/DP, national boards). Unit planner, learning journal/portfolio, family app, progress reports, gradebook, attendance, timetable, fee & admissions add-ons. Separate apps per role (educator / student / family). | Category structure *Planning → Teaching & Learning → Assessment → Communication → Operations*; unit planner with central idea, objectives & inquiry questions; family-visible portfolio; role-specific home screens. |
| **Teachmint / Classplus** | Mobile-first for Indian schools & coaching: attendance, fees, live classes, tests. | One-tap attendance, fee invoices with partial payments, coaching-centre template. |
| **PowerSchool / Fedena / Entab** | Full SIS + ERP: admissions, transport, library, HR, report cards. | Admissions pipeline, library circulation, exam & report-card workflows. |
| **Google Classroom / Seesaw** | Very simple assignment flow, student journals for young learners. | Submit → grade → feedback loop, portfolio "moments" with likes. |

**Positioning:** Toddle-style pedagogy + ERP-style operations, sold *modularly*
so a preschool doesn't pay for a gradebook and a coaching centre doesn't get a
curriculum planner.

---

## 2. Personas & roles

| Role | Lives in | Key jobs |
|---|---|---|
| **Platform owner** (`super_admin`) | `/platform` | Onboard institutions, choose plan & modules, suspend/activate, open a workspace for support. |
| **Institution admin** (`admin`) | `/app` | Manage people & classes, timetable, fees, admissions, reports, settings. |
| **Teacher** (`teacher`) | `/app` | Attendance, unit planning, assignments & grading, exams, portfolio, messages. |
| **Student** (`student`) | `/app` | Today's schedule, submit assignments, see grades/report card, portfolio, library loans. |
| **Parent** (`parent`) | `/app` | Child's attendance, work, results, fees, portfolio, message teachers. |

Every module declares which roles can use it (`ModuleDefinition.roles`).
Navigation, mobile tab bar and route guards are all derived from
`institution.enabledModules ∩ module.roles`.

---

## 3. Module catalog (v1 — implemented)

| Category | Module | Min plan | Requires |
|---|---|---|---|
| Core | Dashboard, People, Classes | always on | — |
| Planning | Curriculum Planner | Growth | Classes |
| Teaching & Learning | Assignments | Starter | Classes |
| Teaching & Learning | Portfolio & Journal | Growth | — |
| Assessment | Gradebook | Growth | Assignments |
| Assessment | Exams & Report Cards | Growth | Classes |
| Communication | Announcements | Starter | — |
| Communication | Messages | Growth | — |
| Administration | Attendance, Timetable | Starter | Classes |
| Administration | Fees & Billing | Growth | — |
| Administration | Library, Admissions | Enterprise | — |
| Insights | Reports & Analytics | Enterprise | — |

**Packaging rules** (implemented in `ModuleCatalog` + `InstitutionService`):
- Core modules can't be disabled.
- Enabling a module auto-enables its requirements; disabling cascades to dependents.
- A module above the institution's plan is locked; downgrading a plan drops modules it doesn't include.
- Use-case templates (K-12, Preschool, Coaching, College, Custom) pre-select modules during onboarding.

### Backlog modules (v2+)
Transport & GPS, Hostel, HR & Payroll, Inventory, Online classes (video),
Question bank & online tests, Behaviour/Discipline, Health records, Visitor
management, Certificates/ID cards, Alumni.

---

## 4. Architecture

```
UI (Next.js App Router, React 19, Tailwind v4, shadcn/ui)
   │  hooks: useLiveQuery / useScope / useAction
   ▼
ServiceContainer  (composition root — src/core/container.ts)
   │  AuthService, InstitutionService, PeopleService, ClassService, …, ReportService
   │  (business rules, validation with zod, tenant scoping, domain events)
   ▼
IRepository<T>  ← interface every storage driver implements
   ├─ KeyValueRepository  → BrowserLocalStorage   (demo, default)
   ├─ KeyValueRepository  → InMemoryStore         (tests / server demo)
   ├─ HttpRepository      → /api/v1 route handlers (NEXT_PUBLIC_DATA_DRIVER=api)
   └─ (next) PrismaRepository / DrizzleRepository → PostgreSQL
```

OOP principles applied:
- **Abstraction / DIP:** services depend on `IRepository` and `KeyValueStore` interfaces, never on `localStorage`.
- **Inheritance:** `CrudService<T>` → `TenantCrudService<T>` → `AttendanceService`, `FeeService`, …
- **Encapsulation:** tenant isolation lives inside `TenantCrudService` (`scope()`), so no page can forget it.
- **Factory pattern:** `RepositoryFactory` (`KeyValueRepositoryFactory`, `HttpRepositoryFactory`).
- **Single composition root:** `createContainer(driver)` is the only place that picks a driver.
- **Observer:** `EventBus` notifies the UI after every mutation; `useLiveQuery` re-fetches.

Multi-tenancy: shared database, row-level `institutionId` on every tenant
record. Users live in a global collection (unique emails) with an optional
`institutionId`.

---

## 5. Data model (collections)

`institutions, users, classes, subjects, attendance, timetable, units,
assignments, submissions, exams, examResults, portfolio, announcements,
messages, invoices, books, loans, admissions` — see `src/core/domain/types.ts`.
These map 1:1 to SQL tables when moving to a database.

---

## 6. Roadmap

### Phase 1 — Interactive demo ✅ (this repo)
- Platform console: onboarding wizard, plans, module toggles, impersonation.
- 16 modules working end-to-end per role, seeded demo data for 3 institutions.
- Mobile-first: bottom tab bar, slide-in drawer, card lists on phones, PWA manifest.
- Swappable storage proven with the `api` driver.
- Teacher double-booking prevention (timetable + subject teacher changes).
- Subject management: school-wide subject list (no name drift; rename once, applies everywhere), add a subject to many sections at once, safe removal with impact preview, archive/restore or confirmed cascading delete; automatic migration of older data.
- Result governance: published marks lock; teacher correction requests with admin approval; admin unlock with mandatory reason; full post-publish change history; in-app notifications to admins, teachers and families ("Revised" badge on report cards).

### Phase 2 — Real backend
1. PostgreSQL + Prisma (or Drizzle): implement `PrismaRepositoryFactory`, return it from `src/server/data-source.ts`.
2. Server-side auth (Auth.js / Clerk / Better Auth) with HTTP-only cookies; move `AuthService` to the server and drop passwords from the client.
3. Move service calls behind authenticated route handlers / server actions; enforce role + module checks server-side (`ModuleCatalog` is already framework-agnostic).
4. Postgres row-level security keyed on `institution_id` as defence in depth.
5. File uploads (Vercel Blob / S3) for assignment attachments and portfolio photos.

### Phase 3 — Engagement & scale
- Push / email / SMS / WhatsApp notifications (absence alerts, fee reminders).
- Online fee payments (Razorpay / Stripe) with receipts.
- Report-card PDF generation, bulk CSV import of students.
- Custom domains & branding per institution (`slug.campusly.app`).
- Native apps (React Native / Expo) re-using `src/core` unchanged.
- Usage-based billing per active student; audit log.

---

## 7. Non-functional requirements
- **Mobile:** every screen usable at 360 px; touch targets ≥ 36 px; no horizontal scroll.
- **Accessibility:** Radix primitives, labelled controls, keyboard support, dark mode.
- **Security (prod):** server-side authorization, hashed passwords, tenant isolation tests, rate limiting.
- **Performance:** client components only where interactive; static marketing page.
