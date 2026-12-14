import AsyncStorage from "@react-native-async-storage/async-storage";

import { supabase } from "./supabase";

export type Vendor = { id: string; name: string; market: string | null };
export type Sku = { id: string; code: string; name: string };
export type Catalog = { vendors: Vendor[]; skus: Sku[] };

const KEY = "scout-catalog-v1";

/** The vendors and products last fetched, so the pickers still work with no signal. */
export async function cachedCatalog(): Promise<Catalog> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as Catalog;
  } catch {
    // A damaged copy is the same as none: the next fetch replaces it.
  }
  return { vendors: [], skus: [] };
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
  return catalog;
}
