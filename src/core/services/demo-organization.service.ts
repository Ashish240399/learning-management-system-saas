import { COLLECTIONS, type Admission, type Announcement, type AppNotification, type AttendanceRecord, type BookLoan, type CollectionName, type CreateInput, type FeeInvoice, type Institution, type LibraryBook, type Message, type PortfolioPost, type Role, type TimetableSlot, type UnitPlan, type User, type Weekday } from "../domain/types";
import { NotFoundError, ValidationError } from "../domain/errors";
import { generateId } from "../infrastructure/id";
import { addDays } from "../infrastructure/dates";
import { ModuleCatalog } from "../modules/catalog";
import type { EventBus } from "../infrastructure/event-bus";
import type { RepositoryFactory } from "../repositories/repository";
import { slugify } from "./institution.service";

const DEMO_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const DEMO_DOMAIN = "demo.campusly.app";
const ACCOUNT_ROLES: { role: Exclude<Role, "super_admin">; label: string; name: string; emailPrefix: string; designation?: string }[] = [
  { role: "admin", label: "School admin", name: "Demo Administrator", emailPrefix: "admin", designation: "Administrator" },
  { role: "teacher", label: "Teacher", name: "Demo Teacher", emailPrefix: "teacher", designation: "Teacher" },
  { role: "student", label: "Student", name: "Demo Student", emailPrefix: "student" },
  { role: "parent", label: "Parent", name: "Demo Parent", emailPrefix: "parent" },
];

export interface DemoAccountCredential {
  role: Exclude<Role, "super_admin">;
  label: string;
  email: string;
  password: string;
}

export interface DemoOrganizationResult {
  institution: Institution;
  accounts: DemoAccountCredential[];
}

type PasswordHasher = (password: string) => Promise<string>;

function temporaryPassword() {
  const bytes = new Uint8Array(10);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else bytes.forEach((_, index) => { bytes[index] = Math.floor(Math.random() * 256); });
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  return `Demo-${Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("")}`;
}

async function removeOrganizationData(repos: RepositoryFactory, institutionId: string) {
  const tenantCollections = COLLECTIONS.filter(
    (name): name is Exclude<CollectionName, "institutions" | "users"> => name !== "institutions" && name !== "users",
  );
  await Promise.all(tenantCollections.map((name) => repos.get(name).deleteWhere({ institutionId } as never)));
  await repos.get("users").deleteWhere({ institutionId });
  await repos.get("institutions").delete(institutionId);
}

/** Create a short-lived school with one linked account for each school role. */
export class DemoOrganizationService {
  constructor(
    private readonly repos: RepositoryFactory,
    private readonly events: EventBus,
    private readonly passwordHasher?: PasswordHasher,
  ) {}

