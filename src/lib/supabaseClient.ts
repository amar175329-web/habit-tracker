import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { IS_LOCAL_ONLY } from "./envMode";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** env na ho (ya public local-only build) to sync band: app pehle jaisa local chalta hai */
export const supabase: SupabaseClient | null =
  !IS_LOCAL_ONLY && url && anonKey
    ? createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } })
    : null;
