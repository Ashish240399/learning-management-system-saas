import type { ModuleCategory, ModuleId, PlanId, Role, UseCaseId } from "../domain/types";

/**
 * The module catalog is the heart of the SaaS packaging model.
 * The platform owner enables a subset of these per institution; the
 * workspace navigation, routes and dashboard widgets all derive from it.
 */
export interface ModuleDefinition {
  id: ModuleId;
  name: string;
  tagline: string;
  description: string;
  category: ModuleCategory;
  /** Roles that can open the module once it is enabled for the institution. */
  roles: Role[];
  /** Always on – cannot be disabled. */
  core?: boolean;
  /** Modules that must be enabled for this one to work. */
  requires?: ModuleId[];
  /** Minimum plan that includes this module. */
  minPlan: PlanId;
  features: string[];
}

export const MODULE_CATEGORIES: Record<ModuleCategory, { label: string; description: string }> = {
  core: { label: "Core", description: "Foundation every institution gets" },
  planning: { label: "Planning & Curriculum", description: "Design units and map standards" },
  teaching: { label: "Teaching & Learning", description: "Run classes and capture learning" },
  assessment: { label: "Assessment", description: "Evaluate and report progress" },
  communication: { label: "Communication", description: "Keep families and staff in the loop" },
  administration: { label: "Administration", description: "Operate the institution" },
  insights: { label: "Insights", description: "Analytics for leadership" },
};

const ALL: Role[] = ["admin", "teacher", "student", "parent"];
const STAFF: Role[] = ["admin", "teacher"];

