import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Button, Field, Input, PasswordInput } from "../components/ui";
import { supabase } from "../lib/supabase";
import { color } from "../theme";

export function SignIn() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signIn = async () => {
    if (!email.trim() || !password) return setError("Enter your email and password.");
    setBusy(true);
    setError(null);
    try {
      const { error: failed } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (failed) setError(/invalid login/i.test(failed.message) ? "The email or password is wrong." : failed.message);
    } catch {
      setError("Could not sign in. Check your signal and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.flex}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <View style={styles.brand}>
            <Text style={styles.wordmark}>zaroori</Text>
            <Text style={styles.product}>Scout</Text>
          </View>
          <Text style={styles.lead}>Sign in with the account the owner gave you.</Text>
          <Field label="Email">
            <Input value={email} onChangeText={setEmail} editable={!busy} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="username" autoComplete="email" />
          </Field>
          <Field label="Password">
            <PasswordInput value={password} onChangeText={setPassword} textContentType="password" autoComplete="current-password" onSubmitEditing={signIn} returnKeyType="go" />
          </Field>
          {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
          <Button label={busy ? "Signing in…" : "Sign in"} onPress={signIn} busy={busy} />
          <Text style={styles.note}>Forgot your password? Ask the owner to reset it from the dashboard.</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.cream },
  flex: { flex: 1 },
  body: { flexGrow: 1, justifyContent: "center", gap: 16, padding: 24 },
  brand: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  wordmark: { fontSize: 40, fontWeight: "800", letterSpacing: -1.5, color: color.ink },
  product: { fontSize: 20, fontWeight: "600", color: color.ink },
  lead: { fontSize: 16, color: color.muted },
  error: { fontSize: 15, color: color.danger },
  note: { fontSize: 14, color: color.muted, textAlign: "center" },
});
