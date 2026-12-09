/* global Netlify */
// Portail d'accès : voir netlify/gate-core.js. Variable à définir dans Netlify : GATE_SECRET.
import { createGate } from "../gate-core.js";
import { getSupabaseConfig } from "../../supabase-config.js";

const configSupabase = getSupabaseConfig((name) => Netlify.env.get(name));

const gate = createGate({
  env: (k) => Netlify.env.get(k),
  supabaseUrl: configSupabase.url,
  supabaseKey: configSupabase.key,
});

export default (request, context) => gate(request, context);
export const config = { path: "/*" };
