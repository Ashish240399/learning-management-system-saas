import type {
  Admission, Announcement, Assignment, AttendanceRecord, AttendanceStatus, BookLoan, CreateInput, Exam, ExamResult, FeeInvoice, Institution,
  LibraryBook, Message, ModuleId, PlanId, PortfolioPost, SchoolClass, Subject, Submission, TimetableSlot, UnitPlan, UseCaseId, User, Weekday,
} from "../domain/types";
import type { RepositoryFactory } from "../repositories/repository";
import { generateId } from "../infrastructure/id";
import { ModuleCatalog, USE_CASES } from "../modules/catalog";
import { addDays, parseISODate } from "../infrastructure/dates";

/** Deterministic PRNG so every fresh demo looks the same. */
class Random {
  constructor(private seed: number) {}
  next() {
    this.seed = (this.seed * 1664525 + 1013904223) % 4294967296;
    return this.seed / 4294967296;
  }
  int(min: number, max: number) {
    return Math.floor(this.next() * (max - min + 1)) + min;
  }
  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length)];
  }
  chance(p: number) {
    return this.next() < p;
  }
}

const FIRST = ["Aarav", "Vivaan", "Aditya", "Vihaan", "Arjun", "Sai", "Reyansh", "Ayaan", "Krishna", "Ishaan", "Ananya", "Diya", "Aadhya", "Saanvi", "Myra", "Anika", "Kiara", "Isha", "Meera", "Riya", "Kabir", "Advik", "Rudra", "Zara", "Navya", "Tara", "Aryan", "Dhruv", "Nisha", "Pari", "Yash", "Kavya", "Rohan", "Sara", "Neel", "Aisha", "Om", "Jiya", "Veer", "Mira"];
const LAST = ["Sharma", "Verma", "Patel", "Reddy", "Iyer", "Nair", "Gupta", "Singh", "Kapoor", "Mehta", "Rao", "Joshi", "Das", "Khan", "Menon", "Chopra", "Bose", "Pillai", "Malhotra", "Kulkarni"];
const SUBJECT_COLORS = ["#6366f1", "#10b981", "#f59e0b", "#ec4899", "#0ea5e9", "#8b5cf6", "#14b8a6", "#ef4444"];

const day = (offset: number) => addDays(offset);
const dateTime = (offset: number, hour = 9) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};

interface InstitutionBlueprint {
  name: string;
  slug: string;
  type: UseCaseId;
  plan: PlanId;
  status: Institution["status"];
  curriculum: string;
  city: string;
  color: string;
  domain: string;
  classes: { name: string; section: string; grade: number }[];
  subjects: string[];
  teachers: { name: string; designation: string; email?: string }[];
  studentsPerClass: number;
  admin: { name: string; email: string };
  demoStudentEmail?: string;
  demoParentEmail?: string;
  extraModules?: ModuleId[];
}

