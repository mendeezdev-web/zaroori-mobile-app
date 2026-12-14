import * as React from "react";
import { FlatList, Modal, Pressable, View } from "react-native";
import { ChevronDown } from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { cn } from "../../lib/utils";
import { Button } from "./button";
import { Input, PLACEHOLDER } from "./input";
import { Text } from "./text";

export type Option = { id: string; title: string; detail?: string };

/** A field that opens a full-screen, searchable list. Stands in for a dropdown, which phones do not have. */
function PickerField({
  title,
  placeholder,
  value,
  options,
  onChange,
  invalid = false,
  noneLabel,
}: {
  title: string;
  placeholder: string;
  value: string | null;
  options: Option[];
  onChange: (id: string | null) => void;
  invalid?: boolean;
  /** When set, the list starts with this choice, which clears the field. */
  noneLabel?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const chosen = options.find((option) => option.id === value);
  const shown = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((option) => `${option.title} ${option.detail ?? ""}`.toLowerCase().includes(q)) : options;
  }, [options, query]);

  const pick = (id: string | null) => {
    onChange(id);
    setOpen(false);
    setQuery("");
  };

  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`${title}: ${chosen ? chosen.title : placeholder}`} onPress={() => setOpen(true)} className={cn("min-h-touch flex-row items-center gap-2 rounded-field border border-input bg-background px-3.5", invalid && "border-destructive")}>
        <Text numberOfLines={1} className={cn("flex-1", !chosen && "text-muted-foreground")}>
          {chosen ? chosen.title : noneLabel && value === null ? noneLabel : placeholder}
        </Text>
        <ChevronDown size={18} color={PLACEHOLDER} />
      </Pressable>

      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: "#FFFFFF" }}>
          <View className="flex-row items-center justify-between pl-4 pr-1">
            <Text className="text-lg font-bold">{title}</Text>
            <Button variant="ghost" className="px-3" onPress={() => setOpen(false)}>
              <Text>Close</Text>
            </Button>
          </View>
          {options.length > 8 && <Input value={query} onChangeText={setQuery} placeholder="Search" autoCorrect={false} className="mx-4 mb-2" />}
          <FlatList
            data={shown}
            keyExtractor={(option) => option.id}
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={
              noneLabel && !query ? (
                <Pressable onPress={() => pick(null)} className="min-h-touch justify-center border-b border-border px-4 py-2.5 active:bg-muted">
                  <Text className={cn(value === null && "font-bold")}>{noneLabel}</Text>
                </Pressable>
              ) : undefined
            }
            ListEmptyComponent={<Text className="p-6 text-center text-[15px] text-muted-foreground">{options.length === 0 ? "Nothing to pick yet. Open the app once with signal to load the list." : "Nothing matches."}</Text>}
            renderItem={({ item }) => (
              <Pressable onPress={() => pick(item.id)} className="min-h-touch justify-center border-b border-border px-4 py-2.5 active:bg-muted">
                <Text className={cn(item.id === value && "font-bold")}>{item.title}</Text>
                {item.detail ? <Text className="mt-0.5 text-[13px] text-muted-foreground">{item.detail}</Text> : null}
              </Pressable>
            )}
          />
        </SafeAreaView>
      </Modal>
    </>
  );
}

export { PickerField };
