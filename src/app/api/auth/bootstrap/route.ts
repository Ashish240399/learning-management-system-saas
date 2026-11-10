import { apiEnabled, errorResponse, getServerRepositories } from "@/server/data-source";
import { authCookie, clearAuthCookie, createServerSession, deleteSessionsForUser, encryptTemporaryPassword, hashPassword, publicUser, replaceUserPassword, sameOriginRequest, TEMPORARY_PASSWORD_VALIDITY_MS } from "@/server/auth-security";
import { bootstrapRateLimitKey, consumeRateLimit, rateLimitAddress } from "@/server/rate-limit";
import { readJsonBody } from "@/server/api-security";

export async function POST(request: Request) {
  if (!apiEnabled()) return Response.json({ error: "Not found" }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });
  if (!process.env.BOOTSTRAP_ADMIN_EMAIL || !process.env.BOOTSTRAP_ADMIN_PASSWORD) return Response.json({ error: "Bootstrap is not configured" }, { status: 404 });
  const address = rateLimitAddress(request);
  if (!address && process.env.NODE_ENV === "production") {
    return Response.json({ error: "Platform setup is temporarily unavailable" }, { status: 503 });
  }
  if (!await consumeRateLimit(bootstrapRateLimitKey(address ?? "development-local"), 5, 60 * 60 * 1000)) {
    return Response.json({ error: "Too many setup attempts" }, { status: 429, headers: { "Retry-After": "3600" } });
  }

  try {
    const repos = await getServerRepositories();
    const users = repos.get("users");
    const existing = await users.findOne({ role: "super_admin" });
    const body = await readJsonBody(request, 4096) as { email?: unknown; name?: unknown; password?: unknown };
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    const configuredPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;
    if (email !== process.env.BOOTSTRAP_ADMIN_EMAIL.trim().toLowerCase() || password !== configuredPassword || password.length < 12 || password.length > 128) {
      return Response.json({ error: "Invalid bootstrap credentials" }, { status: 401 });
    }

    if (existing) {
      if (existing.email !== email || existing.status !== "active" || !existing.passwordResetRequestedAt) {
        return Response.json({ error: "A platform password reset request is required" }, { status: 409 });
      }
      const expiresAt = new Date(Date.now() + TEMPORARY_PASSWORD_VALIDITY_MS).toISOString();
      const authVersion = await replaceUserPassword(existing, await hashPassword(password), {
        expiresAt,
        encryptedPassword: encryptTemporaryPassword(password),
      });
      if (authVersion === null) return Response.json({ error: "The platform account changed. Try again." }, { status: 409 });
      await deleteSessionsForUser(existing.id);
      return Response.json({
        ok: true,
        temporaryPasswordExpiresAt: expiresAt,
        message: "Replacement temporary password issued. Share the configured password with the platform owner.",
      }, { headers: { "Set-Cookie": clearAuthCookie(), "Cache-Control": "no-store" } });
    }

    if (name.length < 2 || name.length > 100) return Response.json({ error: "Enter a valid platform owner name" }, { status: 422 });
    const expiresAt = new Date(Date.now() + TEMPORARY_PASSWORD_VALIDITY_MS).toISOString();
    const user = await users.create({
      name,
      email,
      passwordHash: await hashPassword(password),
      role: "super_admin",
      status: "active",
      mustChangePassword: true,
      temporaryPasswordExpiresAt: expiresAt,
      temporaryPasswordCiphertext: encryptTemporaryPassword(password),
    });
    const token = await createServerSession(user.id);
    return Response.json({ user: publicUser(user), institution: null, impersonator: null }, {
      status: 201,
      headers: { "Set-Cookie": authCookie(token), "Cache-Control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
