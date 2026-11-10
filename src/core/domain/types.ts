/**
 * Domain model (persistence-agnostic).
 *
 * Every record stored by a repository extends `BaseRecord`. Tenant owned
 * records additionally carry `institutionId` so that one physical database
 * can safely host many schools (row-level multi tenancy).
 */

export type ID = string;
export type ISODate = string; // yyyy-mm-dd
export type ISODateTime = string;

export interface BaseRecord {
  id: ID;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface TenantRecord extends BaseRecord {
  institutionId: ID;
}

/** Input accepted by `create` — server generated fields are optional. */
export type CreateInput<T extends BaseRecord> = Omit<T, "id" | "createdAt" | "updatedAt"> & Partial<Pick<T, "id">>;
export type UpdateInput<T extends BaseRecord> = Partial<Omit<T, "id" | "createdAt" | "updatedAt">>;
/** Tenant-scoped services inject `institutionId` automatically. */
export type TenantCreateInput<T extends TenantRecord> = Omit<CreateInput<T>, "institutionId"> & { institutionId?: ID };

// ───────────────────────────── Platform ─────────────────────────────

export type ModuleId =
  | "dashboard"
  | "people"
  | "classes"
  | "attendance"
  | "timetable"
  | "curriculum"
  | "assignments"
  | "gradebook"
  | "exams"
  | "portfolio"
  | "announcements"
  | "messages"
  | "fees"
  | "library"
  | "admissions"
  | "reports";

export type ModuleCategory = "core" | "planning" | "teaching" | "assessment" | "communication" | "administration" | "insights";

export type PlanId = "starter" | "growth" | "enterprise";
export type UseCaseId = "k12" | "preschool" | "coaching" | "college" | "custom";
export type InstitutionStatus = "active" | "trial" | "suspended";

export interface Institution extends BaseRecord {
  name: string;
  slug: string;
  type: UseCaseId;
  plan: PlanId;
  status: InstitutionStatus;
  enabledModules: ModuleId[];
  contactEmail: string;
  phone?: string;
  city?: string;
  country?: string;
  curriculum?: string; // CBSE, IB, ICSE, State board…
  academicYear: string;
  logoColor: string;
  seatLimit: number;
  trialEndsAt?: ISODate;
  /** Set only for temporary demo organizations; storage backends use it for cleanup. */
  demoExpiresAt?: ISODateTime;
  /** Set when the institution asks to keep its demo as a permanent account. */
  demoConversionRequestedAt?: ISODateTime;
}

// ───────────────────────────── People ─────────────────────────────

export type Role = "super_admin" | "admin" | "teacher" | "student" | "parent";

export interface User extends BaseRecord {
  institutionId?: ID; // undefined only for platform super admins
  name: string;
  email: string;
  /** Legacy demo password; successful API login migrates this value to passwordHash. */
  password?: string;
  passwordHash?: string;
  /** Monotonically increases when the server changes this user's password. */
  authVersion?: number;
  /** Temporary credentials require the user to choose a permanent password. */
  mustChangePassword?: boolean;
  /** Temporary credentials are rejected after this timestamp. */
  temporaryPasswordExpiresAt?: ISODateTime;
  /** Server-only AES-GCM ciphertext used to let admins recover a pending temporary password. */
  temporaryPasswordCiphertext?: string;
  /** Local demo driver only; removed by toPublicUser before returning a user to the UI. */
  temporaryPassword?: string;
  /** Set when the user asks an administrator for a password reset. */
  passwordResetRequestedAt?: ISODateTime;
  role: Role;
  phone?: string;
  status: "active" | "inactive";
  // student
  classId?: ID;
  rollNo?: string;
  admissionNo?: string;
  dateOfBirth?: ISODate;
  gender?: "male" | "female" | "other";
  // parent
  childIds?: ID[];
  // teacher
  designation?: string;
  subjects?: string[];
}

// ───────────────────────────── Academics ─────────────────────────────

export interface SchoolClass extends TenantRecord {
  name: string; // e.g. "Grade 6"
  section: string; // e.g. "A"
  grade: number;
  homeroomTeacherId?: ID;
  room?: string;
  capacity: number;
}

/** School-wide master list entry (e.g. "Mathematics", code "MAT"). */
export interface CatalogSubject extends TenantRecord {
  name: string;
  code: string;
  color: string;
  description?: string;
}

/** A subject as offered to one section (Grade 6 A Mathematics, taught by Priya). */
export interface Subject extends TenantRecord {
  name: string;
  code: string;
  classId: ID;
  /** Link to the master list; name and colour come from there. */
  catalogId?: ID;
  teacherId?: ID;
  color: string;
  weeklyPeriods: number;
  /** No longer taught: hidden from new work, history kept. */
  archived?: boolean;
}

export type AttendanceStatus = "present" | "absent" | "late" | "excused";
export interface AttendanceRecord extends TenantRecord {
  classId: ID;
  date: ISODate;
  entries: Record<ID, AttendanceStatus>;
  markedBy?: ID;
}

export type Weekday = 1 | 2 | 3 | 4 | 5 | 6;
export interface TimetableSlot extends TenantRecord {
  classId: ID;
  day: Weekday;
  period: number;
  subjectId: ID;
  room?: string;
}

export type UnitStatus = "draft" | "in_progress" | "published" | "completed";
export interface UnitPlan extends TenantRecord {
  subjectId: ID;
  title: string;
  framework: string; // IB PYP / MYP, CBSE, Cambridge…
  centralIdea?: string;
  objectives: string[];
  inquiryQuestions: string[];
  assessmentPlan?: string;
  resources?: string;
  startDate: ISODate;
  durationWeeks: number;
  status: UnitStatus;
  ownerId?: ID;
}

export type AssignmentStatus = "draft" | "published" | "closed";
export interface Assignment extends TenantRecord {
  subjectId: ID;
  classId: ID;
  title: string;
  instructions: string;
  type: "homework" | "project" | "quiz" | "worksheet";
  dueDate: ISODate;
  maxPoints: number;
  status: AssignmentStatus;
  createdBy?: ID;
}

export interface Submission extends TenantRecord {
  assignmentId: ID;
  studentId: ID;
  content: string;
  submittedAt?: ISODateTime;
  status: "pending" | "submitted" | "graded" | "returned";
  score?: number;
  feedback?: string;
  gradedBy?: ID;
}

export interface Exam extends TenantRecord {
  name: string;
  term: string;
  classId: ID;
  subjectId: ID;
  date: ISODate;
  maxMarks: number;
  status: "scheduled" | "completed" | "published";
  /** Published results are locked; an admin can temporarily unlock them for editing. */
  editUnlocked?: boolean;
}

export interface ExamResult extends TenantRecord {
  examId: ID;
  studentId: ID;
  marks: number;
  remarks?: string;
}

/** A teacher's request to change a mark on a published (locked) exam. */
export interface MarkCorrection extends TenantRecord {
  examId: ID;
  studentId: ID;
  oldMarks: number | null;
  newMarks: number;
  reason: string;
  status: "pending" | "approved" | "rejected";
  requestedBy: ID;
  reviewedBy?: ID;
  reviewedAt?: ISODateTime;
  reviewNote?: string;
}

/** Audit log entry for every mark change made after results were published. */
export interface MarkChange extends TenantRecord {
  examId: ID;
  studentId: ID;
  oldMarks: number | null;
  newMarks: number | null;
  reason: string;
  changedBy: ID;
  source: "correction" | "unlocked_edit";
  correctionId?: ID;
}

export interface PortfolioPost extends TenantRecord {
  studentId: ID;
  authorId: ID;
  subjectId?: ID;
  title: string;
  body: string;
  kind: "note" | "photo" | "reflection" | "achievement";
  tags: string[];
  visibleToFamily: boolean;
  likes: number;
}

// ───────────────────────────── Communication ─────────────────────────────

export type Audience = "everyone" | "teachers" | "students" | "parents";
export interface Announcement extends TenantRecord {
  title: string;
  body: string;
  audience: Audience;
  classId?: ID;
  pinned: boolean;
  authorId?: ID;
  publishedAt: ISODateTime;
}

export interface AppNotification extends TenantRecord {
  userId: ID;
  title: string;
  body: string;
  link?: string;
  kind: "result" | "correction" | "info";
  read: boolean;
}

export interface Message extends TenantRecord {
  threadId: string;
  fromId: ID;
  toId: ID;
  body: string;
  read: boolean;
}

// ───────────────────────────── Administration ─────────────────────────────

export type InvoiceStatus = "unpaid" | "partial" | "paid" | "overdue";
export interface FeeInvoice extends TenantRecord {
  studentId: ID;
  title: string;
  category: "tuition" | "transport" | "activity" | "exam" | "other";
  amount: number;
  paidAmount: number;
  dueDate: ISODate;
  status: InvoiceStatus;
  paidAt?: ISODateTime;
}

export interface LibraryBook extends TenantRecord {
  title: string;
  author: string;
  isbn?: string;
  category: string;
  totalCopies: number;
  availableCopies: number;
}

export interface BookLoan extends TenantRecord {
  bookId: ID;
  borrowerId: ID;
  issuedAt: ISODate;
  dueAt: ISODate;
  returnedAt?: ISODate;
}

export type AdmissionStage = "enquiry" | "applied" | "assessment" | "offered" | "enrolled" | "rejected";
export interface Admission extends TenantRecord {
  studentName: string;
  gradeApplying: string;
  guardianName: string;
  phone: string;
  email?: string;
  source: "website" | "walk_in" | "referral" | "campaign";
  stage: AdmissionStage;
  notes?: string;
}

/** Map of every persisted collection → record type. Repositories are keyed by it. */
export interface CollectionMap {
  institutions: Institution;
  users: User;
  classes: SchoolClass;
  subjectCatalog: CatalogSubject;
  subjects: Subject;
  attendance: AttendanceRecord;
  timetable: TimetableSlot;
  units: UnitPlan;
  assignments: Assignment;
  submissions: Submission;
  exams: Exam;
  examResults: ExamResult;
  markCorrections: MarkCorrection;
  markHistory: MarkChange;
  notifications: AppNotification;
  portfolio: PortfolioPost;
  announcements: Announcement;
  messages: Message;
  invoices: FeeInvoice;
  books: LibraryBook;
  loans: BookLoan;
  admissions: Admission;
}
export type CollectionName = keyof CollectionMap;
export const COLLECTIONS: CollectionName[] = [
  "institutions", "users", "classes", "subjectCatalog", "subjects", "attendance", "timetable", "units", "assignments",
  "submissions", "exams", "examResults", "markCorrections", "markHistory", "notifications", "portfolio", "announcements", "messages", "invoices", "books", "loans", "admissions",
];
