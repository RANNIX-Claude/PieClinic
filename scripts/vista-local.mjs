// Base de datos LOCAL y desechable para revisar pantallas sin tocar QA ni desarrollo: PGlite con las migraciones del repo y datos ficticios (vista-local.sql),
// detrás de una imitación mínima de la API de Supabase (acceso, consultas, altas, cambios y funciones; con RLS). Nada sale de esta computadora.
//   node scripts/vista-local.mjs [puerto=5190]
// Y la app compilada contra ella:
//   VITE_SUPABASE_URL=http://localhost:5190 VITE_SUPABASE_ANON_KEY=local VITE_DB_SCHEMA=piefirme npx vite build --outDir <carpeta>
// Entra con cualquier contraseña: local@prueba.test (superadministrador). Los archivos (Storage) no se simulan.
import fs from "fs";
import http from "http";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { ROOT } from "./lib/env.mjs";

const puerto = Number(process.argv[2] ?? 5190);
const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), instance_id uuid, aud text, role text, email text, encrypted_password text, email_confirmed_at timestamptz, confirmation_token text, recovery_token text, email_change_token_new text, email_change text, raw_app_meta_data jsonb, raw_user_meta_data jsonb, created_at timestamptz, updated_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon') $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('sub', auth.uid(), 'role', auth.role()) $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean default false);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
  grant usage on schema public, auth, storage to anon, authenticated;
  create schema if not exists extensions;
  create function extensions.digest(text,text) returns bytea language sql as $$ select decode(md5($1),'hex') $$;
  create function extensions.digest(bytea,text) returns bytea language sql as $$ select decode(md5($1),'hex') $$;
`);
const cargar = async (carpeta) => {
  const d = path.join(ROOT, carpeta), mal = [];
  for (const f of fs.readdirSync(d).filter((x) => x.endsWith(".sql")).sort()) {
    try { await db.exec(fs.readFileSync(path.join(d, f), "utf8").replace(/create extension[^;]*;/gi, "")); }
    catch (e) { await db.exec("rollback").catch(() => {}); mal.push(`${f}: ${e.message.slice(0, 110)}`); }
  }
  console.log(`${carpeta}: ${mal.length ? `${mal.length} no cargan\n  ${mal.join("\n  ")}` : "todo cargado"}`);
};
await cargar("migraciones");
for (const parte of fs.readFileSync(path.join(ROOT, "scripts/vista-local.sql"), "utf8").replace(/\r/g, "").split(/;\n(?=insert|update|select|do |alter)/)) {
  try { await db.exec(parte); } catch (e) { console.log(`datos: ${parte.trim().slice(0, 90)} → ${e.message}`); }
}

const UID = "00000000-0000-0000-0000-00000000f001", CORREO = "local@prueba.test";
await db.query("insert into piefirme.rannix_staff (user_id, nombre) values ($1, 'Local') on conflict do nothing", [UID]).catch((e) => console.log("staff:", e.message));

const lit = (v) => (v == null ? "null" : `'${String(typeof v === "object" ? JSON.stringify(v) : v).replace(/'/g, "''")}'`);
const id = (s) => { if (!/^[a-z_][a-z0-9_]*$/i.test(s)) throw new Error(`nombre inválido: ${s}`); return `"${s}"`; };
const OPS = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" };
const partir = (s) => { const r = []; let n = 0, q = false, a = ""; for (const c of s) { if (c === '"') q = !q; if (!q && c === "(") n++; if (!q && c === ")") n--; if (c === "," && !n && !q) { r.push(a); a = ""; } else a += c; } return a ? [...r, a] : r; };
function cond(col, expr) {
  if (expr.startsWith("not.")) return `not coalesce(${cond(col, expr.slice(4))}, false)`;
  const i = expr.indexOf("."), op = expr.slice(0, i), v = expr.slice(i + 1), c = id(col);
  if (OPS[op]) return `${c} ${OPS[op]} ${lit(v)}`;
  if (op === "is") return `${c} is ${/^(null|true|false)$/.test(v) ? v : "null"}`;
  if (op === "in") { const xs = partir(v.slice(1, -1)).map((x) => lit(x.replace(/^"|"$/g, ""))); return xs.length ? `${c} in (${xs})` : "false"; }
  if (op === "like" || op === "ilike") return `${c}::text ${op} ${lit(v.replace(/\*/g, "%"))}`;
  if (op === "cs") return `${c} @> ${lit(v)}`;
  if (op === "ov") return `${c} && ${lit(v)}`;
  throw new Error(`operador ${op}`);
}
const logica = (s, une) => `(${partir(s.replace(/^\(|\)$/g, "")).map((x) => { const m = /^(and|or)(\(.*\))$/.exec(x); if (m) return logica(m[2], m[1]); const i = x.indexOf("."); return cond(x.slice(0, i), x.slice(i + 1)); }).join(` ${une} `)})`;
const donde = (sp) => { const w = []; for (const [k, v] of sp) { if (["select", "order", "limit", "offset", "on_conflict", "columns"].includes(k)) continue; w.push(k === "or" || k === "and" ? logica(v, k) : cond(k, v)); } return w.length ? ` where ${w.join(" and ")}` : ""; };
const cols = (sp) => { const s = sp.get("select"); if (!s || s === "*") return "*"; const c = partir(s).filter((x) => !x.includes("(")); return c.includes("*") || !c.length ? "*" : c.map(id).join(","); };

