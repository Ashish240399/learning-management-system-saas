import { ForbiddenError, NotFoundError, ValidationError } from "@/core/domain/errors";
import { apiEnabled, errorResponse, getServerRepositories } from "@/server/data-source";
import { getAuthContext } from "@/server/auth-security";

const REPORT_PAGE_SIZE = 10;
const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export async function GET(request: Request) {
  if (!apiEnabled()) return Response.json({ error: "Not found" }, { status: 404 });
  const auth = await getAuthContext(request);
  if (!auth) return Response.json({ error: "Authentication required" }, { status: 401, headers: privateHeaders });
  if (auth.user.mustChangePassword) return Response.json({ error: "Change your temporary password before using the app" }, { status: 403, headers: privateHeaders });

  try {
    if ((auth.user.role !== "admin" && auth.user.role !== "teacher") || !auth.institution?.enabledModules.includes("exams")) throw new ForbiddenError();
    const params = new URL(request.url).searchParams;
    const classId = params.get("classId")?.trim() ?? "";
    const rawTerm = params.get("term");
    const rawExamName = params.get("examName");
    if (!classId || classId.length > 128) throw new ValidationError("A valid class is required");

    const repos = await getServerRepositories();
    const institutionId = auth.institution.id;
    const schoolClass = await repos.get("classes").findById(classId);
    if (!schoolClass || schoolClass.institutionId !== institutionId) throw new NotFoundError("Class", classId);

    if (auth.user.role === "teacher" && schoolClass.homeroomTeacherId !== auth.user.id) {
      const assignedSubjects = await repos.get("subjects").findAll({ where: { institutionId, teacherId: auth.user.id } });
      if (!assignedSubjects.some((subject) => subject.classId === classId)) throw new ForbiddenError();
    }

    const examsRepository = repos.get("exams");
    if (rawTerm === null && rawExamName === null) {
      const classExams = await examsRepository.findAll({ where: { institutionId, classId }, orderBy: { field: "date", direction: "desc" } });
      const seriesByKey = new Map<string, { term: string; name: string; latestDate: string }>();
      for (const exam of classExams) {
        const key = JSON.stringify([exam.term, exam.name]);
        const current = seriesByKey.get(key);
        if (!current) seriesByKey.set(key, { term: exam.term, name: exam.name, latestDate: exam.date });
        else if (exam.date > current.latestDate) current.latestDate = exam.date;
      }
      const series = [...seriesByKey.values()]
        .sort((a, b) => b.latestDate.localeCompare(a.latestDate) || a.term.localeCompare(b.term, undefined, { numeric: true, sensitivity: "base" }) || a.name.localeCompare(b.name))
        .map(({ term, name }) => ({ term, name }));
      return Response.json({ series }, { headers: privateHeaders });
    }

    const term = rawTerm?.trim() ?? "";
    const examName = rawExamName?.trim() ?? "";
    if (!term || term.length > 100 || !examName || examName.length > 100) throw new ValidationError("A valid term and exam name are required");
    const page = Number(params.get("page") ?? 1);
    if (!Number.isInteger(page) || page < 1 || page > 10_000 || (page - 1) * REPORT_PAGE_SIZE > 100_000) throw new ValidationError("Invalid report card page");

    const exams = await examsRepository.findAll({ where: { institutionId, classId, term, name: examName }, orderBy: { field: "date", direction: "asc" } });
    const studentsRepository = repos.get("users");
    const offset = (page - 1) * REPORT_PAGE_SIZE;
    const [total, records] = await Promise.all([
      studentsRepository.count({ institutionId, classId, role: "student" }),
      studentsRepository.findAll({ where: { institutionId, classId, role: "student" }, orderBy: { field: "name", direction: "asc" }, limit: REPORT_PAGE_SIZE, offset }),
    ]);
    const students = records.map(({ id, name, classId: studentClassId, rollNo }) => ({
      id,
      name,
      classId: studentClassId,
      rollNo,
    }));
    const examIds = exams.map((exam) => exam.id);
    const studentIds = students.map((student) => student.id);
    const results = examIds.length && studentIds.length
      ? await repos.get("examResults").findAll({ where: { institutionId, examId: examIds, studentId: studentIds } })
      : [];

    return Response.json({ students, exams, results, page, pageSize: REPORT_PAGE_SIZE, total, totalPages: Math.ceil(total / REPORT_PAGE_SIZE) }, { headers: privateHeaders });
  } catch (error) {
    return errorResponse(error);
  }
}
