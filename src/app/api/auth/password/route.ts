import { apiEnabled, errorResponse } from "@/server/data-source";
import { authenticatePassword, authCookie, createServerSession, deleteSessionsForUser, getAuthContext, hashPassword, replaceUserPassword, sameOriginRequest } from "@/server/auth-security";
import { readJsonBody } from "@/server/api-security";
import { consumeRateLimit } from "@/server/rate-limit";

export async function POST(request: Request) {
  if (!apiEnabled()) return Response.json({ error: "Not found" }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });
  const auth = await getAuthContext(request);
  if (!auth) return Response.json({ error: "Authentication required" }, { status: 401 });
  if (auth.impersonator) return Response.json({ error: "Password changes are disabled while impersonating an account" }, { status: 403 });
  if (!await consumeRateLimit(`password-change:${auth.user.id}`, 5, 60 * 60 * 1000)) {
    return Response.json({ error: "Too many password change attempts. Try again later." }, { status: 429, headers: { "Retry-After": "3600" } });
  }
  try {
    const body = await readJsonBody(request, 4096).catch(() => null) as { currentPassword?: unknown; newPassword?: unknown } | null;
    if (typeof body?.currentPassword !== "string" || typeof body.newPassword !== "string" || body.newPassword.length < 12 || body.newPassword.length > 128) {
      return Response.json({ error: "Use a new password between 12 and 128 characters" }, { status: 422 });
    }
    const checked = await authenticatePassword(auth.user, body.currentPassword);
    if (!checked.valid) return Response.json({ error: "Current password is incorrect" }, { status: 401 });

    const passwordHash = await hashPassword(body.newPassword);
    const authVersion = await replaceUserPassword(auth.user, passwordHash);
    if (authVersion === null) {
      return Response.json({ error: "The password changed while this request was being processed. Sign in again." }, { status: 409 });
    }
    await deleteSessionsForUser(auth.user.id);
    const token = await createServerSession(auth.user.id, auth.user.institutionId, undefined, authVersion);
    return Response.json({ ok: true }, { headers: { "Set-Cookie": authCookie(token), "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
