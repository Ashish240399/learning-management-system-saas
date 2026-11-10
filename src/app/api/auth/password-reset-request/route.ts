import { apiEnabled, errorResponse, getServerRepositories } from "@/server/data-source";
import { sameOriginRequest } from "@/server/auth-security";
import { readJsonBody } from "@/server/api-security";
import { consumeRateLimit, rateLimitAddress } from "@/server/rate-limit";

const WINDOW_MS = 60 * 60 * 1000;
const RESET_REQUEST_MESSAGE = "If an account matches that email, the reset request was recorded.";

export async function POST(request: Request) {
  if (!apiEnabled()) return Response.json({ error: "Not found" }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });

  try {
    const body = await readJsonBody(request, 4096).catch(() => null) as { email?: unknown } | null;
    const email = typeof body?.email === "string" && body.email.length <= 254
      ? body.email.trim().toLowerCase()
      : "";
    const address = rateLimitAddress(request);
    if (!address && process.env.NODE_ENV === "production") {
      return Response.json({ error: "Password reset requests are temporarily unavailable" }, { status: 503 });
    }
    const clientAddress = address ?? "development-local";
    const [emailAllowed, addressAllowed] = await Promise.all([
      consumeRateLimit(`password-reset:email:${email}:${clientAddress}`, 4, WINDOW_MS),
      consumeRateLimit(`password-reset:address:${clientAddress}`, 20, WINDOW_MS),
    ]);
    if (!emailAllowed || !addressAllowed) {
      return Response.json({ error: "Too many reset requests. Try again later." }, { status: 429, headers: { "Retry-After": "3600" } });
    }

    if (email) {
      const users = (await getServerRepositories()).get("users");
      const user = await users.findOne({ email });
      if (user && user.status === "active" && (user.role === "super_admin" || !!user.institutionId)) {
        await users.update(user.id, { passwordResetRequestedAt: new Date().toISOString() });
      }
    }
    return Response.json({ ok: true, message: RESET_REQUEST_MESSAGE }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
