import { apiEnabled, errorResponse, getServerRepositories } from "@/server/data-source";
import { ForbiddenError, NotFoundError, ValidationError } from "@/core/domain/errors";
import { decryptTemporaryPassword, deleteSessionsForUser, encryptTemporaryPassword, getAuthContext, hashPassword, isTemporaryPasswordExpired, replaceUserPassword, sameOriginRequest, TEMPORARY_PASSWORD_VALIDITY_MS } from "@/server/auth-security";
import { readJsonBody } from "@/server/api-security";
import { consumeRateLimit } from "@/server/rate-limit";

export async function GET(request: Request) {
  if (!apiEnabled()) return Response.json({ error: "Not found" }, { status: 404 });
  const auth = await getAuthContext(request);
  if (!auth) return Response.json({ error: "Authentication required" }, { status: 401 });
  if (auth.user.mustChangePassword) return Response.json({ error: "Change your temporary password before using the app" }, { status: 403 });
  const platformAdmin = auth.user.role === "super_admin" && !auth.impersonator;
  const institutionAdmin = auth.user.role === "admin" && !auth.impersonator && !!auth.institution?.id && auth.institution.enabledModules.includes("people");
  if (!platformAdmin && !institutionAdmin) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!await consumeRateLimit(`temporary-password:read:${auth.user.id}`, 60, 60 * 60 * 1000)) {
    return Response.json({ error: "Too many temporary password views. Try again later." }, { status: 429, headers: { "Retry-After": "3600" } });
  }

  try {
    const userId = new URL(request.url).searchParams.get("userId");
    if (!userId || userId.length > 128) throw new ValidationError("A valid user is required");
    const users = (await getServerRepositories()).get("users");
    const target = await users.findById(userId);
    if (!target || (platformAdmin
      ? target.role !== "admin" || !target.institutionId
      : target.institutionId !== auth.institution?.id || target.role === "super_admin")) throw new NotFoundError("Person", userId);
    if (isTemporaryPasswordExpired(target) && target.temporaryPasswordCiphertext) {
      await users.update(target.id, { temporaryPasswordCiphertext: undefined });
    }
    if (target.status !== "active" || !target.mustChangePassword || isTemporaryPasswordExpired(target) || !target.temporaryPasswordCiphertext) {
      return Response.json({ password: null, temporaryPasswordExpiresAt: target.temporaryPasswordExpiresAt ?? null }, { headers: { "Cache-Control": "no-store" } });
    }
    return Response.json({ password: decryptTemporaryPassword(target.temporaryPasswordCiphertext), temporaryPasswordExpiresAt: target.temporaryPasswordExpiresAt }, {
      headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  if (!apiEnabled()) return Response.json({ error: "Not found" }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });
  const auth = await getAuthContext(request);
  if (!auth) return Response.json({ error: "Authentication required" }, { status: 401 });
  if (auth.user.mustChangePassword) return Response.json({ error: "Change your temporary password before using the app" }, { status: 403 });
  const platformAdmin = auth.user.role === "super_admin" && !auth.impersonator;
  const institutionAdmin = auth.user.role === "admin" && !auth.impersonator && !!auth.institution?.id && auth.institution.enabledModules.includes("people");
  if (!platformAdmin && !institutionAdmin) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!await consumeRateLimit(`temporary-password:admin:${auth.user.id}`, 20, 60 * 60 * 1000)) {
    return Response.json({ error: "Too many temporary passwords issued. Try again later." }, { status: 429, headers: { "Retry-After": "3600" } });
  }

  try {
    const body = await readJsonBody(request, 4096).catch(() => null) as { userId?: unknown; password?: unknown } | null;
    if (typeof body?.userId !== "string" || body.userId.length > 128) throw new ValidationError("A valid user is required");
    if (typeof body.password !== "string" || body.password.length < 12 || body.password.length > 128) {
      throw new ValidationError("Temporary passwords must be between 12 and 128 characters");
    }
    if (body.userId === auth.user.id) throw new ForbiddenError("Use your profile to change your own password");

    const users = (await getServerRepositories()).get("users");
    const target = await users.findById(body.userId);
    if (!target || (platformAdmin
      ? target.role !== "admin" || !target.institutionId
      : target.institutionId !== auth.institution?.id || target.role === "super_admin")) throw new NotFoundError("Person", body.userId);
    if (target.status !== "active") throw new ValidationError("Activate this account before issuing a temporary password");
    if (!await consumeRateLimit(`temporary-password:user:${target.id}`, 5, 60 * 60 * 1000)) {
      return Response.json({ error: "A temporary password was issued recently. Try again later." }, { status: 429, headers: { "Retry-After": "3600" } });
    }

    const expiresAt = new Date(Date.now() + TEMPORARY_PASSWORD_VALIDITY_MS).toISOString();
    const version = await replaceUserPassword(target, await hashPassword(body.password), {
      expiresAt,
      encryptedPassword: encryptTemporaryPassword(body.password),
    });
    if (version === null) throw new ValidationError("This account changed while the temporary password was being issued. Try again.");
    await deleteSessionsForUser(target.id);
    return Response.json({ ok: true, temporaryPasswordExpiresAt: expiresAt }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
