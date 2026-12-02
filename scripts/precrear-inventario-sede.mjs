// Pre-crea en inventario_sede una fila en 0 por cada producto y cada sucursal activa (no pisa filas existentes).
//   node scripts/precrear-inventario-sede.mjs prod --confirmo-produccion
import { cargarEnv } from "./lib/env.mjs";
const [amb] = process.argv.slice(2);
if (amb !== "prod" || !process.argv.includes("--confirmo-produccion")) { console.error("uso: node scripts/precrear-inventario-sede.mjs prod --confirmo-produccion"); process.exit(3); }
const tok = cargarEnv().SB_TOKEN, S = "pieclinic", org = "00000000-0000-0000-0000-00000000c0de";
const sql = async (query) => { const r = await fetch("https://api.supabase.com/v1/projects/esximvxedczymlueyzfb/database/query", { method: "POST", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" }, body: JSON.stringify({ query }) }); const t = await r.text(); if (!r.ok) throw new Error(t.slice(0, 500)); return JSON.parse(t); };
await sql(`insert into ${S}.inventario_sede (organizacion_id, sede_id, producto_id)
  select p.organizacion_id, s.id, p.id from ${S}.productos p join ${S}.sedes s on s.organizacion_id = p.organizacion_id and s.activa
   where p.organizacion_id = '${org}' on conflict (sede_id, producto_id) do nothing`);
console.log(JSON.stringify(await sql(`select s.nombre, count(i.*) filas, count(*) filter (where i.existencia <> 0) con_existencia from ${S}.sedes s left join ${S}.inventario_sede i on i.sede_id = s.id group by 1 order by 1`)));
console.log(JSON.stringify(await sql(`select (select count(*) from ${S}.productos) productos, (select count(*) from ${S}.productos p where not exists (select 1 from ${S}.inventario_sede i where i.producto_id = p.id)) sin_fila`)));
