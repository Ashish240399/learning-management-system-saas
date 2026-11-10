import { apiEnabled, getServerRepositories } from "@/server/data-source";
import { authCookie, createServerSession, deleteServerSession, getAuthContext, isInstitutionAccessible, sameOriginRequest } from "@/server/auth-security";
import { readJsonBody } from "@/server/api-security";

export async function POST(request: Request) {
  if (!apiEnabled()) return Response.json({ error: "Not found" }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });
  const auth = await getAuthContext(request);
  if (!auth || auth.user.role !== "super_admin" || auth.impersonator) return Response.json({ error: "Forbidden" }, { status: auth ? 403 : 401 });
  if (auth.user.mustChangePassword) return Response.json({ error: "Change your temporary password before using the app" }, { status: 403 });

  const body = await readJsonBody(request, 4096).catch(() => null) as { institutionId?: unknown } | null;
  if (typeof body?.institutionId !== "string" || body.institutionId.length > 128) {
    return Response.json({ error: "A valid institution is required" }, { status: 422 });
  }
  const repos = await getServerRepositories();
  const institution = await repos.get("institutions").findById(body.institutionId);
  if (!institution || !isInstitutionAccessible(institution)) return Response.json({ error: "This institution is unavailable" }, { status: 404 });
  const admin = await repos.get("users").findOne({ institutionId: institution.id, role: "admin", status: "active" });
  if (!admin) return Response.json({ error: "This institution has no active administrator" }, { status: 409 });

  const token = await createServerSession(admin.id, institution.id, auth.user.id, admin.authVersion ?? 0, auth.user.authVersion ?? 0);
  await deleteServerSession(auth.sessionToken);
  return Response.json({ ok: true }, { headers: { "Set-Cookie": authCookie(token), "Cache-Control": "no-store" } });
}
