import { DASHBOARD_URL } from "./config";
import { supabase } from "./supabase";

export type DashboardReply<T> = { ok: true; body: T } | { ok: false; error: string | null; status: number | null };

/**
 * Posts JSON to the dashboard with the scout's own sign-in token. The dashboard holds the AI key and the service key.
 * Never throws: no signal, a timeout or a refusal all come back as { ok: false }. `error` is the server's own words, if any.
 */
export async function postToDashboard<T>(path: string, body: unknown, timeoutMs: number): Promise<DashboardReply<T>> {
  return callDashboard<T>("POST", path, body, timeoutMs);
}

/** Reads from the dashboard with the scout's own sign-in token. Never throws: see postToDashboard. */
export async function getFromDashboard<T>(path: string, timeoutMs: number): Promise<DashboardReply<T>> {
  return callDashboard<T>("GET", path, undefined, timeoutMs);
}

async function callDashboard<T>(method: "GET" | "POST", path: string, body: unknown, timeoutMs: number): Promise<DashboardReply<T>> {
  if (!DASHBOARD_URL) return { ok: false, error: null, status: null };
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { ok: false, error: null, status: null };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${DASHBOARD_URL}${path}`, {
      method,
      headers: { ...(method === "POST" ? { "Content-Type": "application/json" } : {}), Authorization: `Bearer ${token}` },
      ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
      signal: controller.signal,
    });
    const reply = (await response.json().catch(() => null)) as (T & { error?: unknown }) | null;
    if (!response.ok || !reply) return { ok: false, error: typeof reply?.error === "string" ? reply.error : null, status: response.status };
    return { ok: true, body: reply };
  } catch {
    return { ok: false, error: null, status: null };
  } finally {
    clearTimeout(timer);
  }
}
