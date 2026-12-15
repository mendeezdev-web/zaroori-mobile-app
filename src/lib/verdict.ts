import { postToDashboard } from "./dashboard";

export type Verdict = "BUY" | "NEGOTIATE" | "TEST" | "SKIP";
export const VERDICTS: readonly Verdict[] = ["BUY", "NEGOTIATE", "TEST", "SKIP"];

/** What the item would be saved with. The verdict is only good for exactly these answers. */
export type VerdictQuestion = { item_name: string; sku_id: string | null; vendor_id: string | null; quoted_price: number | null; notes: string | null };

/** The verdict as the server sealed it. Carried with the saved item so the office keeps this same verdict. */
export type SeenVerdict = { verdict: Verdict; reason: string; seal: string };

export type LiveVerdict = SeenVerdict & { ask: { price: number; sellAt: number } | null };

export type VerdictResult = { ok: true; live: LiveVerdict } | { ok: false; error: string };

/** Asks the dashboard whether to buy, before the item is saved, so the scout can act while still at the stall. Saves nothing. */
export async function verdictFor(question: VerdictQuestion): Promise<VerdictResult> {
  const reply = await postToDashboard<{ verdict?: unknown; reason?: unknown; seal?: unknown; ask?: { price?: unknown; sell_at?: unknown } | null }>("/api/mobile/scout-verdict", question, 30_000);
  if (!reply.ok) return { ok: false, error: reply.error ?? "No verdict right now. You can still save, and the office will judge it." };
  const { verdict, reason, seal, ask } = reply.body;
  if (!VERDICTS.includes(verdict as Verdict) || typeof reason !== "string" || typeof seal !== "string") return { ok: false, error: "No verdict right now. You can still save, and the office will judge it." };
  const price = Number(ask?.price);
  const sellAt = Number(ask?.sell_at);
  return { ok: true, live: { verdict: verdict as Verdict, reason, seal, ask: price > 0 && sellAt > 0 ? { price, sellAt } : null } };
}