async function rest(req, url, cuerpo) {
  const nombre = url.pathname.slice("/rest/v1/".length), sp = url.searchParams, met = req.method;
  if (nombre.startsWith("rpc/")) {
    const fn = nombre.slice(4), args = met === "GET" ? Object.fromEntries(sp) : cuerpo ?? {}, ks = Object.keys(args);
    const f = (await db.query("select proretset, proargnames n, array(select format_type(t, null) from unnest(coalesce(proallargtypes, proargtypes::oid[])) with ordinality u(t, o) order by o) t from pg_proc where pronamespace = 'piefirme'::regnamespace and proname = $1", [fn])).rows.find((x) => ks.every((k) => (x.n ?? []).includes(k)));
    if (!f) return [404, { code: "PGRST202", message: `Could not find the function ${fn}` }];
    const val = (k) => { const t = f.t[f.n.indexOf(k)], v = args[k]; return Array.isArray(v) && t.endsWith("[]") ? (v.length ? `array[${v.map(lit)}]::${t}` : `'{}'::${t}`) : `${lit(v)}::${t}`; };
    const llamada = `piefirme.${id(fn)}(${ks.map((k) => `${id(k)} => ${val(k)}`)})`;
    const r = (await db.query(f.proretset ? `select coalesce(json_agg(t), '[]')::text j from ${llamada} t` : `select to_json(${llamada})::text j`)).rows[0].j;
    return [200, r == null ? null : JSON.parse(r)];
  }
  const t = `piefirme.${id(nombre)}`, json = async (sql) => JSON.parse((await db.query(`with t as (${sql}) select coalesce(json_agg(t), '[]')::text j from t`)).rows[0].j);
  if (met === "GET" || met === "HEAD") {
    const w = donde(sp), ord = sp.get("order")?.split(",").map((o) => { const [c, ...m] = o.split("."); return `${id(c)} ${m.includes("desc") ? "desc" : "asc"}${m.includes("nullslast") ? " nulls last" : ""}`; }).join(", ");
    const lim = Math.min(Number(sp.get("limit") ?? 1000), 1000), off = Number(sp.get("offset") ?? 0);
    const total = /count=/.test(req.headers.prefer ?? "") ? Number((await db.query(`select count(*) n from ${t}${w}`)).rows[0].n) : null;
    const filas = met === "HEAD" ? [] : await json(`select ${cols(sp)} from ${t}${w}${ord ? ` order by ${ord}` : ""} limit ${lim} offset ${off}`);
    return [200, filas, { "content-range": `${off}-${off + Math.max(filas.length - 1, 0)}/${total ?? "*"}` }];
  }
  if (met === "DELETE") return [200, await json(`delete from ${t}${donde(sp)} returning *`)];
  if (met === "PATCH") { const ks = Object.keys(cuerpo); return [200, await json(`update ${t} set ${ks.map((k) => `${id(k)} = (select ${id(k)} from json_populate_record(null::${t}, ${lit(cuerpo)}))`)}${donde(sp)} returning *`)]; }
  const fs2 = [].concat(cuerpo), ks = [...new Set(fs2.flatMap(Object.keys))].map(id);
  return [201, await json(`insert into ${t} (${ks}) select ${ks} from json_populate_recordset(null::${t}, ${lit(JSON.stringify(fs2))}) returning *`)];
}
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const usuario = { id: UID, aud: "authenticated", role: "authenticated", email: CORREO, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const sesion = () => { const exp = Math.floor(Date.now() / 1000) + 86400; return { access_token: `${b64({ alg: "none" })}.${b64({ sub: UID, role: "authenticated", exp })}.x`, token_type: "bearer", expires_in: 86400, expires_at: exp, refresh_token: "local", user: usuario }; };

let turno = Promise.resolve();   // PGlite tiene una sola conexión: una petición a la vez
http.createServer((req, res) => {
  const partes = [];
  req.on("data", (c) => partes.push(c));
  req.on("end", () => { turno = turno.then(async () => {
    const url = new URL(req.url, "http://localhost"), texto = Buffer.concat(partes).toString();
    const cab = { "access-control-allow-origin": req.headers.origin ?? "*", "access-control-allow-headers": req.headers["access-control-request-headers"] ?? "*", "access-control-allow-methods": "GET,POST,PATCH,DELETE,HEAD,OPTIONS", "access-control-expose-headers": "content-range", "content-type": "application/json" };
    const enviar = (n, c, x = {}) => { res.writeHead(n, { ...cab, ...x }); res.end(req.method === "HEAD" || c === undefined ? undefined : JSON.stringify(c)); };
    if (req.method === "OPTIONS") return enviar(200);
    if (url.pathname === "/auth/v1/token") return enviar(200, sesion());
    if (url.pathname === "/auth/v1/user") return enviar(200, usuario);
    if (url.pathname.startsWith("/auth/")) return enviar(200, {});
    if (!url.pathname.startsWith("/rest/v1/")) return enviar(404, { message: "no simulado" });
    const con = /^Bearer .+\..+\./.test(req.headers.authorization ?? "");
    try {
      await db.exec(`begin; select set_config('request.jwt.claim.sub', '${con ? UID : ""}', true), set_config('request.jwt.claim.role', '${con ? "authenticated" : "anon"}', true); set local role ${con ? "authenticated" : "anon"}`);
      const [n, c, x] = await rest(req, url, texto ? JSON.parse(texto) : null);
      await db.exec("commit");
      if (/pgrst\.object/.test(req.headers.accept ?? "") && Array.isArray(c)) return c.length === 1 ? enviar(n, c[0], x) : enviar(406, { code: "PGRST116", message: `${c.length} filas` });
      enviar(n, c, x);
    } catch (e) {
      await db.exec("rollback").catch(() => {});
      console.log(`✗ ${req.method} ${decodeURIComponent(req.url).slice(0, 200)} → ${e.message}`);
      enviar(400, { code: e.code ?? "XX000", message: e.message });
    }
  }).catch((e) => console.log("fallo:", e.message)); });
}).listen(puerto, "127.0.0.1", () => console.log(`listo en http://localhost:${puerto}`));
