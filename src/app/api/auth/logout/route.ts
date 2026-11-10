import { apiEnabled } from "@/server/data-source";
import { clearAuthCookie, deleteServerSession, getAuthContext, sameOriginRequest } from "@/server/auth-security";

export async function POST(request: Request) {
  if (!apiEnabled()) return Response.json({ error: "Not found" }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });
  const auth = await getAuthContext(request);
  if (auth) await deleteServerSession(auth.sessionToken);
  return Response.json({ ok: true }, { headers: { "Set-Cookie": clearAuthCookie(), "Cache-Control": "no-store" } });
}