  async provision(name: string): Promise<DemoOrganizationResult> {
    const cleanName = name.trim();
    if (cleanName.length < 2 || cleanName.length > 80) {
      throw new ValidationError("School name must be between 2 and 80 characters");
    }

    const suffix = generateId("demo").split("_").pop()!.slice(0, 8);
    const slug = `${(slugify(cleanName) || "school").slice(0, 40)}-${suffix}`;
    const commonPassword = temporaryPassword();
    const emails = ACCOUNT_ROLES.map(({ emailPrefix }) => `${emailPrefix}.${slug}@${DEMO_DOMAIN}`);
    const existing = await Promise.all(emails.map((email) => this.repos.get("users").findOne({ email })));
    if (existing.some(Boolean)) throw new ValidationError("Could not create unique demo account details. Please try again.");

    const year = new Date().getFullYear();
    const expiresAt = new Date(Date.now() + DEMO_LIFETIME_MS).toISOString();
    const storedPassword = this.passwordHasher
      ? { passwordHash: await this.passwordHasher(commonPassword) }
      : { password: commonPassword };
    const institution = await this.repos.get("institutions").create({
      name: cleanName,
      slug,
      type: "k12",
      plan: "enterprise",
      status: "trial",
      enabledModules: ModuleCatalog.resolve(ModuleCatalog.all().map((module) => module.id)),
      contactEmail: emails[0],
      country: "India",
      academicYear: `${year}-${String(year + 1).slice(2)}`,
      logoColor: "#6366f1",
      seatLimit: ModuleCatalog.plan("enterprise").seatLimit,
      trialEndsAt: addDays(7),
      demoExpiresAt: expiresAt,
    });

    try {
      const accounts: DemoAccountCredential[] = [];
      const usersByRole = new Map<Exclude<Role, "super_admin">, User>();
      for (let i = 0; i < ACCOUNT_ROLES.length; i++) {
        const spec = ACCOUNT_ROLES[i];
        const user = await this.repos.get("users").create({
          institutionId: institution.id,
          name: spec.name,
          email: emails[i],
          ...storedPassword,
          role: spec.role,
          status: "active",
          designation: spec.designation,
        });
        usersByRole.set(spec.role, user);
        accounts.push({ role: spec.role, label: spec.label, email: user.email, password: commonPassword });
      }

      const teacher = usersByRole.get("teacher")!;
      const student = usersByRole.get("student")!;
      const parent = usersByRole.get("parent")!;
      const schoolClass = await this.repos.get("classes").create({
        institutionId: institution.id,
        name: "Grade 6",
        section: "A",
        grade: 6,
        capacity: 30,
        homeroomTeacherId: teacher.id,
      });
      await this.repos.get("users").update(student.id, { classId: schoolClass.id, rollNo: "01", admissionNo: `${suffix.toUpperCase()}01` });
      await this.repos.get("users").update(parent.id, { childIds: [student.id] });

      await provisionSampleData(this.repos, institution.id, schoolClass.id, teacher, student, parent);

      this.events.emit({ collection: "institutions", type: "created", id: institution.id });
      this.events.emit({ collection: "users", type: "changed" });
      return { institution, accounts };
    } catch (error) {
      await removeOrganizationData(this.repos, institution.id);
      throw error;
    }
  }

  /** Pause seven-day deletion while the platform admin reviews a conversion request. */
  async requestPermanent(institutionId: string) {
    const institutions = this.repos.get("institutions");
    const institution = await institutions.findById(institutionId);
    if (!institution) throw new NotFoundError("Institution", institutionId);
    if (institution.demoConversionRequestedAt) return institution;
    if (!institution.demoExpiresAt) throw new ValidationError("This institution is not an expiring demo account");
    if (Date.parse(institution.demoExpiresAt) <= Date.now()) throw new ValidationError("The demo period has ended");

    const requested = await institutions.update(institutionId, {
      demoExpiresAt: undefined,
      demoConversionRequestedAt: new Date().toISOString(),
    });
    await this.clearTenantDemoExpiry(institutionId);
    this.events.emit({ collection: "institutions", type: "changed", id: institutionId });
    return requested;
  }

  /** Approve a pending demo conversion and make the institution permanent. */
  async approvePermanent(institutionId: string) {
    const institutions = this.repos.get("institutions");
    const institution = await institutions.findById(institutionId);
    if (!institution) throw new NotFoundError("Institution", institutionId);
    if (!institution.demoConversionRequestedAt) throw new ValidationError("There is no pending permanent-account request");

    await this.clearTenantDemoExpiry(institutionId);
    const updated = await institutions.update(institutionId, {
      demoExpiresAt: undefined,
      demoConversionRequestedAt: undefined,
      trialEndsAt: undefined,
      status: "active",
    });
    this.events.emit({ collection: "institutions", type: "changed", id: institutionId });
    return updated;
  }

  private async clearTenantDemoExpiry(institutionId: string) {
    const collections = COLLECTIONS.filter((name) => name !== "institutions");
    for (const name of collections) {
      const repo = this.repos.get(name);
      const records = await repo.findAll({ where: { institutionId } } as never);
      await Promise.all(records.map((record) => repo.update(record.id, { demoExpiresAt: undefined } as never)));
    }
  }

  /** Local/browser storage has no database TTL worker, so purge on app startup and while open. */
  async cleanupExpired(now = Date.now()) {
    const removed = await cleanupExpiredDemoOrganizations(this.repos, now);
    if (removed) {
      this.events.emit({ collection: "institutions", type: "changed" });
      this.events.emit({ collection: "users", type: "changed" });
    }
    return removed;
  }
}

