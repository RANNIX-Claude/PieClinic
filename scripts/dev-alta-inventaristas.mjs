// Alta (idempotente) de las 5 sucursales faltantes y de 7 cuentas de inventarista (una por sucursal) en DESARROLLO (pieclinic).
//   node --env-file=.env.local scripts/dev-alta-inventaristas.mjs
// Las claves se generan al azar, se guardan SOLO en docs/inventaristas_accesos.local (ignorado por git) y no se imprimen.
// La service_role se obtiene con SB_TOKEN y vive solo en memoria.
import { randomBytes } from "node:crypto";
import fs from "node:fs";

const REF = "esximvxedczymlueyzfb", ORG = "00000000-0000-0000-0000-00000000c0de", T = process.env.SB_TOKEN;
if (!T) { console.error("Falta SB_TOKEN en .env.local"); process.exit(2); }
const api = (p, o = {}) => fetch(`https://api.supabase.com/v1/projects/${REF}${p}`, { ...o, headers: { Authorization: `Bearer ${T}`, "Content-Type": "application/json" } });
const sql = async query => { const r = await api("/database/query", { method: "POST", body: JSON.stringify({ query }) }); const j = await r.json(); if (!r.ok) throw new Error(j.message || JSON.stringify(j)); return j; };
const esc = s => String(s).replace(/'/g, "''");

const NUEVAS = [
  { codigo: "03", clave: "CHC", nombre: "Pie Clinic Chalco Centro", direccion: "Calle Vicente Guerrero Mz 003, Chalco Centro, C.P. 56604, Chalco de Díaz Covarrubias, Edo. de México. Local L2 (primer local a la derecha entrando a la plaza)", telefono: "55 1115 2468" },
  { codigo: "04", clave: "TEP", nombre: "Pie Clinic Centro Tepozán", direccion: "Centro Tepozán, Los Reyes Acaquilpan s/n, Tepozanes, C.P. 56420, Edo. de México. Planta alta, local PA C40 (frente a Cinépolis)", telefono: "55 6234 2983" },
  { codigo: "05", clave: "GIX", nombre: "Pie Clinic Galerías Ixtapaluca", direccion: "Blvd. Cuauhtémoc No. 3, Col. Centro, Ixtapaluca, Edo. de México, C.P. 56530. Local A8 (a lado de Modatelas, parte externa de la plaza)", telefono: "55 5831 9465" },
  { codigo: "06", clave: "SIX", nombre: "Pie Clinic Sendero Ixtapaluca", direccion: "Carretera Federal México-Cuautla 1, Col. Hacienda Las Palmas 1, C.P. 56535, Ixtapaluca, Edo. de México. Local E4 (entrada de Cinépolis, a lado de AT&T)", telefono: "55 1710 1042" },
  { codigo: "07", clave: "PDV", nombre: "Pie Clinic Pabellón del Valle", direccion: "Av. Universidad 740, Col. Santa Cruz Atoyac, Benito Juárez, C.P. 03310, CDMX. Local A2 PB", telefono: "55 9210 0698" },
];
for (const s of NUEVAS) {
  const ya = await sql(`select 1 from pieclinic.sedes where organizacion_id='${ORG}' and (codigo_corto='${s.codigo}' or clave='${s.clave}')`);
  if (!ya.length) await sql(`insert into pieclinic.sedes (organizacion_id, clave, nombre, direccion, telefono, codigo_corto) values ('${ORG}','${s.clave}','${esc(s.nombre)}','${esc(s.direccion)}','${s.telefono}','${s.codigo}')`);
}
const sedes = await sql(`select id, nombre, codigo_corto from pieclinic.sedes where organizacion_id='${ORG}' order by codigo_corto`);
console.log(`Sucursales en desarrollo: ${sedes.length}`);

const llaves = await (await api("/api-keys?reveal=true")).json();
const service = (Array.isArray(llaves) ? llaves : []).find(k => k.name === "service_role")?.api_key;
if (!service) { console.error("No pude obtener la llave de servicio"); process.exit(3); }
const URL_ = `https://${REF}.supabase.co`, h = { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json" };

const clave = () => randomBytes(9).toString("base64url") + "7#";
const filas = [];
for (let i = 0; i < sedes.length && i < 7; i++) {
  const sede = sedes[i], email = `inv${i + 1}@pieclinic.online`;
  const ex = await sql(`select id from auth.users where email='${email}'`);
  let id = ex[0]?.id, pass = null;
  if (!id) {
    pass = clave();
    const r = await fetch(`${URL_}/auth/v1/admin/users`, { method: "POST", headers: h, body: JSON.stringify({ email, password: pass, email_confirm: true }) });
    const u = await r.json(); if (!r.ok || !u.id) throw new Error(`no se creó ${email}: ${u.msg || u.message || r.status}`);
    id = u.id;
  }
  await sql(`insert into pieclinic.perfiles (id, organizacion_id, rol, nombre, email, sedes, activo) values ('${id}','${ORG}','inventarista','Inventario ${esc(sede.nombre)}','${email}', array['${sede.id}']::uuid[], true)
             on conflict (id) do update set rol='inventarista', sedes=excluded.sedes, activo=true`);
  filas.push({ email, sede: sede.nombre, pass: pass ?? "(ya existía: clave sin cambio)" });
}
const verif = await sql(`select count(*)::int n from pieclinic.perfiles p where p.rol='inventarista' and p.inv_sede_id = p.sedes[1] and p.inv_sede_id is not null`);
console.log(`Inventaristas con sucursal asignada: ${verif[0].n}`);
fs.writeFileSync("docs/inventaristas_accesos.local", `Accesos de la app «Actualización de sucursales» (desarrollo). Entrar en https://pieclinic.netlify.app/inv/\n\n` + filas.map(f => `${f.sede}\n  usuario: ${f.email}\n  clave:   ${f.pass}\n`).join("\n"));
console.log("Listo. Accesos en docs/inventaristas_accesos.local");