const BLUEPRINTS: InstitutionBlueprint[] = [
  {
    name: "Greenwood International School", slug: "greenwood", type: "k12", plan: "enterprise", status: "active", curriculum: "CBSE", city: "Bengaluru",
    color: "#6366f1", domain: "greenwood.edu",
    classes: [
      { name: "Grade 6", section: "A", grade: 6 },
      { name: "Grade 6", section: "B", grade: 6 },
      { name: "Grade 7", section: "A", grade: 7 },
      { name: "Grade 8", section: "A", grade: 8 },
    ],
    subjects: ["Mathematics", "Science", "English", "Social Studies", "Hindi", "Computer Science"],
    teachers: [
      { name: "Priya Sharma", designation: "Mathematics Teacher", email: "teacher@greenwood.edu" },
      { name: "Rahul Verma", designation: "Science Teacher" },
      { name: "Anita Desai", designation: "English Teacher" },
      { name: "Suresh Iyer", designation: "Social Studies Teacher" },
      { name: "Kavita Joshi", designation: "Hindi Teacher" },
      { name: "Arvind Menon", designation: "Computer Science Teacher" },
    ],
    studentsPerClass: 12,
    admin: { name: "Meenakshi Rao", email: "admin@greenwood.edu" },
    demoStudentEmail: "student@greenwood.edu",
    demoParentEmail: "parent@greenwood.edu",
  },
  {
    name: "Little Sprouts Preschool", slug: "little-sprouts", type: "preschool", plan: "growth", status: "active", curriculum: "Montessori", city: "Pune",
    color: "#10b981", domain: "littlesprouts.edu",
    classes: [
      { name: "Nursery", section: "Sunflower", grade: 0 },
      { name: "Kindergarten", section: "Tulip", grade: 1 },
    ],
    subjects: ["Literacy", "Numeracy", "Art & Craft", "Music & Movement"],
    teachers: [
      { name: "Sunita Kapoor", designation: "Lead Educator" },
      { name: "Farah Khan", designation: "Early Years Educator" },
    ],
    studentsPerClass: 8,
    admin: { name: "Nandini Kulkarni", email: "admin@littlesprouts.edu" },
  },
  {
    name: "Apex Coaching Academy", slug: "apex", type: "coaching", plan: "growth", status: "trial", curriculum: "JEE / NEET", city: "Kota",
    color: "#f59e0b", domain: "apex.edu",
    classes: [
      { name: "JEE 2027", section: "Batch A", grade: 11 },
      { name: "NEET 2027", section: "Batch A", grade: 11 },
    ],
    subjects: ["Physics", "Chemistry", "Mathematics", "Biology"],
    teachers: [
      { name: "Vikram Malhotra", designation: "Physics Faculty" },
      { name: "Deepa Pillai", designation: "Chemistry Faculty" },
      { name: "Manoj Gupta", designation: "Mathematics Faculty" },
    ],
    studentsPerClass: 10,
    admin: { name: "Rakesh Chopra", email: "admin@apex.edu" },
  },
];

const UNIT_LIBRARY: Record<string, { title: string; centralIdea: string; objectives: string[]; questions: string[] }[]> = {
  Mathematics: [
    { title: "Ratios & Proportions in Daily Life", centralIdea: "Proportional reasoning helps us compare and make fair decisions.", objectives: ["Express relationships as ratios", "Solve unitary method problems", "Apply proportions to recipes and maps"], questions: ["Where do we see ratios around us?", "How can proportions help us share fairly?"] },
    { title: "Exploring Integers", centralIdea: "Numbers below zero describe real situations like temperature and money.", objectives: ["Represent integers on a number line", "Add and subtract integers", "Model real contexts with integers"], questions: ["What does a negative number mean?", "How do opposites cancel?"] },
  ],
  Science: [
    { title: "Living Organisms & Habitats", centralIdea: "Organisms adapt to the environment in which they live.", objectives: ["Classify habitats", "Explain adaptations", "Investigate local biodiversity"], questions: ["Why can't a camel live in the sea?", "How do humans change habitats?"] },
    { title: "Light, Shadows & Reflection", centralIdea: "Light travels in straight lines and interacts with materials.", objectives: ["Distinguish luminous / non-luminous objects", "Form shadows", "Observe reflection"], questions: ["Why do shadows change during the day?"] },
  ],
  English: [
    { title: "Stories that Shape Us", centralIdea: "Stories reflect the values and cultures of people.", objectives: ["Identify narrative elements", "Write a personal narrative", "Present a story orally"], questions: ["Why do people tell stories?", "How does a story change when retold?"] },
  ],
  "Social Studies": [
    { title: "Early Civilisations", centralIdea: "Rivers enabled the growth of the first civilisations.", objectives: ["Locate river valley civilisations", "Compare town planning", "Analyse artefacts"], questions: ["Why did people settle near rivers?"] },
  ],
};

const BOOKS: [string, string, string][] = [
  ["Wings of Fire", "A. P. J. Abdul Kalam", "Biography"], ["The Jungle Book", "Rudyard Kipling", "Fiction"], ["Malgudi Days", "R. K. Narayan", "Fiction"],
  ["Harry Potter and the Philosopher's Stone", "J. K. Rowling", "Fiction"], ["A Brief History of Time", "Stephen Hawking", "Science"],
  ["The Diary of a Young Girl", "Anne Frank", "Biography"], ["Wonder", "R. J. Palacio", "Fiction"], ["Charlotte's Web", "E. B. White", "Fiction"],
  ["The Discovery of India", "Jawaharlal Nehru", "History"], ["Matilda", "Roald Dahl", "Fiction"], ["Panchatantra", "Vishnu Sharma", "Folk Tales"],
  ["The Story of My Experiments with Truth", "M. K. Gandhi", "Biography"], ["Cosmos", "Carl Sagan", "Science"], ["Ignited Minds", "A. P. J. Abdul Kalam", "Non-fiction"],
  ["The Secret Garden", "Frances Hodgson Burnett", "Fiction"], ["NCERT Mathematics Exemplar", "NCERT", "Reference"],
];

