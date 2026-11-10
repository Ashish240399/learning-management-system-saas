import { DomainError } from "../domain/errors";

export async function remoteCommand<T>(endpoint: string, action: string, data: Record<string, unknown> = {}): Promise<T> {
  const response = await fetch(endpoint, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, ...data }),
  });
  const body = await response.json().catch(() => ({})) as { error?: string; code?: string } & T;
  if (!response.ok) throw new DomainError(body.error ?? `Request failed (${response.status})`, body.code);
  return body;
}
