// Valeurs publiques historiques, conservées pour les déploiements existants.
// Chaque nouveau projet peut fournir sa paire URL/clé sans modifier le code.
const DEFAULT_URL = "https://winfcuvshinsxielsnln.supabase.co";
const DEFAULT_KEY = "sb_publishable_DAHanJxjvlh61GukxXfXUQ_NvVomXGf";

export function getSupabaseConfig(readEnv = () => undefined) {
  const url = String(readEnv("SUPABASE_URL") || "").trim();
  const key = String(readEnv("SUPABASE_PUBLISHABLE_KEY") || "").trim();
  if (Boolean(url) !== Boolean(key)) {
    throw new Error("Renseigne ensemble SUPABASE_URL et SUPABASE_PUBLISHABLE_KEY pour cibler la même base.");
  }
  return { url: url || DEFAULT_URL, key: key || DEFAULT_KEY };
}
