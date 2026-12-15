import AsyncStorage from "@react-native-async-storage/async-storage";

import { pendingShops } from "./shops";
import { supabase } from "./supabase";

export type Vendor = { id: string; name: string; market: string | null };
export type Sku = { id: string; code: string; name: string };
export type Catalog = { vendors: Vendor[]; skus: Sku[] };

const KEY = "scout-catalog-v1";

/** Adds the shops added on this phone that are not on the server yet, so they can be picked again. */
async function withKeptShops(catalog: Catalog): Promise<Catalog> {
  const known = new Set(catalog.vendors.map((vendor) => vendor.id));
  const kept = (await pendingShops()).filter((shop) => !known.has(shop.id)).map(({ id, name, market }) => ({ id, name, market }));
  if (kept.length === 0) return catalog;
  return { ...catalog, vendors: [...catalog.vendors, ...kept].sort((a, b) => a.name.localeCompare(b.name)) };
}

/** The vendors and products last fetched, so the pickers still work with no signal. */
export async function cachedCatalog(): Promise<Catalog> {
  let saved: Catalog = { vendors: [], skus: [] };
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) saved = JSON.parse(raw) as Catalog;
  } catch {
    // A damaged copy is the same as none: the next fetch replaces it.
  }
  return withKeptShops(saved);
}

/** Puts a shop just added into the list kept on the phone, so it is there next time the app opens. */
export async function rememberShop(vendor: Vendor): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const saved = raw ? (JSON.parse(raw) as Catalog) : { vendors: [], skus: [] };
    if (saved.vendors.some((item) => item.id === vendor.id)) return;
    saved.vendors = [...saved.vendors, vendor].sort((a, b) => a.name.localeCompare(b.name));
    await AsyncStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    // Only the copy on the phone is missed. The shop itself is saved.
  }
}

/** Fetches vendors and products and keeps a copy on the phone. Returns null when it cannot (no signal). */
export async function fetchCatalog(): Promise<Catalog | null> {
  const [vendors, skus] = await Promise.all([
    supabase.from("vendors").select("id, name, market").order("name"),
    supabase.from("skus").select("id, code, name").neq("status", "killed").order("code"),
  ]);
  if (vendors.error || skus.error) return null;
  const catalog: Catalog = {
    vendors: (vendors.data ?? []).map((v) => ({ id: v.id as string, name: v.name as string, market: (v.market as string | null) ?? null })),
    skus: (skus.data ?? []).map((s) => ({ id: s.id as string, code: s.code as string, name: s.name as string })),
  };
  await AsyncStorage.setItem(KEY, JSON.stringify(catalog)).catch(() => undefined);
  return withKeptShops(catalog);
}
