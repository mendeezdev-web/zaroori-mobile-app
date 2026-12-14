import { useCallback, useEffect, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, Text, View } from "react-native";

import type { Vendor } from "../lib/catalog";
import { useQueue } from "../lib/queue";
import { supabase } from "../lib/supabase";
import { color, radius } from "../theme";

type Verdict = "BUY" | "NEGOTIATE" | "TEST" | "SKIP";
type Entry = { id: string; item: string; vendorId: string | null; price: number | null; verdict: Verdict | null; reason: string | null; at: string };

const VERDICT: Record<Verdict, { label: string; background: string; text: string }> = {
  BUY: { label: "Buy", background: color.success, text: color.white },
  NEGOTIATE: { label: "Negotiate", background: color.yellow, text: color.ink },
  TEST: { label: "Test", background: color.ink, text: color.white },
  SKIP: { label: "Skip", background: color.dangerSoft, text: color.danger },
};

function when(iso: string): string {
  const date = new Date(iso);
  return `${date.getDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][date.getMonth()]}, ${date.getHours() % 12 || 12}:${String(date.getMinutes()).padStart(2, "0")} ${date.getHours() < 12 ? "am" : "pm"}`;
}

function rupees(amount: number): string {
  return `Rs ${Math.round(amount).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
}

/** The scout's own uploads, newest first, with the buying verdict once the office has run it. */
export function Entries({ userId, vendors, active }: { userId: string; vendors: Vendor[]; active: boolean }) {
  const queue = useQueue();
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("scout_entries")
        .select("id, item_name, vendor_id, quoted_price, ai_verdict, ai_reason, captured_at")
        .eq("created_by", userId)
        .order("captured_at", { ascending: false })
        .limit(40);
      if (error) return setProblem("Could not load your entries. Pull down to try again.");
      setProblem(null);
      setEntries(
        (data ?? []).map((row) => ({
          id: row.id as string,
          item: row.item_name as string,
          vendorId: (row.vendor_id as string | null) ?? null,
          price: row.quoted_price == null ? null : Number(row.quoted_price),
          verdict: (row.ai_verdict as Verdict | null) ?? null,
          reason: (row.ai_reason as string | null) ?? null,
          at: row.captured_at as string,
        })),
      );
    } catch {
      setProblem("No signal. This list updates when you are back online.");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  // Refresh each time the tab is opened, and again as the upload queue empties.
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [active, queue.pending, load]);

  const vendorName = new Map(vendors.map((vendor) => [vendor.id, vendor.name]));

  return (
    <FlatList
      data={entries ?? []}
      keyExtractor={(entry) => entry.id}
      contentContainerStyle={styles.body}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} tintColor={color.ink} />}
      ListHeaderComponent={
        <View style={styles.head}>
          <Text style={styles.title}>My entries</Text>
          <Text style={styles.sub}>{queue.pending > 0 ? `${queue.pending} still on this phone, waiting to upload.` : "Everything you captured is uploaded."}</Text>
          {problem && <Text style={styles.problem}>{problem}</Text>}
        </View>
      }
      ListEmptyComponent={entries && !problem ? <Text style={styles.empty}>Nothing uploaded yet. Your captures show here with the buying verdict.</Text> : undefined}
      renderItem={({ item }) => {
        const verdict = item.verdict ? VERDICT[item.verdict] : null;
        const vendor = item.vendorId ? vendorName.get(item.vendorId) : undefined;
        return (
          <View style={styles.card}>
            <View style={styles.cardTop}>
              <Text style={styles.item}>{item.item}</Text>
              <View style={[styles.chip, { backgroundColor: verdict ? verdict.background : color.surface }]}>
                <Text style={[styles.chipText, { color: verdict ? verdict.text : color.muted }]}>{verdict ? verdict.label : "Waiting"}</Text>
              </View>
            </View>
            <Text style={styles.meta}>
              {item.price != null ? rupees(item.price) : "No price"}
              {vendor ? ` · ${vendor}` : ""} · {when(item.at)}
            </Text>
            {item.reason ? <Text style={styles.reason}>{item.reason}</Text> : null}
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  body: { gap: 10, padding: 16, paddingBottom: 24 },
  head: { gap: 4, marginBottom: 6 },
  title: { fontSize: 20, fontWeight: "700", color: color.text },
  sub: { fontSize: 14, color: color.muted },
  problem: { marginTop: 8, borderRadius: radius.field, backgroundColor: color.surface, padding: 12, fontSize: 14, color: color.muted },
  empty: { borderWidth: 1, borderStyle: "dashed", borderColor: color.border, borderRadius: radius.card, padding: 28, textAlign: "center", fontSize: 14, color: color.muted },
  card: { gap: 6, borderWidth: 1, borderColor: color.border, borderRadius: radius.card, padding: 14 },
  cardTop: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  item: { flex: 1, fontSize: 16, fontWeight: "600", color: color.text },
  chip: { borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 3 },
  chipText: { fontSize: 12, fontWeight: "700" },
  meta: { fontSize: 14, color: color.muted },
  reason: { fontSize: 14, color: color.text },
});