async function provisionSampleData(
  repos: RepositoryFactory,
  institutionId: string,
  classId: string,
  teacher: User,
  student: User,
  parent: User,
) {
  const base = { institutionId };
  const catalog = await repos.get("subjectCatalog").createMany([
    { ...base, name: "Mathematics", code: "MATH", color: "#6366f1", description: "Number sense, reasoning and problem solving" },
    { ...base, name: "Science", code: "SCI", color: "#10b981", description: "Explore the natural world through investigation" },
    { ...base, name: "English", code: "ENG", color: "#f59e0b", description: "Reading, writing and communication" },
  ]);
  const subjects = await repos.get("subjects").createMany(catalog.map((entry, index) => ({
    ...base,
    name: entry.name,
    code: `${entry.code}6A`,
    classId,
    catalogId: entry.id,
    teacherId: teacher.id,
    color: entry.color,
    weeklyPeriods: index === 0 ? 6 : 4,
  })));

  const timetable: CreateInput<TimetableSlot>[] = [];
  for (const day of [1, 2, 3, 4, 5] as Weekday[]) {
    subjects.forEach((subject, index) => timetable.push({
      ...base, classId, day, period: index + 1, subjectId: subject.id, room: "Room 6A",
    }));
  }
  await repos.get("timetable").createMany(timetable);

  const attendance: CreateInput<AttendanceRecord>[] = [-4, -3, -2, -1, 0].map((offset, index) => ({
    ...base,
    classId,
    date: addDays(offset),
    entries: { [student.id]: index === 2 ? "late" : "present" },
    markedBy: teacher.id,
  }));
  await repos.get("attendance").createMany(attendance);

  const units: CreateInput<UnitPlan>[] = subjects.map((subject, index) => ({
    ...base,
    subjectId: subject.id,
    title: ["Fractions in Everyday Life", "Living Things and Their Habitats", "Stories and Point of View"][index],
    framework: "CBSE",
    centralIdea: "We use evidence and reflection to understand the world around us.",
    objectives: ["Explain key ideas using examples", "Share learning clearly with others"],
    inquiryQuestions: ["What do we already know?", "How can we show what we have learned?"],
    assessmentPlan: "Class discussion, short practice task and a final reflection.",
    resources: "Textbook, classroom activities and teacher notes.",
    startDate: addDays(-14),
    durationWeeks: 4,
    status: index === 0 ? "in_progress" : "published",
    ownerId: teacher.id,
  }));
  await repos.get("units").createMany(units);

  const assignments = await repos.get("assignments").createMany([
    {
      ...base, subjectId: subjects[0].id, classId, title: "Fractions practice", type: "homework",
      instructions: "Solve the fraction problems and show each step of your working.", dueDate: addDays(-3), maxPoints: 20,
      status: "published", createdBy: teacher.id,
    },
    {
      ...base, subjectId: subjects[1].id, classId, title: "Build a habitat model", type: "project",
      instructions: "Choose a habitat and explain two ways living things adapt to it.", dueDate: addDays(3), maxPoints: 30,
      status: "published", createdBy: teacher.id,
    },
    {
      ...base, subjectId: subjects[2].id, classId, title: "Reading reflection", type: "worksheet",
      instructions: "Read the story and write a short reflection on the narrator's point of view.", dueDate: addDays(6), maxPoints: 10,
      status: "published", createdBy: teacher.id,
    },
  ]);
  await repos.get("submissions").createMany([
    {
      ...base, assignmentId: assignments[0].id, studentId: student.id, content: "I used equivalent fractions to check my answers.",
      submittedAt: new Date().toISOString(), status: "graded", score: 18, feedback: "Clear working and accurate answers.", gradedBy: teacher.id,
    },
    {
      ...base, assignmentId: assignments[1].id, studentId: student.id, content: "I have started a model of a rainforest habitat.",
      submittedAt: new Date().toISOString(), status: "submitted",
    },
  ]);

  const exams = await repos.get("exams").createMany([
    {
      ...base, name: "Mathematics unit check", term: "Term 1", classId, subjectId: subjects[0].id,
      date: addDays(-7), maxMarks: 100, status: "published",
    },
    {
      ...base, name: "Science investigation", term: "Term 1", classId, subjectId: subjects[1].id,
      date: addDays(8), maxMarks: 50, status: "scheduled",
    },
  ]);
  await repos.get("examResults").create({ ...base, examId: exams[0].id, studentId: student.id, marks: 82, remarks: "Good understanding of the methods." });

  const now = new Date().toISOString();
  await repos.get("announcements").createMany([
    {
      ...base, title: "Welcome to your demo school", body: "Your sample workspace is ready. Explore each module and try the available workflows.",
      audience: "everyone", pinned: true, authorId: teacher.id, publishedAt: now,
    },
    {
      ...base, title: "Family learning meeting", body: "Families are invited to meet the class teacher next Friday.",
      audience: "parents", classId, pinned: false, authorId: teacher.id, publishedAt: now,
    },
  ] satisfies CreateInput<Announcement>[]);

  const threadId = [teacher.id, parent.id].sort().join("__");
  await repos.get("messages").createMany([
    { ...base, threadId, fromId: teacher.id, toId: parent.id, body: "Aarav has made a great start on the habitat project.", read: false },
    { ...base, threadId, fromId: parent.id, toId: teacher.id, body: "Thank you for the update. We will work on it together this week.", read: true },
  ] satisfies CreateInput<Message>[]);

  await repos.get("portfolio").create({
    ...base, studentId: student.id, authorId: student.id, subjectId: subjects[1].id,
    title: "My habitat observations", body: "I compared how plants and animals find food and shelter in different habitats.",
    kind: "reflection", tags: ["science", "habitats"], visibleToFamily: true, likes: 2,
  } satisfies CreateInput<PortfolioPost>);

  await repos.get("invoices").createMany([
    { ...base, studentId: student.id, title: "Term 1 tuition", category: "tuition", amount: 24000, paidAmount: 8000, dueDate: addDays(12), status: "partial" },
    { ...base, studentId: student.id, title: "Library and activity fee", category: "activity", amount: 1200, paidAmount: 0, dueDate: addDays(20), status: "unpaid" },
  ] satisfies CreateInput<FeeInvoice>[]);

  const books = await repos.get("books").createMany([
    { ...base, title: "Wings of Fire", author: "A. P. J. Abdul Kalam", category: "Biography", totalCopies: 4, availableCopies: 3 },
    { ...base, title: "The Jungle Book", author: "Rudyard Kipling", category: "Fiction", totalCopies: 5, availableCopies: 5 },
    { ...base, title: "A Brief History of Time", author: "Stephen Hawking", category: "Science", totalCopies: 2, availableCopies: 2 },
  ] satisfies CreateInput<LibraryBook>[]);
  await repos.get("loans").create({
    ...base, bookId: books[0].id, borrowerId: student.id, issuedAt: addDays(-2), dueAt: addDays(12),
  } satisfies CreateInput<BookLoan>);

  await repos.get("admissions").create({
    ...base, studentName: "Mira Kapoor", gradeApplying: "Grade 6", guardianName: "Anil Kapoor", phone: "+91 98765 43210",
    email: "mira.family@example.test", source: "website", stage: "enquiry", notes: "Interested in the next academic term.",
  } satisfies CreateInput<Admission>);

  await repos.get("notifications").create({
    ...base, userId: student.id, title: "Assignment graded", body: "Fractions practice has been graded. You scored 18 out of 20.",
    link: "/app/assignments", kind: "result", read: false,
  } satisfies CreateInput<AppNotification>);

}

/** Delete expired organizations and their tenant rows; safe to call repeatedly. */
export async function cleanupExpiredDemoOrganizations(repos: RepositoryFactory, now = Date.now()) {
  const institutions = await repos.get("institutions").findAll();
  const expired = institutions.filter((institution) =>
    institution.demoExpiresAt && Date.parse(institution.demoExpiresAt) <= now,
  );
  for (const institution of expired) await removeOrganizationData(repos, institution.id);
  return expired.length;
}
