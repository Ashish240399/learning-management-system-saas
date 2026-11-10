import { ForbiddenError, NotFoundError, ValidationError } from "@/core/domain/errors";
import { ServiceContainer } from "@/core/container";
import { InMemoryStore } from "@/core/infrastructure/key-value-store";
import { apiEnabled, errorResponse, getServerRepositories } from "@/server/data-source";
import { getAuthContext, sameOriginRequest } from "@/server/auth-security";
import { readJsonBody } from "@/server/api-security";
import { withRepositoryTransaction } from "@/server/transactions";
import type { CollectionName } from "@/core/domain/types";

type Body = Record<string, unknown> & { action?: unknown };
const RESULT_TRANSACTION_COLLECTIONS: CollectionName[] = [
  "institutions", "users", "subjects", "exams", "examResults", "markCorrections", "markHistory", "notifications",
];

function containerFor(repos: Awaited<ReturnType<typeof getServerRepositories>>, institutionId?: string) {
  const container = new ServiceContainer(repos, new InMemoryStore());
  container.tenant.set(institutionId);
  return container;
}

async function authorizedExam(auth: NonNullable<Awaited<ReturnType<typeof getAuthContext>>>, examId: unknown, repos: Awaited<ReturnType<typeof getServerRepositories>>) {
  if (typeof examId !== "string" || examId.length > 128) throw new ValidationError("A valid exam is required");
  if (!auth.institution?.id || !auth.institution.enabledModules.includes("exams")) throw new ForbiddenError();
  if (auth.user.role !== "admin" && auth.user.role !== "teacher") throw new ForbiddenError();
  const exam = await repos.get("exams").findById(examId);
  if (!exam || exam.institutionId !== auth.institution.id) throw new NotFoundError("Exam", examId);
  const subject = await repos.get("subjects").findById(exam.subjectId);
  if (!subject || subject.institutionId !== auth.institution.id) throw new NotFoundError("Subject", exam.subjectId);
  if (auth.user.role === "teacher" && subject.teacherId !== auth.user.id) throw new ForbiddenError();
  return exam;
}

export async function POST(request: Request) {
  if (!apiEnabled()) return Response.json({ error: "Not found" }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });
  const auth = await getAuthContext(request);
  if (!auth) return Response.json({ error: "Authentication required" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  if (auth.user.mustChangePassword) return Response.json({ error: "Change your temporary password before using the app" }, { status: 403 });

  try {
    const body = await readJsonBody(request, 1_048_576) as Body;
    if (!body || typeof body !== "object" || Array.isArray(body) || typeof body.action !== "string") throw new ValidationError("A valid action is required");
    const repos = await getServerRepositories();
    const container = containerFor(repos, auth.institution?.id);
    const actor = { id: auth.user.id, role: auth.user.role };

    if (body.action === "reviewCorrection") {
      if (auth.user.role !== "admin" || !auth.institution?.enabledModules.includes("exams")) throw new ForbiddenError();
      if (typeof body.id !== "string" || !["approved", "rejected"].includes(String(body.decision))) throw new ValidationError("A valid correction decision is required");
      const result = await withRepositoryTransaction(repos, RESULT_TRANSACTION_COLLECTIONS, async (txRepos) => {
        const correction = await txRepos.get("markCorrections").findById(body.id as string);
        if (!correction || correction.institutionId !== auth.institution?.id) throw new NotFoundError("Correction request", body.id as string);
        await authorizedExam(auth, correction.examId, txRepos);
        return containerFor(txRepos, auth.institution?.id).results.reviewCorrection(body.id as string, body.decision as "approved" | "rejected", actor, {
          note: typeof body.note === "string" ? body.note.slice(0, 2_000) : undefined,
          notifyFamily: body.notifyFamily === true,
        });
      });
      return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
    }

    const exam = await authorizedExam(auth, body.examId, repos);
    if (body.action === "publish") {
      const result = await container.results.publish(exam.id);
      return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
    }
    if (body.action === "unlock" || body.action === "lock") {
      if (auth.user.role !== "admin") throw new ForbiddenError("Only an administrator can do this");
      const result = body.action === "unlock"
        ? await container.results.unlock(exam.id, actor)
        : await container.results.lock(exam.id, actor);
      return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
    }
    if (body.action === "removeExam") {
      await withRepositoryTransaction(repos, RESULT_TRANSACTION_COLLECTIONS, (txRepos) =>
        containerFor(txRepos, auth.institution?.id).results.removeExam(exam.id),
      );
      return Response.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
    }
    if (body.action === "requestCorrection") {
      if (auth.user.role !== "teacher") throw new ForbiddenError("Only a teacher can request a correction");
      if (typeof body.studentId !== "string") throw new ValidationError("A valid student is required");
      const result = await withRepositoryTransaction(repos, RESULT_TRANSACTION_COLLECTIONS, async (txRepos) => {
        const currentExam = await authorizedExam(auth, exam.id, txRepos);
        const student = await txRepos.get("users").findById(body.studentId as string);
        if (!student || student.institutionId !== auth.institution?.id || student.role !== "student" || student.classId !== currentExam.classId) throw new ForbiddenError();
        return containerFor(txRepos, auth.institution?.id).results.requestCorrection({
          examId: currentExam.id,
          studentId: student.id,
          newMarks: Number(body.newMarks),
          reason: typeof body.reason === "string" ? body.reason.slice(0, 500) : "",
        }, actor);
      });
      return Response.json(result, { status: 201, headers: { "Cache-Control": "private, no-store" } });
    }
    if (body.action === "saveMarks") {
      if (!body.marks || typeof body.marks !== "object" || Array.isArray(body.marks)) throw new ValidationError("Marks must be an object");
      const entries = Object.entries(body.marks as Record<string, unknown>);
      if (entries.length > 1_000) throw new ValidationError("Too many marks in one request");
      if (entries.length === 0) return Response.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
      for (const [studentId, marks] of entries) {
        if (studentId.length > 128 || (marks !== null && (typeof marks !== "number" || !Number.isFinite(marks)))) throw new ValidationError("Invalid mark entry");
      }
      await withRepositoryTransaction(repos, RESULT_TRANSACTION_COLLECTIONS, async (txRepos) => {
        const currentExam = await authorizedExam(auth, exam.id, txRepos);
        const studentIds = entries.map(([studentId]) => studentId);
        const students = await txRepos.get("users").findAll({
          where: { id: studentIds, institutionId: auth.institution!.id, role: "student", classId: currentExam.classId },
          limit: studentIds.length,
        });
        if (students.length !== studentIds.length) throw new ForbiddenError();
        return containerFor(txRepos, auth.institution?.id).results.saveMarks(exam.id, Object.fromEntries(entries) as Record<string, number | null>, actor, {
          reason: typeof body.reason === "string" ? body.reason.slice(0, 500) : undefined,
          notifyFamilies: body.notifyFamilies === true,
        });
      });
      return Response.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
    }
    throw new ValidationError("Unknown action");
  } catch (error) {
    return errorResponse(error);
  }
}
