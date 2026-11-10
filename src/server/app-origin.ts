/**
 * Origins allowed to make state-changing API requests in production.
 *
 * APP_ORIGIN is the canonical public origin. On Vercel, every deployment also
 * has its own URL (plus a branch URL and the production domain), exposed through
 * the VERCEL_* system environment variables. Those hosts belong to this project,
 * so requests from them are trusted too; otherwise each new deployment URL
 * would fail the origin check with HTTP 403.
 */
function httpsOrigin(value: string | undefined) {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && parsed.origin === value ? parsed.origin : null;
  } catch {
    return null;
  }
}

function vercelHostOrigin(host: string | undefined) {
  if (!host || !/^[a-z0-9.-]+$/i.test(host)) return null;
  return httpsOrigin(`https://${host.toLowerCase()}`);
}

/** APP_ORIGIN, when set, must be an exact HTTPS origin. */
export function configuredAppOriginValid() {
  const configured = process.env.APP_ORIGIN;
  return configured === undefined || configured === "" || httpsOrigin(configured) !== null;
}

export function trustedOrigins(): string[] {
  const origins = new Set<string>();
  const configured = httpsOrigin(process.env.APP_ORIGIN);
  if (configured) origins.add(configured);
  if (process.env.VERCEL === "1") {
    for (const host of [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]) {
      const origin = vercelHostOrigin(host);
      if (origin) origins.add(origin);
    }
  }
  return [...origins];
}
