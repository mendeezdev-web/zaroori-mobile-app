import { useState } from "react";
import { Alert as NativeAlert, Image, ScrollView, View } from "react-native";

import { Button } from "../components/ui/button";
import { Card, CardContent } from "../components/ui/card";
import { Input } from "../components/ui/input";
import { Text } from "../components/ui/text";
import type { BuyTask } from "../lib/buy-tasks";
import { postToDashboard } from "../lib/dashboard";
import { money } from "../lib/units";

/**
 * What the office told this scout to buy: the item, the shop and how many. "I bought it" adds the pieces to stock and
 * puts the product on the store, so the scout says it once, with the number actually bought.
 */
export function ToBuy({ tasks, onBought }: { tasks: BuyTask[]; onBought: () => void }) {
  const [qty, setQty] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const bought = async (task: BuyTask) => {
    if (busy) return;
    setBusy(task.id);
    const reply = await postToDashboard<{ listed: boolean; note: string | null }>("/api/mobile/scout-buy", { entry_id: task.id, qty: qty[task.id] ?? String(task.qty) }, 60_000);
    setBusy(null);
    if (!reply.ok) {
      NativeAlert.alert("Not saved", reply.error ?? "No signal, or the server did not answer. Try again in a moment.");
      return;
    }
    NativeAlert.alert("Thanks", reply.body.listed ? "It is in stock and live on the store." : reply.body.note ?? "It is in stock.");
    onBought();
  };

  return (
    <ScrollView contentContainerClassName="gap-2.5 p-4 pb-6" keyboardShouldPersistTaps="handled">
      <View className="mb-1.5 gap-1">
        <Text className="text-xl font-bold">To buy</Text>
        <Text className="text-sm text-muted-foreground">The office approved these. Buy them, then tap I bought it.</Text>
      </View>
      {tasks.map((task) => (
        <Card key={task.id} className="border-l-4 border-l-primary">
          <CardContent>
            <View className="flex-row gap-3">
              {task.photo ? <Image source={{ uri: task.photo }} className="size-20 rounded-lg border border-border" resizeMode="cover" accessibilityLabel={task.item} /> : <View className="size-20 rounded-lg border border-border bg-secondary" />}
              <View className="flex-1 gap-0.5">
                <Text className="font-semibold">{task.item}</Text>
                <Text className="text-sm text-muted-foreground">{[task.shop, task.price != null ? `${money(task.price)} each` : null].filter(Boolean).join(" · ")}</Text>
                <Text className="mt-1 text-lg font-bold">Buy {task.qty.toLocaleString("en-PK")} {task.qty === 1 ? "piece" : "pieces"}</Text>
              </View>
            </View>
            {task.note ? <Text className="rounded-lg bg-secondary px-2.5 py-2 text-xs text-muted-foreground">{task.note}</Text> : null}
            <View className="mt-1 flex-row gap-2">
              <Input
                accessibilityLabel={`Pieces bought of ${task.item}`}
                keyboardType="number-pad"
                className="w-28 tabular-nums"
                value={qty[task.id] ?? String(task.qty)}
                onChangeText={(text) => setQty((now) => ({ ...now, [task.id]: text.replace(/[^0-9]/g, "").slice(0, 6) }))}
              />
              <Button className="flex-1" loading={busy === task.id} disabled={busy !== null} onPress={() => void bought(task)}>
                <Text>I bought it</Text>
              </Button>
            </View>
          </CardContent>
        </Card>
      ))}
    </ScrollView>
  );
}
