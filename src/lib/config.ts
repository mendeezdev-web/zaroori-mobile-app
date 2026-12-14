// Addresses the app talks to. Set in .env (see .env.example); EXPO_PUBLIC_ values are built into the app.
// The Supabase key here is the public "anon" key, the same one the website ships. Row-level security
// in the database decides what a signed-in scout can read and write.
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";
/** The dashboard's address, with no slash at the end. Used only to name an item from its photo. */
export const DASHBOARD_URL = (process.env.EXPO_PUBLIC_DASHBOARD_URL ?? "").replace(/\/+$/, "");

export const configured = SUPABASE_URL !== "" && SUPABASE_ANON_KEY !== "";
