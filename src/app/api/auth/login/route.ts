import { AuthError } from "@/core/domain/errors";
import { apiEnabled, errorResponse, getServerRepositories } from "@/server/data-source";
import { authenticatePassword, authCookie, createServerSession, isInstitutionAccessible, isTemporaryPasswordExpired, publicUser, sameOriginRequest, upgradeLegacyPassword } from "@/server/auth-security";
import { consumeRateLimit, loginRateLimitKeys, rateLimitAddress } from "@/server/rate-limit";
import { readJsonBody } from "@/server/api-security";

const WINDOW_MS = 15 * 60 * 1000;

export async function POST(request: Request) {
  if (!apiEnabled()) return Response.json({ error: "Not found" }, { status: 404 });
  if (!sameOriginRequest(request)) return Response.json({ error: "Invalid request origin" }, { status: 403 });

  try {
    const body = await readJsonBody(request, 4096).catch(() => null) as { email?: unknown; password?: unknown } | null;
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    if (!email || email.length > 254 || password.length < 1 || password.length > 256) {
      return Response.json({ error: "Invalid email or password" }, { status: 401 });
    }
    const address = rateLimitAddress(request);
    if (!address && process.env.NODE_ENV === "production") {
      return Response.json({ error: "Sign-in is temporarily unavailable" }, { status: 503 });
    }
    const keys = loginRateLimitKeys(email, address ?? "development-local");
    const emailAllowed = await consumeRateLimit(keys.email, 10, WINDOW_MS);
    const addressAllowed = await consumeRateLimit(keys.address, 100, WINDOW_MS);
    if (!emailAllowed || !addressAllowed) {
      return Response.json({ error: "Too many sign-in attempts. Try again later." }, { status: 429, headers: { "Retry-After": "900" } });
    }

    const repos = await getServerRepositories();
    const users = repos.get("users");
    let user = await users.findOne({ email });
    const checked = await authenticatePassword(user, password);
    if (!user || !checked.valid || user.status !== "active") throw new AuthError();
    if (isTemporaryPasswordExpired(user)) {
      return Response.json({ error: "This temporary password has expired. Ask your administrator for a new one." }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }

    const institution = user.institutionId ? await repos.get("institutions").findById(user.institutionId) : null;
    if (user.institutionId && !isInstitutionAccessible(institution)) throw new AuthError();
    if (!user.institutionId && user.role !== "super_admin") throw new AuthError();

    if (checked.upgradedHash) {
      const upgraded = await upgradeLegacyPassword(user, checked.upgradedHash);
      if (!upgraded) {
        const current = await users.findById(user.id);
        const currentVersion = current?.authVersion ?? 0;
        const originalVersion = user.authVersion ?? 0;
        const currentCheck = current && currentVersion === originalVersion
          ? await authenticatePassword(current, password)
          : null;
        if (!current || !currentCheck?.valid || currentVersion !== originalVersion || !current.passwordHash) throw new AuthError();
        user = current;
      } else {
        user = { ...user, password: undefined, passwordHash: checked.upgradedHash };
      }
    }

    const token = await createServerSession(user.id, user.institutionId, undefined, user.authVersion ?? 0);
    return Response.json(
      { user: publicUser(user), institution, impersonator: null },
      { headers: { "Set-Cookie": authCookie(token), "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof AuthError) return Response.json({ error: "Invalid email or password" }, { status: 401 });
    return errorResponse(error);
  }
}
