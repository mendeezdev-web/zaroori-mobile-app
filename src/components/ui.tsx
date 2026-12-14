import { type ReactNode, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Modal, Pressable, type StyleProp, StyleSheet, Text, TextInput, type TextInputProps, View, type ViewStyle } from "react-native";
import { Eye, EyeOff } from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { TOUCH, color, radius } from "../theme";

export function Button({
  label,
  onPress,
  variant = "primary",
  disabled = false,
  busy = false,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: "primary" | "outline" | "ghost";
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [styles.button, variant === "primary" && styles.primary, variant === "outline" && styles.outline, off && styles.off, pressed && styles.pressed, style]}
    >
      {busy && <ActivityIndicator color={variant === "primary" ? color.ink : color.muted} style={styles.spinner} />}
      <Text style={[styles.buttonText, variant === "ghost" && styles.ghostText]}>{label}</Text>
    </Pressable>
  );
}

export function Field({ label, error, hint, children }: { label: string; error?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {children}
      {error ? <Text style={styles.error}>{error}</Text> : hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

export function Input({ invalid = false, style, ...props }: TextInputProps & { invalid?: boolean }) {
  return <TextInput placeholderTextColor={color.muted} {...props} style={[styles.input, invalid && styles.invalid, style]} />;
}

/** A password field with an eye button that shows or hides what was typed. */
export function PasswordInput({ invalid = false, style, ...props }: Omit<TextInputProps, "secureTextEntry"> & { invalid?: boolean }) {
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  return (
    <View style={styles.passwordWrap}>
      <TextInput placeholderTextColor={color.muted} autoCapitalize="none" autoCorrect={false} {...props} secureTextEntry={!shown} style={[styles.input, styles.passwordInput, invalid && styles.invalid, style]} />
      <Pressable accessibilityRole="button" accessibilityLabel={shown ? "Hide password" : "Show password"} hitSlop={6} onPress={() => setShown((now) => !now)} style={({ pressed }) => [styles.eye, pressed && styles.pressed]}>
        <Icon size={22} color={color.muted} />
      </Pressable>
    </View>
  );
}

export type Option = { id: string; title: string; detail?: string };

/** A field that opens a full-screen, searchable list. Stands in for a dropdown, which phones do not have. */
export function PickerField({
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
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const chosen = options.find((option) => option.id === value);
  const shown = useMemo(() => {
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
      <Pressable accessibilityRole="button" accessibilityLabel={`${title}: ${chosen ? chosen.title : placeholder}`} onPress={() => setOpen(true)} style={[styles.input, styles.picker, invalid && styles.invalid]}>
        <Text numberOfLines={1} style={[styles.pickerText, !chosen && styles.placeholder]}>
          {chosen ? chosen.title : noneLabel && value === null ? noneLabel : placeholder}
        </Text>
        <Text style={styles.chevron}>▾</Text>
      </Pressable>

      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <SafeAreaView style={styles.sheet}>
          <View style={styles.sheetHead}>
            <Text style={styles.sheetTitle}>{title}</Text>
            <Button label="Close" variant="ghost" onPress={() => setOpen(false)} style={styles.sheetClose} />
          </View>
          {options.length > 8 && <Input value={query} onChangeText={setQuery} placeholder="Search" autoCorrect={false} style={styles.search} />}
          <FlatList
            data={shown}
            keyExtractor={(option) => option.id}
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={
              noneLabel && !query ? (
                <Pressable onPress={() => pick(null)} style={styles.row}>
                  <Text style={[styles.rowTitle, value === null && styles.rowChosen]}>{noneLabel}</Text>
                </Pressable>
              ) : undefined
            }
            ListEmptyComponent={<Text style={styles.empty}>{options.length === 0 ? "Nothing to pick yet. Open the app once with signal to load the list." : "Nothing matches."}</Text>}
            renderItem={({ item }) => (
              <Pressable onPress={() => pick(item.id)} style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
                <Text style={[styles.rowTitle, item.id === value && styles.rowChosen]}>{item.title}</Text>
                {item.detail ? <Text style={styles.rowDetail}>{item.detail}</Text> : null}
              </Pressable>
            )}
          />
        </SafeAreaView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: TOUCH, flexDirection: "row", alignItems: "center", justifyContent: "center", borderRadius: radius.field, paddingHorizontal: 18 },
  primary: { backgroundColor: color.yellow },
  outline: { borderWidth: 1, borderColor: color.border, backgroundColor: color.background },
  off: { opacity: 0.5 },
  pressed: { opacity: 0.8 },
  spinner: { marginRight: 8 },
  buttonText: { fontSize: 16, fontWeight: "600", color: color.ink },
  ghostText: { color: color.muted },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: "600", color: color.text },
  error: { fontSize: 14, color: color.danger },
  hint: { fontSize: 14, color: color.muted },
  input: { minHeight: TOUCH, borderWidth: 1, borderColor: color.border, borderRadius: radius.field, paddingHorizontal: 14, fontSize: 16, color: color.text, backgroundColor: color.background },
  invalid: { borderColor: color.danger },
  passwordWrap: { justifyContent: "center" },
  passwordInput: { paddingRight: TOUCH },
  eye: { position: "absolute", right: 0, width: TOUCH, height: TOUCH, alignItems: "center", justifyContent: "center" },
  picker: { flexDirection: "row", alignItems: "center", gap: 8 },
  pickerText: { flex: 1, fontSize: 16, color: color.text },
  placeholder: { color: color.muted },
  chevron: { fontSize: 16, color: color.muted },
  sheet: { flex: 1, backgroundColor: color.background },
  sheetHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: 16, paddingRight: 4 },
  sheetTitle: { fontSize: 18, fontWeight: "700", color: color.text },
  sheetClose: { paddingHorizontal: 12 },
  search: { marginHorizontal: 16, marginBottom: 8 },
  row: { minHeight: TOUCH, justifyContent: "center", paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.border },
  rowPressed: { backgroundColor: color.surface },
  rowTitle: { fontSize: 16, color: color.text },
  rowChosen: { fontWeight: "700" },
  rowDetail: { marginTop: 2, fontSize: 13, color: color.muted },
  empty: { padding: 24, textAlign: "center", fontSize: 15, color: color.muted },
});
