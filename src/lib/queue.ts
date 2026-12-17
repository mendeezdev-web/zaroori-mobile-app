// The offline queue: every capture is saved on the phone first, then uploaded when there is signal.
//
// Same rules as the website's queue (dashboard/lib/scout/offline/sync.ts):
// - An entry leaves the phone ONLY after the server row is confirmed. Nothing is dropped on error.
// - Photo first, then row. A retry after a half-finished upload is safe: "already exists" counts as
//   uploaded, and the row insert does nothing when its client_id is already there.
// - Failures back off (5s, 10s, ... up to 15 min) so a bad connection is not hammered.
// - Entries captured by another person on this phone wait until that person signs in again.
import AsyncStorage from "@react-native-async-storage/async-storage";
import NetInfo from "@react-native-community/netinfo";
import * as Crypto from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { postToDashboard } from "./dashboard";
import { uploadShops } from "./shops";
import { supabase } from "./supabase";
import { type QuotedAs, describeQuotedAs } from "./units";
import type { SeenVerdict } from "./verdict";

export type QueuedEntry = {
  /** Made on the phone. Stops a retry from creating a second row, and names the photo file. */
  client_id: string;
  created_by: string;
  item_name: string;
  sku_id: string | null;
  vendor_id: string;
  quoted_price: number | null;
  notes: string | null;
  /** Pieces the scout bought. Missing on items queued before this was asked. */
  stock_qty?: number | null;
  /** The seller's price for a dozen or a carton. quoted_price is then that price shared per piece. */
  quoted_as?: QuotedAs | null;
  /** The verdict the scout was shown at the stall, sealed by the server, so the office keeps the same one. */
  seen?: SeenVerdict | null;
  /** When the scout took it (phone clock), ISO. */
  captured_at: string;
  /** Where the photo sits on this phone until it is uploaded. */
  photo_uri: string;
  attempts: number;
  /** Epoch ms. Not retried before then. */
  next_attempt_at: number;
  last_error: string | null;
};

export type NewCapture = Pick<QueuedEntry, "item_name" | "sku_id" | "vendor_id" | "quoted_price" | "notes" | "stock_qty" | "seen" | "quoted_as">;
export type QueueStatus = { pending: number; failing: number; syncing: boolean; online: boolean; lastError: string | null };

const KEY = "scout-queue-v1";
const PHOTO_BUCKET = "scout-photos";
const BASE_BACKOFF_MS = 5_000;
const MAX_BACKOFF_MS = 15 * 60_000;

export function backoffMs(attempts: number): number {
  return Math.min(BASE_BACKOFF_MS * 2 ** Math.max(0, attempts - 1), MAX_BACKOFF_MS);
}

// --- Storage. Every change goes through `change`, one at a time, so a save and a sync cannot overwrite each other. ---

async function readAll(): Promise<QueuedEntry[]> {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? (list as QueuedEntry[]) : [];
  } catch {
    return [];
  }
}

let chain: Promise<unknown> = Promise.resolve();
function change(edit: (list: QueuedEntry[]) => QueuedEntry[]): Promise<void> {
  const run = chain.then(async () => {
    await AsyncStorage.setItem(KEY, JSON.stringify(edit(await readAll())));
  });
  chain = run.catch(() => undefined);
  return run;
}

function photoFolder(): Directory {
  const folder = new Directory(Paths.document, "scout-queue");
  if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
  return folder;
}

// --- Status for the screens ---

const INITIAL: QueueStatus = { pending: 0, failing: 0, syncing: false, online: true, lastError: null };
let status = INITIAL;
const listeners = new Set<() => void>();

function setStatus(patch: Partial<QueueStatus>) {
  status = { ...status, ...patch };
  listeners.forEach((listener) => listener());
}

export function useQueue(): QueueStatus {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => status,
  );
}

async function refreshCounts() {
  const list = await readAll();
  setStatus({ pending: list.length, failing: list.filter((entry) => entry.attempts > 0).length });
}

export async function pendingCount(): Promise<number> {
  return (await readAll()).length;
}

// --- Sync ---

let currentUserId: string | null = null;
let running: Promise<void> | null = null;

function alreadyExists(error: { message?: string; statusCode?: string | number }): boolean {
  return String(error.statusCode) === "409" || /already exists|duplicate/i.test(error.message ?? "");
}

