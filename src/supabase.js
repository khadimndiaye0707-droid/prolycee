import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "../supabase-config.js";

// Clé « publishable » : elle est faite pour être publique (la sécurité est dans les règles RLS de Supabase).
const config = getSupabaseConfig((name) => name === "SUPABASE_URL"
  ? import.meta.env.VITE_SUPABASE_URL
  : import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY);

export const supabase = createClient(config.url, config.key);
