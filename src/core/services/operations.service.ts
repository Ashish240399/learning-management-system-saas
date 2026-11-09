import { z } from "zod";
import type { Admission, Announcement, Audience, BookLoan, FeeInvoice, ID, LibraryBook, Message, Role } from "../domain/types";
import { ValidationError } from "../domain/errors";
import type { IRepository } from "../repositories/repository";
import type { EventBus } from "../infrastructure/event-bus";
import type { TenantContext } from "./tenant-context";
import { TenantCrudService } from "./base.service";
import { addDays, isoDate } from "../infrastructure/dates";

export class AnnouncementService extends TenantCrudService<Announcement> {
  protected readonly entityName = "Announcement";
  protected readonly schema = z.object({
    title: z.string().trim().min(3, "Title is too short"),
    body: z.string().trim().min(3, "Write a message"),
    audience: z.enum(["everyone", "teachers", "students", "parents"]),
  });

  static audiencesFor(role: Role): Audience[] {
    switch (role) {
      case "teacher":
        return ["everyone", "teachers"];
      case "student":
        return ["everyone", "students"];
      case "parent":
        return ["everyone", "parents"];
      default:
        return ["everyone", "teachers", "students", "parents"];
    }
  }

  async feed(role: Role) {
    const items = await this.list({ where: { audience: AnnouncementService.audiencesFor(role) }, orderBy: { field: "publishedAt", direction: "desc" } });
    return items.sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }

  togglePin(a: Announcement) {
    return this.update(a.id, { pinned: !a.pinned });
  }
}

export interface Conversation {
  threadId: string;
  otherId: ID;
  last: Message;
  unread: number;
}

export class MessageService extends TenantCrudService<Message> {
  protected readonly entityName = "Message";

  static threadOf(a: ID, b: ID) {
    return [a, b].sort().join("__");
  }

  async conversations(userId: ID): Promise<Conversation[]> {
    const all = await this.list({ orderBy: { field: "createdAt", direction: "asc" } });
    const mine = all.filter((m) => m.fromId === userId || m.toId === userId);
    const map = new Map<string, Conversation>();
    for (const m of mine) {
      const otherId = m.fromId === userId ? m.toId : m.fromId;
      const c = map.get(m.threadId) ?? { threadId: m.threadId, otherId, last: m, unread: 0 };
      c.last = m;
      if (m.toId === userId && !m.read) c.unread++;
      map.set(m.threadId, c);
    }
    return [...map.values()].sort((a, b) => b.last.createdAt.localeCompare(a.last.createdAt));
  }

  thread(userId: ID, otherId: ID) {
    return this.list({ where: { threadId: MessageService.threadOf(userId, otherId) }, orderBy: { field: "createdAt", direction: "asc" } });
  }

  async send(fromId: ID, toId: ID, body: string) {
    if (!body.trim()) throw new ValidationError("Message cannot be empty");
    return this.create({ threadId: MessageService.threadOf(fromId, toId), fromId, toId, body: body.trim(), read: false });
  }

  async markThreadRead(userId: ID, otherId: ID) {
    const msgs = await this.thread(userId, otherId);
    for (const m of msgs) if (m.toId === userId && !m.read) await this.update(m.id, { read: true });
  }
}

export interface FeeStats {
  billed: number;
  collected: number;
  outstanding: number;
  overdueCount: number;
  collectionRate: number;
}

export class FeeService extends TenantCrudService<FeeInvoice> {
  protected readonly entityName = "Invoice";
  protected readonly schema = z.object({
    title: z.string().trim().min(2, "Title is required"),
    studentId: z.string().min(1, "Choose a student"),
    amount: z.number().positive("Amount must be positive"),
    dueDate: z.string().min(1, "Due date is required"),
  });

  static statusFor(inv: Pick<FeeInvoice, "amount" | "paidAmount" | "dueDate">): FeeInvoice["status"] {
    if (inv.paidAmount >= inv.amount) return "paid";
    if (inv.dueDate < isoDate()) return "overdue";
    return inv.paidAmount > 0 ? "partial" : "unpaid";
  }

  async raise(input: Pick<FeeInvoice, "studentId" | "title" | "category" | "amount" | "dueDate">) {
    return this.create({ ...input, paidAmount: 0, status: FeeService.statusFor({ ...input, paidAmount: 0 }) });
  }