async function upload(entry: QueuedEntry): Promise<void> {
  const file = new File(entry.photo_uri);
  if (!file.exists) throw new Error("photo missing from this phone");
  const path = `${entry.created_by}/${entry.client_id}.jpg`;

  const sent = await supabase.storage.from(PHOTO_BUCKET).upload(path, await file.arrayBuffer(), { contentType: "image/jpeg", upsert: false });
  if (sent.error && !alreadyExists(sent.error as { message?: string; statusCode?: string })) throw new Error(sent.error.message);

  const values: Record<string, string | number | null> = {
      client_id: entry.client_id,
      photo_path: path,
      item_name: entry.item_name,
      sku_id: entry.sku_id,
      vendor_id: entry.vendor_id,
      quoted_price: entry.quoted_price,
      notes: entry.notes,
      captured_at: entry.captured_at,
  };
  const quotedAs = entry.quoted_as ?? null;
  // Stock and units are left out when there are none, so such an item saves on a database that lacks those columns.
  let stock = Boolean(entry.stock_qty);
  let units = quotedAs !== null;
  for (;;) {
    const row: Record<string, string | number | null> = { ...values };
    if (stock) row.stock_qty = entry.stock_qty ?? null;
    if (units && quotedAs) Object.assign(row, { price_unit: quotedAs.unit, unit_size: quotedAs.size, unit_price: quotedAs.price });
    // Without the units columns, the seller's own price goes in the note so it is not lost.
    if (!units && quotedAs) row.notes = [entry.notes, `Seller's price: ${describeQuotedAs(quotedAs)}.`].filter(Boolean).join("\n").slice(0, 2000);
    // A plain insert, not an upsert: the buyer role may write scout items but not read them, and an upsert reads.
    // The row's client_id is unique, so a retry after a lost response finds it already there, and that counts as saved.
    const saved = await supabase.from("scout_entries").insert(row);
    if (!saved.error || saved.error.code === "23505") break;
    // The database has not had that update yet. The item is saved without it, not lost.
    if (units && /price_unit|unit_size|unit_price/.test(saved.error.message)) units = false;
    else if (stock && /stock_qty/.test(saved.error.message)) stock = false;
    else throw new Error(saved.error.message);
  }
  // Nothing waits for this: the item is saved either way, and the office can still press Analyze on the feed.
  void postToDashboard("/api/mobile/scout-saved", entry.seen ? { client_id: entry.client_id, seen: entry.seen } : { client_id: entry.client_id }, 120_000);
}

/** Uploads everything that can go now. Only one run at a time. */
export function syncNow(): Promise<void> {
  if (running) return running;
  running = (async () => {
    setStatus({ syncing: true });
    let lastError: string | null = null;
    try {
      // Shops added with no signal go first, because the items point at them.
      const shops = currentUserId && status.online ? await uploadShops(currentUserId) : null;
      if (shops?.error) lastError = shops.error;
      if (shops && shops.moved.size > 0) {
        // The office already had a shop with that name: the items move to it. A seal names the old shop, so it is dropped.
        await change((list) =>
          list.map((item) => {
            const to = shops.moved.get(item.vendor_id);
            return to && to !== item.vendor_id ? { ...item, vendor_id: to, seen: null } : item;
          }),
        );
      }
      for (const entry of await readAll()) {
        if (!status.online) break;
        if (currentUserId === null || entry.created_by !== currentUserId) continue;
        if (entry.next_attempt_at > Date.now()) continue;
        // Its shop is still only on this phone. It goes once the shop does.
        if (shops === null || shops.waiting.has(entry.vendor_id)) continue;
        try {
          await upload(entry);
          await change((list) => list.filter((item) => item.client_id !== entry.client_id));
          try {
            new File(entry.photo_uri).delete();
          } catch {
            // The row is on the server. A leftover file only costs a little space.
          }
        } catch (error) {
          lastError = error instanceof Error ? error.message : String(error);
          const attempts = entry.attempts + 1;
          await change((list) =>
            list.map((item) => (item.client_id === entry.client_id ? { ...item, attempts, next_attempt_at: Date.now() + backoffMs(attempts), last_error: lastError } : item)),
          );
        }
      }
    } finally {
      await refreshCounts().catch(() => undefined);
      setStatus({ syncing: false, lastError });
      running = null;
    }
  })();
  return running;
}

/** "Sync" pressed by hand: try the waiting entries now, ignoring their back-off timers. */
export async function retryNow(): Promise<void> {
  await change((list) => list.map((entry) => ({ ...entry, next_attempt_at: 0 })));
  await syncNow();
}

/** Saves a capture on the phone, then tries to upload it. Resolves once it is safely stored. */
export async function enqueue(values: NewCapture, photoUri: string, userId: string): Promise<void> {
  const client_id = Crypto.randomUUID();
  const kept = new File(photoFolder(), `${client_id}.jpg`);
  new File(photoUri).copy(kept);
  const entry: QueuedEntry = { ...values, client_id, created_by: userId, captured_at: new Date().toISOString(), photo_uri: kept.uri, attempts: 0, next_attempt_at: 0, last_error: null };
  await change((list) => [...list, entry]);
  await refreshCounts();
  void syncNow();
}

let started = false;

/** Call when someone signs in (or out, with null). Sets up the triggers that upload in the background of the open app. */
export function startQueue(userId: string | null) {
  currentUserId = userId;
  if (!started) {
    started = true;
    NetInfo.addEventListener((state) => {
      const online = state.isConnected !== false && state.isInternetReachable !== false;
      const cameBack = online && !status.online;
      setStatus({ online });
      if (cameBack) void syncNow();
    });
    AppState.addEventListener("change", (state) => {
      if (state === "active") void syncNow();
    });
    setInterval(() => void syncNow(), 30_000);
  }
  void refreshCounts().then(() => syncNow());
}
