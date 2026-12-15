// Shops a scout added on the phone. With signal a shop is added on the server at once. With none it is kept here,
// under an id made on the phone, and the upload queue sends it before any item that uses it.
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";

import type { Vendor } from "./catalog";
import { postToDashboard } from "./dashboard";

export type PendingShop = Vendor & { created_by: string };

const KEY = "scout-new-shops-v1";

export async function pendingShops(): Promise<PendingShop[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? (list as PendingShop[]) : [];
  } catch {
    return [];
  }
}

let chain: Promise<unknown> = Promise.resolve();
function change(edit: (list: PendingShop[]) => PendingShop[]): Promise<void> {
  const run = chain.then(async () => {
    await AsyncStorage.setItem(KEY, JSON.stringify(edit(await pendingShops())));
  });
  chain = run.catch(() => undefined);
  return run;
}

type ShopReply = { vendor?: { id?: unknown; name?: unknown; market?: unknown } };

function vendorFrom(reply: ShopReply): Vendor | null {
  const v = reply.vendor;
  if (!v || typeof v.id !== "string" || typeof v.name !== "string") return null;
  return { id: v.id, name: v.name, market: typeof v.market === "string" ? v.market : null };
}

export type AddShopResult = { ok: true; vendor: Vendor; kept: boolean } | { ok: false; error: string };

/**
 * Adds a shop. With signal the server adds it, or hands back the shop it already has with that name.
 * With no signal (or no answer) it is kept on this phone and uploaded later: `kept` is then true.
 */
export async function addShop(name: string, market: string | null, userId: string, online: boolean): Promise<AddShopResult> {
  const id = Crypto.randomUUID();
  if (online) {
    const reply = await postToDashboard<ShopReply>("/api/mobile/scout-shop", { id, name, market }, 15_000);
    const vendor = reply.ok ? vendorFrom(reply.body) : null;
    if (vendor) return { ok: true, vendor, kept: false };
    // The server looked at it and said no (a bad name): say why. Anything else is kept for later like no signal.
    if (!reply.ok && reply.status === 400 && reply.error) return { ok: false, error: reply.error };
  }
  // The same name twice on this phone is one shop.
  const already = (await pendingShops()).find((shop) => shop.name.toLowerCase() === name.toLowerCase());
  if (already) return { ok: true, vendor: { id: already.id, name: already.name, market: already.market }, kept: true };
  await change((list) => [...list, { id, name, market, created_by: userId }]);
  return { ok: true, vendor: { id, name, market }, kept: true };
}

/**
 * Sends this person's kept shops to the server. Returns how the phone's ids map to the server's: they differ when the
 * office already had a shop with that name. A shop that could not be sent stays kept. Never throws.
 */
export async function uploadShops(userId: string): Promise<{ moved: Map<string, string>; waiting: Set<string>; error: string | null }> {
  const moved = new Map<string, string>();
  const waiting = new Set<string>();
  let error: string | null = null;
  for (const shop of await pendingShops()) {
    if (shop.created_by !== userId) {
      waiting.add(shop.id);
      continue;
    }
    const reply = await postToDashboard<ShopReply>("/api/mobile/scout-shop", { id: shop.id, name: shop.name, market: shop.market }, 15_000);
    const vendor = reply.ok ? vendorFrom(reply.body) : null;
    if (!vendor) {
      waiting.add(shop.id);
      error = reply.ok ? "the new shop could not be added" : reply.error ?? "the new shop could not be added yet";
      continue;
    }
    moved.set(shop.id, vendor.id);
    await change((list) => list.filter((item) => item.id !== shop.id));
  }
  return { moved, waiting, error };
}
