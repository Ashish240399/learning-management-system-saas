import type { CollectionName } from "./domain/types";
import { COLLECTIONS } from "./domain/types";
import { EventBus } from "./infrastructure/event-bus";
import { BrowserLocalStorage, InMemoryStore, type KeyValueStore } from "./infrastructure/key-value-store";
import type { RepositoryFactory } from "./repositories/repository";
import { KeyValueRepositoryFactory } from "./repositories/key-value-repository";
import { HttpRepositoryFactory } from "./repositories/http-repository";
import { TenantContext } from "./services/tenant-context";
import { AuthService } from "./services/auth.service";
import { InstitutionService } from "./services/institution.service";
import { PeopleService } from "./services/people.service";
import { AttendanceService, ClassService, CurriculumService, SubjectService, TimetableService } from "./services/academics.service";
import { AssignmentService, ExamResultService, ExamService, GradebookService, PortfolioService, SubmissionService } from "./services/assessment.service";
import { AdmissionService, AnnouncementService, FeeService, LibraryService, LoanService, MessageService } from "./services/operations.service";
import { PlatformService, ReportService } from "./services/analytics.service";
import { SchedulingService } from "./services/scheduling.service";
import { NotificationService } from "./services/notification.service";
import { MarkCorrectionService, MarkHistoryService, ResultControlService } from "./services/result-control.service";
import { DemoSeeder } from "./seed/demo-seeder";
import { runMigrations } from "./seed/migrations";
import { SubjectCatalogService, SubjectManagementService } from "./services/subject-management.service";

export type DataDriver = "local" | "memory" | "api";

/**
 * Composition root. This is the ONLY place that knows which concrete storage
 * driver is in use. Services receive abstractions (IRepository, KeyValueStore)
 * through their constructors, so switching from localStorage to a REST API or a
 * database is a one-line change here (or an env var).
 */
export class ServiceContainer {
  readonly events = new EventBus();
  readonly tenant = new TenantContext();

  readonly auth: AuthService;
  readonly institutions: InstitutionService;
  readonly platform: PlatformService;
  readonly people: PeopleService;
  readonly classes: ClassService;
  readonly subjects: SubjectService;
  readonly attendance: AttendanceService;
  readonly timetable: TimetableService;
  readonly scheduling: SchedulingService;
  readonly curriculum: CurriculumService;
  readonly submissions: SubmissionService;
  readonly assignments: AssignmentService;
  readonly gradebook: GradebookService;
  readonly exams: ExamService;
  readonly notifications: NotificationService;
  readonly results: ResultControlService;
  readonly portfolio: PortfolioService;
  readonly announcements: AnnouncementService;
  readonly messages: MessageService;
  readonly fees: FeeService;
  readonly library: LibraryService;
  readonly admissions: AdmissionService;
  readonly reports: ReportService;
  readonly subjectAdmin: SubjectManagementService;

  private bootPromise: Promise<void> | null = null;

  constructor(
    readonly repos: RepositoryFactory,
    private readonly sessionStore: KeyValueStore,
  ) {
    const { events, tenant } = this;
    const r = repos;

    this.auth = new AuthService(r.get("users"), r.get("institutions"), sessionStore, tenant, events);
    this.institutions = new InstitutionService(r.get("institutions"), events, r.get("users"));
    this.platform = new PlatformService(r.get("institutions"), r.get("users"));
    this.people = new PeopleService(r.get("users"), events, tenant);
    this.classes = new ClassService(r.get("classes"), events, tenant);
    this.subjects = new SubjectService(r.get("subjects"), events, tenant);
    this.attendance = new AttendanceService(r.get("attendance"), events, tenant);
    this.timetable = new TimetableService(r.get("timetable"), events, tenant);
    this.scheduling = new SchedulingService(this.timetable, this.subjects);
    this.curriculum = new CurriculumService(r.get("units"), events, tenant);
    this.submissions = new SubmissionService(r.get("submissions"), events, tenant);
    this.assignments = new AssignmentService(r.get("assignments"), events, tenant, this.submissions);
    this.gradebook = new GradebookService(this.assignments, this.submissions);
    this.exams = new ExamService(r.get("exams"), events, tenant, new ExamResultService(r.get("examResults"), events, tenant));
    this.notifications = new NotificationService(r.get("notifications"), events, tenant);
    this.results = new ResultControlService(
      this.exams, new MarkCorrectionService(r.get("markCorrections"), events, tenant), new MarkHistoryService(r.get("markHistory"), events, tenant),
      this.notifications, r.get("users"), tenant, this.subjects,
    );
    this.portfolio = new PortfolioService(r.get("portfolio"), events, tenant);
    this.announcements = new AnnouncementService(r.get("announcements"), events, tenant);
    this.messages = new MessageService(r.get("messages"), events, tenant);
    this.fees = new FeeService(r.get("invoices"), events, tenant);
    this.library = new LibraryService(r.get("books"), events, tenant, new LoanService(r.get("loans"), events, tenant));
    this.admissions = new AdmissionService(r.get("admissions"), events, tenant);
    this.subjectAdmin = new SubjectManagementService(
      new SubjectCatalogService(r.get("subjectCatalog"), events, tenant),
      this.subjects, this.classes, this.timetable, this.assignments, this.submissions, this.exams, this.results, this.curriculum, this.portfolio,
    );
    this.reports = new ReportService(
      tenant, r.get("users"), r.get("attendance"), r.get("invoices"), r.get("admissions"),
      this.subjects, this.assignments, this.submissions, this.exams,
    );
  }

  /** Seed demo data when the store is empty. Safe to call many times. */
  bootstrap() {
    this.bootPromise ??= (async () => {
      const seeder = new DemoSeeder(this.repos);
      if (await seeder.isEmpty()) await seeder.run();
      await runMigrations(this.repos);
    })();
    return this.bootPromise;
  }

  /** Tenant-owned collections, used for cascading deletes. */
  tenantRepos() {
    const tenantCollections = COLLECTIONS.filter((c): c is Exclude<CollectionName, "institutions" | "users"> => c !== "institutions" && c !== "users");
    return tenantCollections.map((c) => this.repos.get(c));
  }

  async deleteInstitution(id: string) {
    await this.institutions.deleteWithData(id, this.tenantRepos() as never);
  }

  /** Wipe and re-seed (local drivers only). */
  async resetDemo() {
    if (this.repos instanceof KeyValueRepositoryFactory) this.repos.clear();
    this.auth.logout();
    this.bootPromise = null;
    await this.bootstrap();
    this.events.emit({ collection: "institutions", type: "reset" });
  }
}

export function createContainer(driver: DataDriver): ServiceContainer {
  switch (driver) {
    case "api":
      return new ServiceContainer(new HttpRepositoryFactory("/api/v1"), new BrowserLocalStorage());
    case "memory":
      return new ServiceContainer(new KeyValueRepositoryFactory(new InMemoryStore(), "memory"), new InMemoryStore());
    case "local":
    default: {
      const store = new BrowserLocalStorage();
      return new ServiceContainer(new KeyValueRepositoryFactory(store, "local"), store);
    }
  }
}

let browserContainer: ServiceContainer | null = null;

/** Browser singleton. Driver is chosen with NEXT_PUBLIC_DATA_DRIVER (default: local). */
export function getContainer(): ServiceContainer {
  if (!browserContainer) {
    const driver = (process.env.NEXT_PUBLIC_DATA_DRIVER as DataDriver | undefined) ?? "local";
    browserContainer = createContainer(driver);
  }
  return browserContainer;
}