export class DemoSeeder {
  private rnd = new Random(42);

  constructor(private readonly repos: RepositoryFactory) {}

  async isEmpty() {
    return (await this.repos.get("institutions").count()) === 0;
  }

  async run() {
    await this.repos.get("users").create({
      name: "Platform Owner", email: "super@campusly.app", password: "demo123", role: "super_admin", status: "active", designation: "Founder",
    });
    for (const bp of BLUEPRINTS) await this.seedInstitution(bp);
  }

  private async seedInstitution(bp: InstitutionBlueprint) {
    const r = this.rnd;
    const instId = generateId("inst");
    const useCase = USE_CASES.find((u) => u.id === bp.type)!;
    const modules = ModuleCatalog.resolve([...useCase.modules, ...(bp.extraModules ?? [])]).filter((m) => ModuleCatalog.planIncludes(bp.plan, m));
    const has = (m: ModuleId) => modules.includes(m);
    const year = new Date().getFullYear();

    await this.repos.get("institutions").create({
      id: instId, name: bp.name, slug: bp.slug, type: bp.type, plan: bp.plan, status: bp.status, enabledModules: modules,
      contactEmail: bp.admin.email, phone: "+91 98450 12345", city: bp.city, country: "India", curriculum: bp.curriculum,
      academicYear: `${year}-${String(year + 1).slice(2)}`, logoColor: bp.color, seatLimit: ModuleCatalog.plan(bp.plan).seatLimit,
      trialEndsAt: bp.status === "trial" ? day(10) : undefined,
    });

    const base = { institutionId: instId };
    const users: CreateInput<User>[] = [];
    const adminId = generateId("usr");
    users.push({ ...base, id: adminId, name: bp.admin.name, email: bp.admin.email, password: "demo123", role: "admin", status: "active", designation: "Principal" });

    const teachers = bp.teachers.map((t, i) => ({
      ...base, id: generateId("usr"), name: t.name, designation: t.designation, role: "teacher" as const, status: "active" as const, password: "demo123",
      email: t.email ?? `${t.name.split(" ")[0].toLowerCase()}@${bp.domain}`, phone: `+91 98${String(10000000 + i * 7919).slice(0, 8)}`,
      subjects: [bp.subjects[i % bp.subjects.length]],
    }));
    users.push(...teachers);

    // Classes
    const classes: CreateInput<SchoolClass>[] = bp.classes.map((c, i) => ({
      ...base, id: generateId("cls"), ...c, capacity: 30, room: `R-${101 + i}`, homeroomTeacherId: teachers[i % teachers.length].id,
    }));

    // School-wide subject list.
    const catalog = bp.subjects.map((name, i) => ({
      ...base, id: generateId("cat"), name, color: SUBJECT_COLORS[i % SUBJECT_COLORS.length],
      code: name.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase(),
    }));

    // Subjects: one per class × subject; the teacher index follows the subject index.
    const subjects: CreateInput<Subject>[] = [];
    for (const c of classes) {
      bp.subjects.forEach((s, i) => {
        if (bp.type === "coaching" && ((c.name.startsWith("JEE") && s === "Biology") || (c.name.startsWith("NEET") && s === "Mathematics"))) return;
        subjects.push({
          ...base, id: generateId("sub"), name: s, code: `${catalog[i].code}${c.grade}${c.section.slice(0, 1).toUpperCase()}`, classId: c.id!, catalogId: catalog[i].id,
          teacherId: teachers[i % teachers.length].id, color: SUBJECT_COLORS[i % SUBJECT_COLORS.length], weeklyPeriods: 5,
        });
      });
    }

    // Students + parents
    const students: (CreateInput<User> & { id: string })[] = [];
    const parents: CreateInput<User>[] = [];
    let n = 0;
    for (const c of classes) {
      for (let k = 0; k < bp.studentsPerClass; k++) {
        const isDemo = n === 0 && !!bp.demoStudentEmail;
        const first = isDemo ? "Aarav" : r.pick(FIRST);
        const last = isDemo ? "Patel" : r.pick(LAST);
        const id = generateId("usr");
        const slug = `${first}.${last}${n}`.toLowerCase();
        students.push({
          ...base, id, name: `${first} ${last}`, role: "student", status: "active", password: "demo123",
          email: isDemo ? bp.demoStudentEmail! : `${slug}@${bp.domain}`, classId: c.id, rollNo: String(k + 1).padStart(2, "0"),
          admissionNo: `${bp.slug.slice(0, 3).toUpperCase()}${year}${String(n + 1).padStart(3, "0")}`,
          gender: r.chance(0.5) ? "male" : "female", dateOfBirth: `${year - 5 - c.grade - 1}-${String(r.int(1, 12)).padStart(2, "0")}-${String(r.int(1, 28)).padStart(2, "0")}`,
        });
        if (isDemo || r.chance(0.35)) {
          const parentFirst = isDemo ? "Rohan" : r.pick(["Rajesh", "Sunil", "Pooja", "Neha", "Amit", "Kiran", "Lakshmi", "Sanjay", "Asha", "Vikas"]);
          parents.push({
            ...base, id: generateId("usr"), name: `${parentFirst} ${last}`, role: "parent", status: "active", password: "demo123",
            email: isDemo ? bp.demoParentEmail! : `parent.${slug}@${bp.domain}`, childIds: [id], phone: `+91 99${String(10000000 + n * 104729).slice(0, 8)}`,
          });
        }
        n++;
      }
    }
    users.push(...students, ...parents);
    await this.repos.get("users").createMany(users);
    await this.repos.get("classes").createMany(classes);
    await this.repos.get("subjectCatalog").createMany(catalog);
    await this.repos.get("subjects").createMany(subjects);

    const studentsOf = (classId: string) => students.filter((s) => s.classId === classId);
    const subjectsOf = (classId: string) => subjects.filter((s) => s.classId === classId);

    // Attendance – last ~4 school weeks; today marked for all but the first class.
    if (has("attendance")) {
      const recs: CreateInput<AttendanceRecord>[] = [];
      for (let offset = -28; offset <= 0; offset++) {
        const date = day(offset);
        if (parseISODate(date).getDay() === 0) continue;
        classes.forEach((c, ci) => {
          if (offset === 0 && ci === 0) return;
          const entries: Record<string, AttendanceStatus> = {};
          for (const s of studentsOf(c.id!)) {
            const x = r.next();
            entries[s.id] = x < 0.88 ? "present" : x < 0.94 ? "late" : x < 0.98 ? "absent" : "excused";
          }
          recs.push({ ...base, classId: c.id!, date, entries, markedBy: c.homeroomTeacherId });
        });
      }
      await this.repos.get("attendance").createMany(recs);
    }

    // Timetable – Mon..Sat, rotating subjects without ever double-booking a teacher.
    if (has("timetable")) {
      const slots: CreateInput<TimetableSlot>[] = [];
      for (let d = 1 as Weekday; d <= 6; d = (d + 1) as Weekday) {
        const periods = d === 6 || bp.type === "preschool" ? 4 : 7;
        for (let p = 1; p <= periods; p++) {
          const busy = new Set<string>();
          classes.forEach((c, ci) => {
            const subs = subjectsOf(c.id!);
            for (let k = 0; k < subs.length; k++) {
              const subj = subs[(p + d + ci + k) % subs.length];
              if (subj.teacherId && busy.has(subj.teacherId)) continue;
              if (subj.teacherId) busy.add(subj.teacherId);
              slots.push({ ...base, classId: c.id!, day: d, period: p, subjectId: subj.id!, room: c.room });
              break;
            }
          });
        }
      }
      await this.repos.get("timetable").createMany(slots);
    }

    // Curriculum units
    if (has("curriculum")) {
      const units: CreateInput<UnitPlan>[] = [];
      const statuses: UnitPlan["status"][] = ["completed", "in_progress", "published", "draft"];
      for (const s of subjects.filter((x) => x.classId === classes[0].id || x.classId === classes[2]?.id)) {
        (UNIT_LIBRARY[s.name] ?? []).forEach((u, i) => {
          units.push({
            ...base, subjectId: s.id!, title: u.title, framework: bp.curriculum, centralIdea: u.centralIdea, objectives: u.objectives,
            inquiryQuestions: u.questions, assessmentPlan: "Formative: exit tickets & peer review. Summative: project presentation with rubric.",
            resources: "Textbook chapters, lab kit, curated videos", startDate: day(-40 + i * 35), durationWeeks: 5, status: statuses[(i + units.length) % statuses.length],
            ownerId: s.teacherId,
          });
        });
      }
      await this.repos.get("units").createMany(units);
    }

    // Assignments + submissions
    if (has("assignments")) {
      const assignments: CreateInput<Assignment>[] = [];
      const submissions: CreateInput<Submission>[] = [];
      const kinds: Assignment["type"][] = ["homework", "worksheet", "project", "quiz"];
      const titles: Record<Assignment["type"], string[]> = {
        homework: ["Practice set", "Chapter review questions", "Reading log"],
        worksheet: ["Concept worksheet", "Skill builder"],
        project: ["Research project", "Model making", "Group presentation"],
        quiz: ["Quick check quiz", "Vocabulary quiz"],
      };
      for (const s of subjects) {
        for (let i = 0; i < 3; i++) {
          const type = kinds[(i + s.name.length) % kinds.length];
          const dueOffset = i === 0 ? -14 : i === 1 ? -3 : 5;
          const id = generateId("asg");
          const maxPoints = type === "project" ? 50 : type === "quiz" ? 10 : 20;
          assignments.push({
            ...base, id, subjectId: s.id!, classId: s.classId, title: `${s.name}: ${r.pick(titles[type])}`, type, maxPoints,
            instructions: "Complete the tasks described in class. Show your working and submit before the due date. Reach out if you need help!",
            dueDate: day(dueOffset), status: "published", createdBy: s.teacherId,
          });
          for (const st of studentsOf(s.classId)) {
            if (dueOffset > 0 && !r.chance(0.25)) continue;
            if (dueOffset < 0 && r.chance(0.08)) continue;
            const graded = dueOffset === -14 || (dueOffset === -3 && r.chance(0.5));
            submissions.push({
              ...base, assignmentId: id, studentId: st.id, content: "Here is my work. I found the second part challenging but interesting.",
              submittedAt: dateTime(dueOffset - r.int(0, 2), 18), status: graded ? "graded" : "submitted",
              score: graded ? Math.max(0, Math.min(maxPoints, Math.round(maxPoints * (0.55 + r.next() * 0.45)))) : undefined,
              feedback: graded ? r.pick(["Great effort!", "Well reasoned — check your units.", "Excellent presentation.", "Good work, revise question 3."]) : undefined,
              gradedBy: graded ? s.teacherId : undefined,
            });
          }
        }
      }
      await this.repos.get("assignments").createMany(assignments);
      await this.repos.get("submissions").createMany(submissions);
    }

    // Exams + results
    if (has("exams")) {
      const exams: CreateInput<Exam>[] = [];
      const results: CreateInput<ExamResult>[] = [];
      for (const s of subjects) {
        const ut = generateId("exm");
        exams.push({ ...base, id: ut, name: bp.type === "coaching" ? "Weekly Test 1" : "Unit Test 1", term: "Term 1", classId: s.classId, subjectId: s.id!, date: day(-20), maxMarks: 50, status: "published" });
        for (const st of studentsOf(s.classId)) results.push({ ...base, examId: ut, studentId: st.id, marks: r.int(22, 50) });
        exams.push({ ...base, name: bp.type === "coaching" ? "Mock Test" : "Mid-Term Examination", term: "Term 1", classId: s.classId, subjectId: s.id!, date: day(12 + (subjects.indexOf(s) % 6)), maxMarks: 100, status: "scheduled" });
      }
      await this.repos.get("exams").createMany(exams);
      await this.repos.get("examResults").createMany(results);

      // Demo: one pending correction on a published (locked) exam, awaiting the admin.
      if (bp.demoStudentEmail) {
        const exam = exams[0];
        const result = results.find((x) => x.examId === exam.id && x.studentId !== students[0].id);
        if (result) {
          const newMarks = Math.min(exam.maxMarks!, result.marks + 4);
          await this.repos.get("markCorrections").create({
            ...base, examId: exam.id!, studentId: result.studentId, oldMarks: result.marks, newMarks,
            reason: "Totalling error — question 7 was marked but not added to the total.", status: "pending", requestedBy: teachers[0].id,
          });
          await this.repos.get("notifications").create({
            ...base, userId: adminId, kind: "correction", read: false, link: "/app/exams",
            title: "Mark correction requested", body: `${teachers[0].name} asked to change a mark in "${subjects[0].name} — ${exam.name}" (${result.marks} → ${newMarks}).`,
          });
        }
      }
    }

    // Portfolio
    if (has("portfolio")) {
      const posts: CreateInput<PortfolioPost>[] = [];
      const ideas = [
        ["Built a solar oven!", "Today we explored how heat from the sun can be trapped. Our group's oven melted chocolate in 12 minutes.", "achievement", ["science", "inquiry"]],
        ["Reflection on teamwork", "I learned that listening to everyone's ideas makes our project better. Next time I will help plan the timeline.", "reflection", ["ATL", "collaboration"]],
        ["Story map of our class book", "Created a story map showing the setting, characters and the turning point.", "note", ["english", "literacy"]],
        ["Fractions with pizza", "Used paper pizzas to show equivalent fractions and explained them to a partner.", "photo", ["math", "hands-on"]],
        ["Nature walk observations", "Spotted 6 kinds of leaves and sorted them by shape and edge.", "photo", ["environment", "observation"]],
        ["Painted the monsoon", "A watercolour painting inspired by the first rain of the season.", "achievement", ["art", "expression"]],
      ] as const;
      for (const c of classes.slice(0, 2)) {
        studentsOf(c.id!).slice(0, 6).forEach((st, i) => {
          const [title, body, kind, tags] = ideas[i % ideas.length];
          posts.push({
            ...base, studentId: st.id, authorId: c.homeroomTeacherId!, title, body, kind, tags: [...tags], visibleToFamily: true, likes: r.int(0, 9),
            subjectId: subjectsOf(c.id!)[i % subjectsOf(c.id!).length]?.id,
          });
        });
      }
      await this.repos.get("portfolio").createMany(posts);
    }

    // Announcements
    if (has("announcements")) {
      const items: CreateInput<Announcement>[] = [
        { ...base, title: "Annual Sports Day on Saturday", body: "Students should report by 7:30 AM in sports uniform. Parents are warmly invited to cheer from the stands.", audience: "everyone", pinned: true, authorId: adminId, publishedAt: dateTime(-1) },
        { ...base, title: "Parent–Teacher Meeting", body: "PTM for all grades will be held next Friday between 9 AM and 1 PM. Please book your slot with the class teacher.", audience: "parents", pinned: false, authorId: adminId, publishedAt: dateTime(-3) },
        { ...base, title: "Staff meeting: assessment moderation", body: "All teachers to bring sample graded work for moderation in the staff room at 3:30 PM.", audience: "teachers", pinned: false, authorId: adminId, publishedAt: dateTime(-2) },
        { ...base, title: "Library week – read & win!", body: "Borrow 3 books this week and stand a chance to win a book voucher.", audience: "students", pinned: false, authorId: adminId, publishedAt: dateTime(-5) },
        { ...base, title: "Holiday: Founders' Day", body: "The institution will remain closed on Monday on account of Founders' Day.", audience: "everyone", pinned: false, authorId: adminId, publishedAt: dateTime(-8) },
      ];
      await this.repos.get("announcements").createMany(items);
    }

    // Messages between the first teacher and a few parents
    if (has("messages")) {
      const msgs: CreateInput<Message>[] = [];
      const teacher = teachers[0];
      parents.slice(0, 3).forEach((p, i) => {
        const threadId = [teacher.id, p.id!].sort().join("__");
        msgs.push(
          { ...base, threadId, fromId: p.id!, toId: teacher.id, body: "Good morning ma'am, could you share how my child is doing in class?", read: true },
          { ...base, threadId, fromId: teacher.id, toId: p.id!, body: "Good morning! Very well — participation has improved a lot. A little more practice on word problems will help.", read: i !== 0 },
          { ...base, threadId, fromId: p.id!, toId: teacher.id, body: "Thank you, we will work on it at home.", read: i !== 0 },
        );
      });
      await this.repos.get("messages").createMany(msgs);
    }

    // Fees
    if (has("fees")) {
      const invoices: CreateInput<FeeInvoice>[] = [];
      const tuition = bp.type === "coaching" ? 45000 : bp.type === "preschool" ? 18000 : 32000;
      for (const st of students) {
        invoices.push({ ...base, studentId: st.id, title: "Term 1 Tuition Fee", category: "tuition", amount: tuition, paidAmount: tuition, dueDate: day(-60), status: "paid", paidAt: dateTime(-62) });
        const roll = r.next();
        const paid = roll < 0.55 ? tuition : roll < 0.75 ? Math.round(tuition / 2) : 0;
        const due = roll > 0.9 ? day(-5) : day(15);
        const inv = { amount: tuition, paidAmount: paid, dueDate: due };
        invoices.push({
          ...base, studentId: st.id, title: "Term 2 Tuition Fee", category: "tuition", ...inv,
          status: paid >= tuition ? "paid" : due < day(0) ? "overdue" : paid > 0 ? "partial" : "unpaid", paidAt: paid ? dateTime(-r.int(1, 10)) : undefined,
        });
        if (r.chance(0.4)) invoices.push({ ...base, studentId: st.id, title: "Transport – Quarter 2", category: "transport", amount: 6000, paidAmount: r.chance(0.6) ? 6000 : 0, dueDate: day(-2), status: "paid" });
      }
      for (const i of invoices) if (i.category === "transport") i.status = i.paidAmount >= i.amount ? "paid" : "overdue";
      await this.repos.get("invoices").createMany(invoices);
    }

    // Library
    if (has("library")) {
      const books: CreateInput<LibraryBook>[] = BOOKS.map(([title, author, category], i) => ({
        ...base, id: generateId("bok"), title, author, category, isbn: `978-81-${String(1000 + i * 37).padStart(4, "0")}-${i % 10}`, totalCopies: 3, availableCopies: 3,
      }));
      const loans: CreateInput<BookLoan>[] = [];
      for (let i = 0; i < 8; i++) {
        const book = books[i];
        const borrower = students[(i * 5) % students.length];
        const issued = -r.int(3, 25);
        book.availableCopies -= 1;
        loans.push({ ...base, bookId: book.id!, borrowerId: borrower.id, issuedAt: day(issued), dueAt: day(issued + 14) });
      }
      await this.repos.get("books").createMany(books);
      await this.repos.get("loans").createMany(loans);
    }

    // Admissions
    if (has("admissions")) {
      const stages: Admission["stage"][] = ["enquiry", "enquiry", "enquiry", "applied", "applied", "assessment", "offered", "enrolled", "enrolled", "rejected"];
      const sources: Admission["source"][] = ["website", "walk_in", "referral", "campaign"];
      const list: CreateInput<Admission>[] = Array.from({ length: 16 }, (_, i) => {
        const last = r.pick(LAST);
        return {
          ...base, studentName: `${r.pick(FIRST)} ${last}`, guardianName: `${r.pick(["Rajesh", "Pooja", "Amit", "Neha", "Sanjay"])} ${last}`,
          phone: `+91 97${String(10000000 + i * 7727).slice(0, 8)}`, gradeApplying: `Grade ${r.int(1, 9)}`, source: r.pick(sources), stage: stages[i % stages.length],
          email: `${last.toLowerCase()}${i}@mail.com`, notes: i % 3 === 0 ? "Sibling already studying with us." : undefined,
        };
      });
      await this.repos.get("admissions").createMany(list);
    }
  }
}