export const MODULES: ModuleDefinition[] = [
  {
    id: "dashboard", name: "Dashboard", tagline: "Role-aware home", category: "core", core: true, roles: ALL, minPlan: "starter",
    description: "A personalised overview for every role — today's classes, pending work, alerts and quick actions.",
    features: ["Role based widgets", "Today at a glance", "Quick actions"],
  },
  {
    id: "people", name: "People", tagline: "Students, staff & families", category: "core", core: true, roles: STAFF, minPlan: "starter",
    description: "Single directory for students, teachers, administrators and parents with profiles and family linking.",
    features: ["Student information system", "Staff directory", "Parent ↔ child linking", "Bulk status updates"],
  },
  {
    id: "classes", name: "Classes", tagline: "Grades, sections & subjects", category: "core", core: true, roles: STAFF, minPlan: "starter",
    description: "Organise grades into sections, assign homeroom teachers and set up subjects per class.",
    features: ["Sections & homerooms", "Subject allocation", "Class rosters"],
  },
  {
    id: "attendance", name: "Attendance", tagline: "Daily register in seconds", category: "administration", roles: ALL, requires: ["classes"], minPlan: "starter",
    description: "Mobile-first daily attendance with present / absent / late / excused states and trends.",
    features: ["One-tap marking", "Mark all present", "Student attendance %", "Absence alerts for families"],
  },
  {
    id: "timetable", name: "Timetable", tagline: "Weekly schedule builder", category: "administration", roles: ALL, requires: ["classes"], minPlan: "starter",
    description: "Build period-wise weekly timetables per section; students and parents see their own week.",
    features: ["Period grid", "Teacher & room info", "Personal timetables"],
  },
  {
    id: "curriculum", name: "Curriculum Planner", tagline: "Unit & lesson planning", category: "planning", roles: STAFF, requires: ["classes"], minPlan: "growth",
    description: "Collaborative unit planning with central ideas, learning objectives and inquiry questions — framework agnostic (IB, CBSE, Cambridge, State boards).",
    features: ["Unit plans", "Learning objectives", "Inquiry questions", "Framework tagging", "Status workflow"],
  },
  {
    id: "assignments", name: "Assignments", tagline: "Set, submit & grade work", category: "teaching", roles: ALL, requires: ["classes"], minPlan: "starter",
    description: "Create homework, projects and quizzes; students submit online and teachers grade with feedback.",
    features: ["Homework, projects & quizzes", "Online submissions", "Scores & feedback", "Due-date tracking"],
  },
  {
    id: "gradebook", name: "Gradebook", tagline: "Scores across subjects", category: "assessment", roles: ALL, requires: ["assignments"], minPlan: "growth",
    description: "Automatic gradebook that rolls up assignment scores per student and subject with letter grades.",
    features: ["Auto-calculated averages", "Letter grades", "Subject breakdown"],
  },
  {
    id: "exams", name: "Exams & Report Cards", tagline: "Term exams and results", category: "assessment", roles: ALL, requires: ["classes"], minPlan: "growth",
    description: "Schedule term exams, enter marks and publish report cards for students and parents.",
    features: ["Exam schedule", "Marks entry", "Report cards", "Class toppers"],
  },
  {
    id: "portfolio", name: "Portfolio & Journal", tagline: "Evidence of learning", category: "teaching", roles: ALL, minPlan: "growth",
    description: "A digital student portfolio where teachers and students capture learning moments and share them with families.",
    features: ["Learning journal", "Reflections & achievements", "Family sharing", "Tagging"],
  },
  {
    id: "announcements", name: "Announcements", tagline: "Notices & circulars", category: "communication", roles: ALL, minPlan: "starter",
    description: "Targeted notices to everyone, staff, students or parents with pinning.",
    features: ["Audience targeting", "Pinned notices", "Read on mobile"],
  },
  {
    id: "messages", name: "Messages", tagline: "Teacher ↔ family chat", category: "communication", roles: ALL, minPlan: "growth",
    description: "Direct, private conversations between teachers, administrators and families.",
    features: ["1:1 conversations", "Unread indicators", "Staff and family directory"],
  },
  {
    id: "fees", name: "Fees & Billing", tagline: "Invoices & collections", category: "administration", roles: ["admin", "parent", "student"], minPlan: "growth",
    description: "Raise fee invoices, record payments and track outstanding dues with family self-service.",
    features: ["Fee invoices", "Partial payments", "Outstanding tracker", "Collection stats"],
  },
  {
    id: "library", name: "Library", tagline: "Catalogue & circulation", category: "administration", roles: ALL, minPlan: "enterprise",
    description: "Book catalogue with copies, issue and return workflows and overdue tracking.",
    features: ["Catalogue", "Issue / return", "Overdue tracking"],
  },
  {
    id: "admissions", name: "Admissions", tagline: "Enquiry to enrolment", category: "administration", roles: ["admin"], minPlan: "enterprise",
    description: "Admissions CRM — capture enquiries and move applicants through your pipeline.",
    features: ["Enquiry capture", "Pipeline stages", "Lead sources"],
  },
  {
    id: "reports", name: "Reports & Analytics", tagline: "Leadership insights", category: "insights", roles: ["admin"], minPlan: "enterprise",
    description: "Cross-module analytics: attendance trends, academic performance, fee collection and admissions funnel.",
    features: ["Attendance trends", "Performance by subject", "Fee collection", "Admissions funnel"],
  },
];

export interface PlanDefinition {
  id: PlanId;
  name: string;
  pricePerStudent: number; // per month, INR
  seatLimit: number;
  description: string;
  highlight?: boolean;
}

export const PLANS: PlanDefinition[] = [
  { id: "starter", name: "Starter", pricePerStudent: 49, seatLimit: 300, description: "Run day-to-day operations digitally." },
  { id: "growth", name: "Growth", pricePerStudent: 99, seatLimit: 1500, description: "Teaching, assessment and family engagement.", highlight: true },
  { id: "enterprise", name: "Enterprise", pricePerStudent: 149, seatLimit: 10000, description: "Every module, analytics and priority support." },
];

export interface UseCaseTemplate {
  id: UseCaseId;
  name: string;
  description: string;
  recommendedPlan: PlanId;
  modules: ModuleId[];
}

