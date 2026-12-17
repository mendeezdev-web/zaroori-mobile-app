import type { Session } from "@supabase/supabase-js";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import "./global.css";

import { ActivityIndicator, Alert, Pressable, View } from "react-native";
import { Camera, ClipboardList, ShoppingBasket, type LucideIcon } from "lucide-react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";

import { Button } from "./src/components/ui/button";
import { Text } from "./src/components/ui/text";
import { type Catalog, cachedCatalog, fetchCatalog } from "./src/lib/catalog";
import { useBuyTasks } from "./src/lib/buy-tasks";
import { configured } from "./src/lib/config";
import { cn } from "./src/lib/utils";
import { pendingCount, startQueue, useQueue } from "./src/lib/queue";
import { supabase } from "./src/lib/supabase";
import { Capture } from "./src/screens/Capture";
import { Entries } from "./src/screens/Entries";
import { ToBuy } from "./src/screens/ToBuy";
import { SignIn } from "./src/screens/SignIn";
import { color } from "./src/theme";

type Tab = "capture" | "entries" | "buy";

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
      <View className="flex-1 items-center justify-center bg-background">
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
  // Items the office approved this scout to buy. The To buy tab shows only while there are some.
  const buy = useBuyTasks(queue.online);
  const shown: Tab = tab === "buy" && buy.tasks.length === 0 ? "capture" : tab;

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
    <SafeAreaView style={{ flex: 1, backgroundColor: color.background }} edges={["top", "left", "right", "bottom"]}>
      <View className="flex-row items-baseline gap-2 bg-primary px-4 py-3">
        <Text className="text-[22px] font-extrabold tracking-[-1px]">zaroori</Text>
        <Text className="text-sm font-bold">Scout</Text>
        <Text numberOfLines={1} className="flex-1 text-right text-xs opacity-70">{email}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Sign out" accessibilityState={{ busy: leaving, disabled: leaving }} disabled={leaving} hitSlop={10} onPress={() => void signOut()}>
          {leaving ? <ActivityIndicator size="small" color={color.muted} /> : <Text className="text-[13px] font-bold underline">Sign out</Text>}
        </Pressable>
      </View>

      {allowed === false ? (
        <Message title="This account cannot scout" body="Ask the owner to give your role the scout permission, then open the app again." action={<Button variant="outline" loading={leaving} onPress={() => void signOut()}><Text>Sign out</Text></Button>} />
      ) : (
        <>
          {/* Both tabs stay mounted, so a half-filled capture is not lost when the scout looks at the list. */}
          <View className={shown === "capture" ? "flex-1" : "hidden"}>
            <Capture
              userId={userId}
              catalog={catalog}
              active={shown === "capture"}
              onSeeEntries={() => setTab("entries")}
              onShopAdded={(vendor) =>
                setCatalog((now) => (now.vendors.some((item) => item.id === vendor.id) ? now : { ...now, vendors: [...now.vendors, vendor].sort((a, b) => a.name.localeCompare(b.name)) }))
              }
            />
          </View>
          <View className={shown === "entries" ? "flex-1" : "hidden"}>
            <Entries userId={userId} vendors={catalog.vendors} active={shown === "entries"} />
          </View>
          {buy.tasks.length > 0 && (
            <View className={shown === "buy" ? "flex-1" : "hidden"}>
              <ToBuy tasks={buy.tasks} onBought={buy.reload} />
            </View>
          )}

          <View className="flex-row border-t border-border bg-background" accessibilityRole="tablist">
            <TabButton label="Capture" icon={Camera} active={shown === "capture"} onPress={() => setTab("capture")} />
            {buy.tasks.length > 0 && <TabButton label="To buy" icon={ShoppingBasket} active={shown === "buy"} onPress={() => setTab("buy")} badge={buy.tasks.length} badgeLabel="to buy" />}
            <TabButton label="My entries" icon={ClipboardList} active={shown === "entries"} onPress={() => setTab("entries")} badge={queue.pending} />
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

function TabButton({ label, icon: Icon, active, onPress, badge = 0, badgeLabel = "waiting to upload" }: { label: string; icon: LucideIcon; active: boolean; onPress: () => void; badge?: number; badgeLabel?: string }) {
  return (
    <Pressable accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={badge > 0 ? `${label}, ${badge} ${badgeLabel}` : label} onPress={onPress} className="flex-1 items-center gap-0.5 pb-1.5 pt-2">
      <View className={cn("h-[30px] w-14 items-center justify-center rounded-full", active && "bg-primary")}>
        <Icon size={20} color={active ? color.ink : color.muted} />
        {badge > 0 && (
          <View className="absolute -right-1.5 -top-1 h-5 min-w-5 items-center justify-center rounded-full bg-foreground px-[5px]">
            <Text className="text-[11px] font-bold text-background">{badge}</Text>
          </View>
        )}
      </View>
      <Text className={cn("text-xs font-semibold", active ? "text-foreground" : "text-muted-foreground")}>{label}</Text>
    </Pressable>
  );
}

function Message({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  return (
    <View className="flex-1 items-center justify-center gap-2.5 bg-background p-8">
      <Text className="text-center text-lg font-bold">{title}</Text>
      <Text className="text-center text-[15px] text-muted-foreground">{body}</Text>
      {action}
    </View>
  );
}