  /** Raise the same invoice for many students (e.g. a whole class). */
  async raiseBulk(studentIds: ID[], input: Pick<FeeInvoice, "title" | "category" | "amount" | "dueDate">) {
    const out: FeeInvoice[] = [];
    for (const studentId of studentIds) out.push(await this.raise({ ...input, studentId }));
    return out;
  }

  async recordPayment(id: ID, amount: number) {
    const inv = await this.get(id);
    const balance = inv.amount - inv.paidAmount;
    if (amount <= 0) throw new ValidationError("Payment must be greater than zero");
    if (amount > balance) throw new ValidationError(`Payment exceeds the balance of ${balance}`);
    const paidAmount = inv.paidAmount + amount;
    return this.update(id, { paidAmount, status: FeeService.statusFor({ ...inv, paidAmount }), paidAt: new Date().toISOString() });
  }

  forStudents(studentIds: ID[]) {
    return this.list({ where: { studentId: studentIds }, orderBy: { field: "dueDate", direction: "desc" } });
  }

  static stats(invoices: FeeInvoice[]): FeeStats {
    const billed = invoices.reduce((s, i) => s + i.amount, 0);
    const collected = invoices.reduce((s, i) => s + i.paidAmount, 0);
    return {
      billed,
      collected,
      outstanding: billed - collected,
      overdueCount: invoices.filter((i) => FeeService.statusFor(i) === "overdue").length,
      collectionRate: billed ? Math.round((collected / billed) * 100) : 0,
    };
  }
}

export class LoanService extends TenantCrudService<BookLoan> {
  protected readonly entityName = "Loan";
}

export class LibraryService extends TenantCrudService<LibraryBook> {
  protected readonly entityName = "Book";
  protected readonly schema = z.object({
    title: z.string().trim().min(1, "Title is required"),
    author: z.string().trim().min(1, "Author is required"),
    totalCopies: z.number().int().min(1),
  });

  constructor(
    repo: IRepository<LibraryBook>,
    events: EventBus,
    tenant: TenantContext,
    readonly loans: LoanService,
  ) {
    super(repo, events, tenant);
  }

  addBook(input: Pick<LibraryBook, "title" | "author" | "isbn" | "category" | "totalCopies">) {
    return this.create({ ...input, availableCopies: input.totalCopies });
  }

  async issue(bookId: ID, borrowerId: ID, days = 14) {
    const book = await this.get(bookId);
    if (book.availableCopies < 1) throw new ValidationError("No copies available");
    await this.update(bookId, { availableCopies: book.availableCopies - 1 });
    return this.loans.create({ bookId, borrowerId, issuedAt: isoDate(), dueAt: addDays(days) });
  }

  async returnLoan(loanId: ID) {
    const loan = await this.loans.get(loanId);
    if (loan.returnedAt) throw new ValidationError("Already returned");
    const book = await this.get(loan.bookId);
    await this.update(book.id, { availableCopies: Math.min(book.totalCopies, book.availableCopies + 1) });
    return this.loans.update(loanId, { returnedAt: isoDate() });
  }

  activeLoans(borrowerId?: ID) {
    return this.loans.list({ where: borrowerId ? { borrowerId } : {} }).then((l) => l.filter((x) => !x.returnedAt));
  }
}

export const ADMISSION_STAGES: { id: Admission["stage"]; label: string }[] = [
  { id: "enquiry", label: "Enquiry" },
  { id: "applied", label: "Applied" },
  { id: "assessment", label: "Assessment" },
  { id: "offered", label: "Offered" },
  { id: "enrolled", label: "Enrolled" },
  { id: "rejected", label: "Rejected" },
];

export class AdmissionService extends TenantCrudService<Admission> {
  protected readonly entityName = "Admission";
  protected readonly schema = z.object({
    studentName: z.string().trim().min(2, "Student name is required"),
    guardianName: z.string().trim().min(2, "Guardian name is required"),
    phone: z.string().trim().min(6, "Enter a valid phone number"),
    gradeApplying: z.string().trim().min(1, "Grade is required"),
  });

  moveTo(id: ID, stage: Admission["stage"]) {
    return this.update(id, { stage });
  }
}