export const USE_CASES: UseCaseTemplate[] = [
  {
    id: "k12", name: "K-12 School", recommendedPlan: "enterprise",
    description: "Full-fledged school with curriculum planning, assessment, families and operations.",
    modules: ["attendance", "timetable", "curriculum", "assignments", "gradebook", "exams", "portfolio", "announcements", "messages", "fees", "library", "admissions", "reports"],
  },
  {
    id: "preschool", name: "Preschool / Early Years", recommendedPlan: "growth",
    description: "Learning journals for families, attendance, fees and notices.",
    modules: ["attendance", "timetable", "portfolio", "announcements", "messages", "fees"],
  },
  {
    id: "coaching", name: "Coaching Institute", recommendedPlan: "growth",
    description: "Batches, tests, homework and fee collection.",
    modules: ["attendance", "timetable", "assignments", "exams", "announcements", "fees", "reports"],
  },
  {
    id: "college", name: "College / University", recommendedPlan: "enterprise",
    description: "Courses, coursework, examinations, library and analytics.",
    modules: ["attendance", "timetable", "curriculum", "assignments", "gradebook", "exams", "announcements", "messages", "library", "reports"],
  },
  { id: "custom", name: "Custom", recommendedPlan: "starter", description: "Hand-pick exactly what this institution needs.", modules: ["attendance", "announcements"] },
];

const PLAN_RANK: Record<PlanId, number> = { starter: 0, growth: 1, enterprise: 2 };

/** Pure helpers around the catalog — no persistence, easy to unit test. */
export class ModuleCatalog {
  static all() {
    return MODULES;
  }
  static get(id: ModuleId) {
    return MODULES.find((m) => m.id === id);
  }
  static coreIds(): ModuleId[] {
    return MODULES.filter((m) => m.core).map((m) => m.id);
  }
  static byCategory() {
    return (Object.keys(MODULE_CATEGORIES) as ModuleCategory[]).map((c) => ({
      category: c,
      ...MODULE_CATEGORIES[c],
      modules: MODULES.filter((m) => m.category === c),
    }));
  }
  static plan(id: PlanId) {
    return PLANS.find((p) => p.id === id)!;
  }
  static template(id: UseCaseId) {
    return USE_CASES.find((u) => u.id === id)!;
  }
  static planIncludes(plan: PlanId, moduleId: ModuleId) {
    const m = this.get(moduleId);
    return !!m && PLAN_RANK[plan] >= PLAN_RANK[m.minPlan];
  }
  /** Adds core modules and transitive requirements; keeps catalog order. */
  static resolve(selected: ModuleId[]): ModuleId[] {
    const set = new Set<ModuleId>([...this.coreIds(), ...selected]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const id of [...set]) {
        for (const req of this.get(id)?.requires ?? []) {
          if (!set.has(req)) {
            set.add(req);
            changed = true;
          }
        }
      }
    }
    return MODULES.map((m) => m.id).filter((id) => set.has(id));
  }
  /** Modules that would break if `id` were disabled. */
  static dependents(id: ModuleId, enabled: ModuleId[]): ModuleId[] {
    return MODULES.filter((m) => enabled.includes(m.id) && m.requires?.includes(id)).map((m) => m.id);
  }
  /** Toggle a module: enabling pulls requirements in, disabling cascades to dependents. */
  static toggle(enabled: ModuleId[], id: ModuleId, on: boolean): ModuleId[] {
    if (on) return this.resolve([...enabled, id]);
    if (this.get(id)?.core) return this.resolve(enabled);
    const doomed = new Set<ModuleId>([id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const d of [...doomed]) for (const dep of this.dependents(d, enabled)) if (!doomed.has(dep)) { doomed.add(dep); grew = true; }
    }
    return this.resolve(enabled.filter((m) => !doomed.has(m)));
  }

  static minimumPlanFor(modules: ModuleId[]): PlanId {
    return modules.reduce<PlanId>((acc, id) => {
      const m = this.get(id);
      return m && PLAN_RANK[m.minPlan] > PLAN_RANK[acc] ? m.minPlan : acc;
    }, "starter");
  }
}
