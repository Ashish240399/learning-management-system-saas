/** Collision resistant id that also works on non-secure origins (e.g. http://192.168.x.x on a phone). */
export function generateId(prefix = ""): string {
  const c = globalThis.crypto as Crypto | undefined;
  const raw =
    c && typeof c.randomUUID === "function"
      ? c.randomUUID().replace(/-/g, "").slice(0, 16)
      : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  return prefix ? `${prefix}_${raw}` : raw;
}
