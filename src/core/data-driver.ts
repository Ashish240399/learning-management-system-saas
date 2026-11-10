export type DataDriver = "local" | "memory" | "api";

/**
 * Resolves the data driver from NEXT_PUBLIC_DATA_DRIVER.
 *
 * Production builds always use the authenticated API driver: the browser-only
 * drivers are development demos. Falling back here (instead of throwing) keeps
 * `next build` working when the variable is unset on the hosting platform.
 */
export function resolveDataDriver(): DataDriver {
  if (process.env.NODE_ENV === "production") return "api";
  const value = process.env.NEXT_PUBLIC_DATA_DRIVER;
  return value === "api" || value === "memory" || value === "local" ? value : "local";
}

export function isApiDriver() {
  return resolveDataDriver() === "api";
}
