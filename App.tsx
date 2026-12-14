import type { Session } from "@supabase/supabase-js";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";

import { Button } from "./src/components/ui";
import { type Catalog, cachedCatalog, fetchCatalog } from "./src/lib/catalog";
import { configured } from "./src/lib/config";
import { pendingCount, startQueue, useQueue } from "./src/lib/queue";
import { supabase } from "./src/lib/supabase";
import { Capture } from "./src/screens/Capture";
import { Entries } from "./src/screens/Entries";
import { SignIn } from "./src/screens/SignIn";
import { color } from "./src/theme";

type Tab = "capture" | "entries";

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      {configured ? <Root /> : <Message title="The app is not set up" body="Its server addresses are missing. Copy .env.example to .env, fill it in, and start the app again." />}
    </SafeAreaProvider>
  );
}

function Root() {
  // undefined while the saved sign-in is being read from the phone.
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id ?? null;
  useEffect(() => {
    if (session !== undefined) startQueue(userId);
  }, [session, userId]);

  if (session === undefined) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={color.ink} />
      </View>
    );
  }
  if (!session) return <SignIn />;
  return <Home key={session.user.id} userId={session.user.id} email={session.user.email ?? ""} />;
}

function Home({ userId, email }: { userId: string; email: string }) {
  const [tab, setTab] = useState<Tab>("capture");
  const [catalog, setCatalog] = useState<Catalog>({ vendors: [], skus: [] });
  // null until the server answers. With no signal it stays null and the scout carries on: the server checks every upload anyway.
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const queue = useQueue();

  useEffect(() => {
    let current = true;
    void cachedCatalog().then((saved) => {
      if (current) setCatalog((now) => (now.vendors.length > 0 ? now : saved));
    });
    void fetchCatalog().then((fresh) => {
      if (current && fresh) setCatalog(fresh);
    });
    void supabase.rpc("authorize", { p: "scout.create" }).then(({ data, error }) => {
      if (current && !error) setAllowed(data === true);
    });
    return () => {
      current = false;
    };
  }, [userId, queue.online]);

  const [leaving, setLeaving] = useState(false);
  const signOut = async () => {
    if (leaving) return;
    setLeaving(true);
    const waiting = await pendingCount().catch(() => 0);
    Alert.alert(
      "Sign out?",
      waiting > 0 ? `${waiting} ${waiting === 1 ? "entry is" : "entries are"} not uploaded yet. They stay on this phone and upload the next time you sign in.` : undefined,
      [
        { text: "Cancel", style: "cancel", onPress: () => setLeaving(false) },
        // The spinner stays until the sign-in screen takes over. It stops only if signing out fails.
        { text: "Sign out", style: "destructive", onPress: () => void supabase.auth.signOut({ scope: "local" }).then(({ error }) => { if (error) setLeaving(false); }, () => setLeaving(false)) },
      ],
      { onDismiss: () => setLeaving(false) },
    );
  };

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right", "bottom"]}>
      <View style={styles.header}>
        <Text style={styles.wordmark}>zaroori</Text>
        <Text style={styles.product}>Scout</Text>
        <Text numberOfLines={1} style={styles.email}>{email}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Sign out" accessibilityState={{ busy: leaving, disabled: leaving }} disabled={leaving} hitSlop={10} onPress={() => void signOut()}>
          {leaving ? <ActivityIndicator size="small" color={color.muted} /> : <Text style={styles.signOut}>Sign out</Text>}
        </Pressable>
      </View>

      {allowed === false ? (
        <Message title="This account cannot scout" body="Ask the owner to give your role the scout permission, then open the app again." action={<Button label="Sign out" variant="outline" busy={leaving} onPress={() => void signOut()} />} />
      ) : (
        <>
          {/* Both tabs stay mounted, so a half-filled capture is not lost when the scout looks at the list. */}
          <View style={[styles.flex, tab !== "capture" && styles.hidden]}>
            <Capture userId={userId} catalog={catalog} active={tab === "capture"} onSeeEntries={() => setTab("entries")} />
          </View>
          <View style={[styles.flex, tab !== "entries" && styles.hidden]}>
            <Entries userId={userId} vendors={catalog.vendors} active={tab === "entries"} />
          </View>

          <View style={styles.tabs} accessibilityRole="tablist">
            <TabButton label="Capture" glyph="📷" active={tab === "capture"} onPress={() => setTab("capture")} />
            <TabButton label="My entries" glyph="📋" active={tab === "entries"} onPress={() => setTab("entries")} badge={queue.pending} />
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

function TabButton({ label, glyph, active, onPress, badge = 0 }: { label: string; glyph: string; active: boolean; onPress: () => void; badge?: number }) {
  return (
    <Pressable accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={badge > 0 ? `${label}, ${badge} waiting to upload` : label} onPress={onPress} style={styles.tab}>
      <View style={[styles.tabPill, active && styles.tabPillOn]}>
        <Text style={styles.tabGlyph}>{glyph}</Text>
        {badge > 0 && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{badge}</Text>
          </View>
        )}
      </View>
      <Text style={[styles.tabLabel, active && styles.tabLabelOn]}>{label}</Text>
    </Pressable>
  );
}

function Message({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  return (
    <View style={styles.center}>
      <Text style={styles.messageTitle}>{title}</Text>
      <Text style={styles.messageBody}>{body}</Text>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  hidden: { display: "none" },
  screen: { flex: 1, backgroundColor: color.background },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, padding: 32, backgroundColor: color.background },
  header: { flexDirection: "row", alignItems: "baseline", gap: 8, backgroundColor: color.yellow, paddingHorizontal: 16, paddingVertical: 12 },
  wordmark: { fontSize: 22, fontWeight: "800", letterSpacing: -1, color: color.ink },
  product: { fontSize: 14, fontWeight: "700", color: color.ink },
  email: { flex: 1, textAlign: "right", fontSize: 12, color: color.ink, opacity: 0.7 },
  signOut: { fontSize: 13, fontWeight: "700", color: color.ink, textDecorationLine: "underline" },
  tabs: { flexDirection: "row", borderTopWidth: 1, borderTopColor: color.border, backgroundColor: color.background },
  tab: { flex: 1, alignItems: "center", gap: 2, paddingTop: 8, paddingBottom: 6 },
  tabPill: { width: 56, height: 30, alignItems: "center", justifyContent: "center", borderRadius: 15 },
  tabPillOn: { backgroundColor: color.yellow },
  tabGlyph: { fontSize: 18 },
  tabLabel: { fontSize: 12, fontWeight: "600", color: color.muted },
  tabLabelOn: { color: color.text },
  badge: { position: "absolute", top: -4, right: -6, minWidth: 20, height: 20, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: color.ink, paddingHorizontal: 5 },
  badgeText: { fontSize: 11, fontWeight: "700", color: color.white },
  messageTitle: { fontSize: 18, fontWeight: "700", color: color.text, textAlign: "center" },
  messageBody: { fontSize: 15, color: color.muted, textAlign: "center" },
});
