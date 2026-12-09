import assert from "node:assert/strict";
import test from "node:test";
import { getSupabaseConfig } from "./supabase-config.js";

test("sans configuration : mêmes valeurs historiques pour le site et le portail", () => {
  const a = getSupabaseConfig();
  assert.match(a.url, /^https:\/\/.+\.supabase\.co$/);
  assert.ok(a.key);
  assert.deepEqual(getSupabaseConfig(() => ""), a);
});

test("une autre base est configurée par une paire URL/clé, sans mélange", () => {
  const values = { SUPABASE_URL: " https://secours.supabase.co ", SUPABASE_PUBLISHABLE_KEY: " cle-publique-de-test " };
  assert.deepEqual(getSupabaseConfig(name => values[name]), {
    url: "https://secours.supabase.co", key: "cle-publique-de-test",
  });
});

test("une configuration partielle est refusée avant tout accès à la mauvaise base", () => {
  for (const field of ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY"]) {
    assert.throws(() => getSupabaseConfig(name => name === field ? "valeur-de-test" : ""), /Renseigne ensemble/);
  }
});
