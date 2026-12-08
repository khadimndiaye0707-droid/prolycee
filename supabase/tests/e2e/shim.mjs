// Mini-serveur de test qui imite l'API Supabase (auth anonyme + RPC + lecture de tables) au-dessus du VRAI Postgres local.
// Les fonctions SQL, les règles RLS et les droits sont ceux du schéma ProLycée ; seul le transport HTTP est simulé.
import http from "node:http";
import crypto from "node:crypto";
import pg from "pg";
const pool = new pg.Pool({ host: "/tmp/pgtest", port: 54329, user: "postgres", database: "t", max: 10 });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "*" };
const send = (res, code, body, extra = {}) => { res.writeHead(code, { ...CORS, "content-type": "application/json", ...extra }); res.end(body === undefined ? "" : JSON.stringify(body)); };
const uidOf = (req) => { try { const t = (req.headers.authorization || "").replace(/^Bearer /, ""); const p = JSON.parse(Buffer.from(t.split(".")[1], "base64url")); return p.sub || null; } catch { return null; } };
const session = (uid) => { const exp = Math.floor(Date.now() / 1000) + 3600;
  const user = { id: uid, aud: "authenticated", role: "authenticated", is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
  return { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: uid, role: "authenticated", exp, aud: "authenticated" })}.sig`, token_type: "bearer", expires_in: 3600, expires_at: exp, refresh_token: uid, user }; };
const readBody = (req) => new Promise((r) => { let d = ""; req.on("data", (c) => (d += c)); req.on("end", () => r(d ? JSON.parse(d) : {})); });
const ident = /^[a-z_][a-z0-9_]*$/;

async function asUser(uid, fn) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query(uid ? "set local role authenticated" : "set local role anon");
    await c.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.headers', $2, true)", [uid || "", JSON.stringify({ "x-forwarded-for": "10.0.0.1" })]);
    const r = await fn(c);
    await c.query("commit");
    return r;
  } catch (e) { await c.query("rollback").catch(() => {}); throw e; } finally { c.release(); }
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  try {
    if (req.method === "OPTIONS") return send(res, 204);
    const p = url.pathname;
    if (p === "/auth/v1/signup") return send(res, 200, session(crypto.randomUUID()));
    if (p === "/auth/v1/token") { const b = await readBody(req); return send(res, 200, session(b.refresh_token || crypto.randomUUID())); }
    if (p === "/auth/v1/logout") return send(res, 204);
    if (p === "/auth/v1/user") { const u = uidOf(req); return u ? send(res, 200, session(u).user) : send(res, 401, { message: "no" }); }
    const uid = uidOf(req);
    if (p.startsWith("/rest/v1/rpc/")) {
      const fn = p.split("/").pop(); const args = await readBody(req);
      if (!ident.test(fn)) return send(res, 404, { message: "?" });
      const out = await asUser(uid, async (c) => {
        const meta = (await c.query("select proretset, (select typtype from pg_type t where t.oid=prorettype) as tt, prorettype::regtype::text as rt from pg_proc where proname=$1 and pronamespace='public'::regnamespace limit 1", [fn])).rows[0];
        if (!meta) throw Object.assign(new Error(`Could not find the function ${fn}`), { code: "PGRST202" });
        const keys = Object.keys(args); const vals = keys.map((k) => (args[k] !== null && typeof args[k] === "object" ? JSON.stringify(args[k]) : args[k] === null ? null : String(args[k])));
        const call = `${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")})`;
        if (meta.rt === "void") { await c.query(`select ${call}`, vals); return { void: true }; }
        if (meta.proretset || meta.tt === "c") { const r = await c.query(`select to_jsonb(t) as r from ${call} t`, vals); return { v: meta.proretset ? r.rows.map((x) => x.r) : r.rows[0]?.r ?? null }; }
        return { v: (await c.query(`select ${call} as r`, vals)).rows[0].r };
      });
      return out.void ? send(res, 204) : send(res, 200, out.v);
    }
    if (p.startsWith("/rest/v1/")) {
      const table = p.split("/").pop(); if (!ident.test(table)) return send(res, 404, { message: "?" });
      const params = [...url.searchParams.entries()]; const where = []; const vals = []; let order = "", limit = "", cols = "*";
      for (const [k, v] of params) {
        if (k === "select") { const cs = v.split(",").map((s) => s.trim()); if (cs.every((s) => s === "*" || ident.test(s))) cols = cs.join(","); }
        else if (k === "order") { const [c, d] = v.split("."); if (ident.test(c)) order = ` order by ${c} ${d === "desc" ? "desc" : "asc"}`; }
        else if (k === "limit") limit = ` limit ${parseInt(v, 10)}`;
        else if (ident.test(k) && v.startsWith("eq.")) { vals.push(v.slice(3)); where.push(`${k}::text = $${vals.length}`); }
      }
      const rows = await asUser(uid, async (c) => (await c.query(`select ${cols} from ${table}${where.length ? " where " + where.join(" and ") : ""}${order}${limit}`, vals)).rows);
      if ((req.headers.accept || "").includes("vnd.pgrst.object")) return rows.length === 1 ? send(res, 200, rows[0]) : send(res, 406, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" });
      return send(res, 200, rows);
    }
    send(res, 404, { message: "not found" });
  } catch (e) { send(res, 400, { code: e.code || "P0001", message: e.message }); }
}).listen(54500, () => console.log("shim ok"));
