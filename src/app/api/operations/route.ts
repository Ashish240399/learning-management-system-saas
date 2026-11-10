import { ForbiddenError, NotFoundError, ValidationError } from "@/core/domain/errors";
import { ServiceContainer } from "@/core/container";
import { InMemoryStore } from "@/core/infrastructure/key-value-store";
import { getAuthorized, readJsonBody } from "@/server/api-security";
import { apiEnabled, errorResponse, getServerRepositories } from "@/server/data-source";
import { getAuthContext, sameOriginRequest } from "@/server/auth-security";
import { withRepositoryTransaction } from "@/server/transactions";
import type { ModuleId } from "@/core/domain/types";

type Body = Record<string, unknown> & { action?: unknown };
const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

function containerFor(repos: Awaited<ReturnType<typeof getServerRepositories>>, institutionId: string) {
  const container = new ServiceContainer(repos, new InMemoryStore());
  container.tenant.set(institutionId);
  return container;
}

function requireModule(auth: NonNullable<Awaited<ReturnType<typeof getAuthContext>>>, module: ModuleId) {
  if (!auth.institution?.enabledModules.includes(module)) throw new ForbiddenError();
  return auth.institution.id;
}

export async function POST(request: Request) {
  if (!apiEnabled()) return Response.json({ error: "Not found" }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });
  const auth = await getAuthContext(request);
  if (!auth) return Response.json({ error: "Authentication required" }, { status: 401, headers: privateHeaders });
  if (auth.user.mustChangePassword) return Response.json({ error: "Change your temporary password before using the app" }, { status: 403, headers: privateHeaders });

  try {
    const body = await readJsonBody(request, 65_536) as Body;
    if (!body || typeof body !== "object" || Array.isArray(body) || typeof body.action !== "string") {
      throw new ValidationError("A valid action is required");
    }
    const repos = await getServerRepositories();

    if (body.action === "markAttendance") {
      const institutionId = requireModule(auth, "attendance");
      if (auth.user.role !== "admin" && auth.user.role !== "teacher") throw new ForbiddenError();
      if (typeof body.classId !== "string" || typeof body.date !== "string" || !body.entries || typeof body.entries !== "object" || Array.isArray(body.entries)) {
        throw new ValidationError("A valid class, date, and attendance register are required");
      }
      const visibleClass = await getAuthorized(auth, "classes", body.classId, repos);
      if (!visibleClass) throw new NotFoundError("Class", body.classId);
      const entries = body.entries as Record<string, unknown>;
      const studentIds = Object.keys(entries);
      if (studentIds.length > 1_000 || studentIds.some((id) => id.length > 128) ||
        Object.values(entries).some((value) => !["present", "absent", "late", "excused"].includes(String(value)))) {
        throw new ValidationError("The attendance register contains invalid entries");
      }
      if (studentIds.length) {
        const students = await repos.get("users").findAll({
          where: { id: studentIds, institutionId, role: "student", classId: body.classId },
          limit: studentIds.length,
        });
        if (students.length !== studentIds.length) throw new ForbiddenError();
      }
      const result = await containerFor(repos, institutionId).attendance.mark(
        body.classId,
        body.date,
        entries as Record<string, "present" | "absent" | "late" | "excused">,
        auth.user.id,
      );
      return Response.json(result, { headers: privateHeaders });
    }

    if (body.action === "submitAssignment") {
      const institutionId = requireModule(auth, "assignments");
      if (auth.user.role !== "student") throw new ForbiddenError();
      if (typeof body.assignmentId !== "string" || typeof body.content !== "string" || body.content.length > 20_000) {
        throw new ValidationError("A valid assignment and submission are required");
      }
      const assignment = await repos.get("assignments").findById(body.assignmentId);
      if (!assignment || assignment.institutionId !== institutionId || assignment.classId !== auth.user.classId || assignment.status !== "published") {
        throw new NotFoundError("Assignment", body.assignmentId);
      }
      const result = await containerFor(repos, institutionId).assignments.submit(assignment.id, auth.user.id, body.content);
      return Response.json(result, { headers: privateHeaders });
    }

    if (body.action === "removeAssignment") {
      const institutionId = requireModule(auth, "assignments");
      if (auth.user.role !== "admin" && auth.user.role !== "teacher") throw new ForbiddenError();
      if (typeof body.id !== "string") throw new ValidationError("A valid assignment is required");
      const visible = await getAuthorized(auth, "assignments", body.id, repos);
      if (!visible) throw new NotFoundError("Assignment", body.id);
      await withRepositoryTransaction(repos, ["institutions", "subjects", "assignments", "submissions"], async (txRepos) => {
        const txAssignment = await txRepos.get("assignments").findById(body.id as string);
        if (!txAssignment || txAssignment.institutionId !== institutionId) throw new NotFoundError("Assignment", body.id as string);
        if (auth.user.role === "teacher" && txAssignment.createdBy !== auth.user.id) {
          const assignedSubject = await txRepos.get("subjects").findOne({
            institutionId,
            id: txAssignment.subjectId,
            teacherId: auth.user.id,
          });
          if (!assignedSubject) throw new ForbiddenError();
        }
        await containerFor(txRepos, institutionId).assignments.remove(txAssignment.id);
      });
      return Response.json({ ok: true }, { headers: privateHeaders });
    }

    if (body.action === "setAssignmentStatus") {
      const institutionId = requireModule(auth, "assignments");
      if (auth.user.role !== "admin" && auth.user.role !== "teacher") throw new ForbiddenError();
      if (typeof body.id !== "string" || !["draft", "published", "closed"].includes(String(body.status))) {
        throw new ValidationError("A valid assignment status is required");
      }
      const visible = await getAuthorized(auth, "assignments", body.id, repos);
      if (!visible) throw new NotFoundError("Assignment", body.id);
      const result = await containerFor(repos, institutionId).assignments.update(body.id, {
        status: body.status as "draft" | "published" | "closed",
      });
      return Response.json(result, { headers: privateHeaders });
    }

    if (body.action === "recordPayment") {
      const institutionId = requireModule(auth, "fees");
      if (auth.user.role !== "admin") throw new ForbiddenError();
      if (typeof body.id !== "string" || typeof body.amount !== "number" || !Number.isFinite(body.amount)) {
        throw new ValidationError("A valid invoice and payment amount are required");
      }
      const result = await containerFor(repos, institutionId).fees.recordPayment(body.id, body.amount);
      return Response.json(result, { headers: privateHeaders });
    }

    if (body.action === "issueBook") {
      const institutionId = requireModule(auth, "library");
      if (auth.user.role !== "admin") throw new ForbiddenError();
      if (typeof body.bookId !== "string" || typeof body.borrowerId !== "string" ||
        (body.days !== undefined && (typeof body.days !== "number" || !Number.isFinite(body.days)))) {
        throw new ValidationError("A valid book, borrower, and loan duration are required");
      }
      const result = await withRepositoryTransaction(repos, ["institutions", "books", "loans", "users"], async (txRepos) => {
        const borrower = await txRepos.get("users").findById(body.borrowerId as string);
        if (!borrower || borrower.institutionId !== institutionId || borrower.role !== "student") throw new ForbiddenError();
        return containerFor(txRepos, institutionId).library.issue(body.bookId as string, borrower.id, body.days as number | undefined);
      });
      return Response.json(result, { status: 201, headers: privateHeaders });
    }

    if (body.action === "returnLoan") {
      const institutionId = requireModule(auth, "library");
      if (auth.user.role !== "admin") throw new ForbiddenError();
      if (typeof body.loanId !== "string") throw new ValidationError("A valid loan is required");
      const result = await withRepositoryTransaction(repos, ["institutions", "books", "loans"], (txRepos) =>
        containerFor(txRepos, institutionId).library.returnLoan(body.loanId as string),
      );
      return Response.json(result, { headers: privateHeaders });
    }

    if (body.action === "removeBook") {
      const institutionId = requireModule(auth, "library");
      if (auth.user.role !== "admin") throw new ForbiddenError();
      if (typeof body.id !== "string") throw new ValidationError("A valid book is required");
      const result = await withRepositoryTransaction(repos, ["institutions", "books", "loans"], async (txRepos) => {
        const book = await txRepos.get("books").findById(body.id as string);
        if (!book || book.institutionId !== institutionId) throw new NotFoundError("Book", body.id as string);
        return containerFor(txRepos, institutionId).library.remove(book.id);
      });
      return Response.json({ ok: true, result }, { headers: privateHeaders });
    }

    if (body.action === "likePortfolioPost") {
      const institutionId = requireModule(auth, "portfolio");
      if (typeof body.id !== "string") throw new ValidationError("A valid portfolio post is required");
      const visible = await getAuthorized(auth, "portfolio", body.id, repos);
      if (!visible) throw new NotFoundError("Portfolio post", body.id);
      const result = await containerFor(repos, institutionId).portfolio.like(body.id);
      return Response.json(result, { headers: privateHeaders });
    }

    throw new ValidationError("Unknown action");
  } catch (error) {
    return errorResponse(error);
  }
}
