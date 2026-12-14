import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Button } from "../components/ui/button";
import { Field } from "../components/ui/field";
import { Input } from "../components/ui/input";
import { PasswordInput } from "../components/ui/password-input";
import { Text } from "../components/ui/text";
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
    <SafeAreaView style={{ flex: 1, backgroundColor: color.cream }}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerClassName="grow justify-center gap-4 p-6" keyboardShouldPersistTaps="handled">
          <View className="flex-row items-baseline gap-2">
            <Text className="text-[40px] font-extrabold tracking-[-1.5px]">zaroori</Text>
            <Text className="text-xl font-semibold">Scout</Text>
          </View>
          <Text className="text-muted-foreground">Sign in with the account the owner gave you.</Text>
          <Field label="Email">
            <Input value={email} onChangeText={setEmail} editable={!busy} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="username" autoComplete="email" />
          </Field>
          <Field label="Password">
            <PasswordInput value={password} onChangeText={setPassword} textContentType="password" autoComplete="current-password" onSubmitEditing={signIn} returnKeyType="go" />
          </Field>
          {error && <Text accessibilityRole="alert" className="text-[15px] text-destructive">{error}</Text>}
          <Button loading={busy} onPress={signIn}>
            <Text>{busy ? "Signing in…" : "Sign in"}</Text>
          </Button>
          <Text className="text-center text-sm text-muted-foreground">Forgot your password? Ask the owner to reset it from the dashboard.</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
