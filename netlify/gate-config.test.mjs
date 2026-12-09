import assert from "node:assert/strict";
import test from "node:test";
import { webcrypto } from "node:crypto";

test("le portail utilise la base de secours configurée, sans appel au projet historique", async t => {
  const previousNetlify = globalThis.Netlify;
  const previousFetch = globalThis.fetch;
  if (!globalThis.crypto) globalThis.crypto = webcrypto;
  const values = {
    SUPABASE_URL: "https://secours-test.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "publishable-test",
    GATE_SECRET: "secret-de-portail-pour-le-test-uniquement",
  };
  globalThis.Netlify = { env: { get: name => values[name] } };
  let calls = 0;
  globalThis.fetch = async (url, options) => {
    calls++;
    assert.equal(url, "https://secours-test.supabase.co/rest/v1/rpc/gate_login");
    assert.equal(options.headers.apikey, "publishable-test");
    assert.equal(JSON.parse(options.body).p_key, values.GATE_SECRET);
    return Response.json({ ok: true, fp: "empreinte-test" });
  };
  t.after(() => {
    globalThis.fetch = previousFetch;
    if (previousNetlify === undefined) delete globalThis.Netlify;
    else globalThis.Netlify = previousNetlify;
  });
  const { default: gate } = await import("./edge-functions/gate.js?configured-test");
  const response = await gate(new Request("https://ecole.test/_gate/login", {
    method: "POST", body: JSON.stringify({ role: "eleve", code: "code-test" }),
  }), { ip: "192.0.2.1" });
  assert.equal(response.status, 200);
  assert.ok(response.headers.get("set-cookie"));
  assert.equal(calls, 1);
});
