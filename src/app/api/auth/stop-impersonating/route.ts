import { apiEnabled } from "@/server/data-source";
import { authCookie, createServerSession, deleteServerSession, getAuthContext, sameOriginRequest } from "@/server/auth-security";

export async function POST(request: Request) {
  if (!apiEnabled()) return Response.json({ error: "Not found" }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });
  const auth = await getAuthContext(request);
  if (!auth) return Response.json({ error: "Authentication required" }, { status: 401 });
  if (!auth.impersonator) return Response.json({ error: "Not impersonating an institution" }, { status: 409 });

  const token = await createServerSession(auth.impersonator.id, undefined, undefined, auth.impersonator.authVersion ?? 0);
  await deleteServerSession(auth.sessionToken);
  return Response.json({ ok: true }, { headers: { "Set-Cookie": authCookie(token), "Cache-Control": "no-store" } });
}
