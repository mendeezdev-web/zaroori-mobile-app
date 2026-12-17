import { useCallback, useEffect, useState } from "react";
import { FlatList, Image, Linking, Pressable, RefreshControl, ScrollView, View } from "react-native";

import { Alert } from "../components/ui/alert";
import { Badge, type BadgeProps } from "../components/ui/badge";
import { Card, CardContent } from "../components/ui/card";
import { Text } from "../components/ui/text";
import type { Vendor } from "../lib/catalog";
import { useQueue } from "../lib/queue";
import { supabase } from "../lib/supabase";
import { color } from "../theme";
import { type QuotedAs, describeQuotedAs, money } from "../lib/units";

type Verdict = "BUY" | "NEGOTIATE" | "TEST" | "SKIP";
type Entry = { id: string; item: string; vendorId: string | null; price: number | null; verdict: Verdict | null; reason: string | null; at: string; quotedAs: QuotedAs | null; photos: string[] };

const VERDICT: Record<Verdict, { label: string; variant?: BadgeProps["variant"]; className?: string; text?: string }> = {
  BUY: { label: "Buy", className: "bg-success", text: "text-success-foreground" },
  NEGOTIATE: { label: "Negotiate", variant: "default" },
  TEST: { label: "Test", className: "bg-foreground", text: "text-background" },
  SKIP: { label: "Skip", variant: "destructive" },
};

function when(iso: string): string {
  const date = new Date(iso);
  return `${date.getDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][date.getMonth()]}, ${date.getHours() % 12 || 12}:${String(date.getMinutes()).padStart(2, "0")} ${date.getHours() < 12 ? "am" : "pm"}`;
}


/** The scout's own uploads, newest first, with the buying verdict once the office has run it. */
export function Entries({ userId, vendors, active }: { userId: string; vendors: Vendor[]; active: boolean }) {
  const queue = useQueue();
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Links to the photos, signed with the scout's own session.
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const read = (extra: string) =>
        supabase.from("scout_entries").select(`id, item_name, vendor_id, quoted_price, ai_verdict, ai_reason, captured_at, photo_path${extra}`).eq("created_by", userId).order("captured_at", { ascending: false }).limit(40);
      let result = await read(", extra_photo_paths, price_unit, unit_size, unit_price");
      // Each later database update added columns. The list loads without the ones that are missing, newest first.
      if (result.error && /extra_photo_paths/.test(result.error.message)) result = await read(", price_unit, unit_size, unit_price");
      if (result.error && /price_unit|unit_size|unit_price/.test(result.error.message)) result = await read("");
      const { error } = result;
      const data = result.data as unknown as Record<string, unknown>[] | null;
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
          photos: [row.photo_path as string, ...(((row.extra_photo_paths as string[] | null | undefined) ?? []) as string[])].filter(Boolean),
          quotedAs:
            (row.price_unit === "dozen" || row.price_unit === "carton") && Number(row.unit_size) >= 2 && Number(row.unit_price) > 0
              ? { unit: row.price_unit, size: Number(row.unit_size), price: Number(row.unit_price) }
              : null,
        })),
      );
      const paths = (data ?? []).flatMap((row) => [row.photo_path as string, ...(((row.extra_photo_paths as string[] | null | undefined) ?? []) as string[])]).filter(Boolean);
      if (paths.length > 0) {
        const signed = await supabase.storage.from("scout-photos").createSignedUrls(paths, 3600);
        if (!signed.error && signed.data) {
          setPhotoUrls(Object.fromEntries(signed.data.flatMap((file) => (file.path && file.signedUrl ? [[file.path, file.signedUrl]] : []))));
        }
      }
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
      contentContainerClassName="gap-2.5 p-4 pb-6"
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} tintColor={color.ink} />}
      ListHeaderComponent={
        <View className="mb-1.5 gap-1">
          <Text className="text-xl font-bold">My entries</Text>
          <Text className="text-sm text-muted-foreground">{queue.pending > 0 ? `${queue.pending} still on this phone, waiting to upload.` : "Everything you captured is uploaded."}</Text>
          {problem && (
            <Alert className="mt-2 p-3">
              <Text className="text-sm">{problem}</Text>
            </Alert>
          )}
        </View>
      }
      ListEmptyComponent={entries && !problem ? <Text className="rounded-card border border-dashed border-border p-7 text-center text-sm text-muted-foreground">Nothing uploaded yet. Your captures show here with the buying verdict.</Text> : undefined}
      renderItem={({ item }) => {
        const verdict = item.verdict ? VERDICT[item.verdict] : null;
        const vendor = item.vendorId ? vendorName.get(item.vendorId) : undefined;
        return (
          <Card>
            <CardContent>
              <View className="flex-row items-start gap-2.5">
                <Text className="flex-1 font-semibold">{item.item}</Text>
                <Badge variant={verdict ? verdict.variant : "secondary"} className={verdict?.className}>
                  <Text className={verdict?.text}>{verdict ? verdict.label : "Waiting"}</Text>
                </Badge>
              </View>
              <Text className="text-sm text-muted-foreground">
                {item.price == null ? "No price" : item.quotedAs ? `${describeQuotedAs(item.quotedAs)} · ${money(item.price)} each` : money(item.price)}
                {vendor ? ` · ${vendor}` : ""} · {when(item.at)}
              </Text>
              {item.reason ? <Text className="text-sm">{item.reason}</Text> : null}
              {item.photos.length > 0 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="mt-1 gap-2">
                  {item.photos.map((path, at) => (
                    <Pressable
                      key={path}
                      disabled={!photoUrls[path]}
                      onPress={() => void Linking.openURL(photoUrls[path])}
                      accessibilityRole="imagebutton"
                      accessibilityLabel={`Open photo ${at + 1} of ${item.photos.length} of ${item.item}`}
                      className="size-16 overflow-hidden rounded-lg bg-muted"
                    >
                      {photoUrls[path] ? <Image source={{ uri: photoUrls[path] }} className="size-full" resizeMode="cover" /> : null}
                    </Pressable>
                  ))}
                </ScrollView>
              ) : null}
            </CardContent>
          </Card>
        );
      }}
    />
  );
}
