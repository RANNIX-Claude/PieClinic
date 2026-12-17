// Alta (idempotente) de la cuenta de la SUPERVISORA en DESARROLLO (pieclinic): supervisora@pieclinic.online, rol supervisor, todas las sucursales.
//   node --env-file=.env.local scripts/dev-alta-supervisora.mjs
// La clave se genera al azar, se guarda SOLO en docs/inventaristas_accesos.local (ignorado por git) y no se imprime.
import { randomBytes } from "node:crypto";
import fs from "node:fs";

const REF = "esximvxedczymlueyzfb", ORG = "00000000-0000-0000-0000-00000000c0de", T = process.env.SB_TOKEN, EMAIL = "supervisora@pieclinic.online";
if (!T) { console.error("Falta SB_TOKEN en .env.local"); process.exit(2); }
const api = (p, o = {}) => fetch(`https://api.supabase.com/v1/projects/${REF}${p}`, { ...o, headers: { Authorization: `Bearer ${T}`, "Content-Type": "application/json" } });
const sql = async query => { const r = await api("/database/query", { method: "POST", body: JSON.stringify({ query }) }); const j = await r.json(); if (!r.ok) throw new Error(j.message || JSON.stringify(j)); return j; };

let id = (await sql(`select id from auth.users where email='${EMAIL}'`))[0]?.id, pass = null;
if (!id) {
  const llaves = await (await api("/api-keys?reveal=true")).json();
  const service = (Array.isArray(llaves) ? llaves : []).find(k => k.name === "service_role")?.api_key;
  if (!service) { console.error("No pude obtener la llave de servicio"); process.exit(3); }
  pass = randomBytes(9).toString("base64url") + "7#";
  const r = await fetch(`https://${REF}.supabase.co/auth/v1/admin/users`, { method: "POST", headers: { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json" }, body: JSON.stringify({ email: EMAIL, password: pass, email_confirm: true }) });
  const u = await r.json(); if (!r.ok || !u.id) throw new Error(`no se creó ${EMAIL}: ${u.msg || u.message || r.status}`);
  id = u.id;
}
await sql(`insert into pieclinic.perfiles (id, organizacion_id, rol, nombre, email, sedes, activo) values ('${id}','${ORG}','supervisor','Supervisora','${EMAIL}', '{}', true)
           on conflict (id) do update set rol='supervisor', sedes='{}', activo=true`);
const ok = await sql(`select rol, activo, coalesce(cardinality(sedes),0) n_sedes from pieclinic.perfiles where id='${id}'`);
console.log("Perfil:", JSON.stringify(ok[0]));
if (pass) {
  fs.appendFileSync("docs/inventaristas_accesos.local", `\nSupervisora (todas las sucursales; elige la de hoy en la app)\n  usuario: ${EMAIL}\n  clave: ${pass}\n  Entrar en https://pieclinic.netlify.app/inv/ o en https://pieclinic.netlify.app/app/\n`);
  console.log("Cuenta creada. Clave guardada en docs/inventaristas_accesos.local");
} else console.log("La cuenta ya existía: clave sin cambio.");
