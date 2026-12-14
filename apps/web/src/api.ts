import { localizeApiError } from "./i18n";

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { ...(init.body ? { "Content-Type": "application/json" } : {}), "X-Repo-Board": "1", ...init.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { message?: string };
    throw new Error(localizeApiError(body.message ?? `Error HTTP ${response.status}`));
  }
  return await response.json() as T;
}

