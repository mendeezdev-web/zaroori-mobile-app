import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import { AppState } from "react-native";

import { SUPABASE_ANON_KEY, SUPABASE_URL, configured } from "./config";

/**
 * The one Supabase client. The session is kept on the phone, so a scout stays signed in between
 * launches and the app opens with no signal. Placeholder values keep the client from throwing when
 * .env is missing; the app shows a setup message instead (see App.tsx).
 */
export const supabase = createClient(configured ? SUPABASE_URL : "https://not-configured.invalid", configured ? SUPABASE_ANON_KEY : "not-configured", {
  auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
});

// Refresh the sign-in only while the app is on screen.
AppState.addEventListener("change", (state) => {
  if (state === "active") supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});
