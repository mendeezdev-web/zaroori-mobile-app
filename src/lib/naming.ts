import { DASHBOARD_URL } from "./config";
import { supabase } from "./supabase";

export type NameResult = { ok: true; name: string; skuId: string | null } | { ok: false; error: string };

const TYPE_IT = "Type the name yourself.";

/**
 * Asks the dashboard to name the item in a photo and match it to one of our products.
 * The dashboard holds the AI key; this app sends the photo with the scout's own sign-in token.
 */
export async function nameFromPhoto(base64: string): Promise<NameResult> {
  if (!DASHBOARD_URL || !base64) return { ok: false, error: TYPE_IT };
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { ok: false, error: TYPE_IT };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  try {
    const response = await fetch(`${DASHBOARD_URL}/api/mobile/scout-photo`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ image: base64 }),
      signal: controller.signal,
    });
    const body = (await response.json().catch(() => null)) as { name?: unknown; sku_id?: unknown; error?: unknown } | null;
    if (!response.ok || !body || typeof body.name !== "string" || !body.name) {
      return { ok: false, error: typeof body?.error === "string" ? body.error : `The photo could not be read. ${TYPE_IT}` };
    }
    return { ok: true, name: body.name, skuId: typeof body.sku_id === "string" ? body.sku_id : null };
  } catch {
    return { ok: false, error: `The photo could not be read right now. ${TYPE_IT}` };
  } finally {
    clearTimeout(timer);
  }
}
