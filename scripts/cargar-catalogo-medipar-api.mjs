// Carga el catálogo MEDIPAR (datos/medipar/) por la API de administración de Supabase (para producción, donde no hay contraseña de BD en .env.local).
//   node scripts/cargar-catalogo-medipar-api.mjs <ref_proyecto> <esquema> <bucket> <organizacion_id> [--confirmo-produccion]
// Solo AGREGA: SKU que ya existe no se toca. Reusa el proveedor «Medipar» si existe (si no, crea MEDIPAR). Sube cada imagen a <bucket>/<org>/productos/<id>.jpg
// ANTES de insertar y fija imagen_path solo si la subida salió bien. La service_role se pide a la API en memoria y nunca se imprime.
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { cargarEnv, ROOT } from "./lib/env.mjs";

const [ref, esquema, bucket, org] = process.argv.slice(2);
if (!ref || !/^[a-z][a-z0-9_]{2,30}$/.test(esquema || "") || !/^pc-|^pf-/.test(bucket || "") || !/^[0-9a-f-]{36}$/i.test(org || "")) {
  console.error("uso: node scripts/cargar-catalogo-medipar-api.mjs <ref> <esquema> <bucket> <organizacion_id> [--confirmo-produccion]"); process.exit(2);
}
if (esquema === "pieclinic" && !process.argv.includes("--confirmo-produccion")) { console.error("Producción: falta --confirmo-produccion."); process.exit(3); }
const env = cargarEnv(); const tok = env.SB_TOKEN;
if (!tok) { console.error("falta SB_TOKEN"); process.exit(2); }
const api = "https://api.supabase.com/v1/projects/" + ref;
const sql = async (query) => {
  const r = await fetch(api + "/database/query", { method: "POST", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" }, body: JSON.stringify({ query }) });
  const t = await r.text(); if (!r.ok) throw new Error(`SQL ${r.status}: ${t.slice(0, 400)}`); return JSON.parse(t);
};
const keys = await (await fetch(api + "/api-keys?reveal=true", { headers: { Authorization: "Bearer " + tok } })).json();
const service = keys.find((k) => k.name === "service_role")?.api_key;
if (!service) { console.error("no obtuve la service_role"); process.exit(1); }
const url = `https://${ref}.supabase.co`;

const base = path.join(ROOT, "datos", "medipar");
const filas = JSON.parse(fs.readFileSync(path.join(base, "catalogo_medipar.json"), "utf8"));
const titulo = (s) => s.toLowerCase().replace(/(^|[ /\-(])([a-záéíóúñ])/g, (m, a, b) => a + b.toUpperCase());
const q = (s) => (s == null || s === "" ? "null" : "'" + String(s).replace(/'/g, "''") + "'");

// SKU ya existentes: no se tocan
const ya = new Set((await sql(`select sku from ${esquema}.productos where organizacion_id = '${org}'`)).map((r) => r.sku));
const nuevas = filas.filter((f) => !ya.has(f.sku)).map((f) => ({ ...f, uuid: crypto.randomUUID() }));
console.log(`catálogo: ${filas.length} · ya existen: ${filas.length - nuevas.length} · por agregar: ${nuevas.length}`);

// 1) imágenes
let ok = 0, mal = 0;
const cola = nuevas.filter((f) => f.jpg);
await Promise.all(Array.from({ length: 5 }, async () => {
  while (cola.length) {
    const f = cola.pop();
    const ruta = `${org}/productos/${f.uuid}.jpg`;
    const resp = await fetch(`${url}/storage/v1/object/${bucket}/${ruta}`, { method: "POST",
      headers: { Authorization: `Bearer ${service}`, apikey: service, "Content-Type": "image/jpeg", "x-upsert": "true" }, body: fs.readFileSync(path.join(base, "imagenes", f.jpg)) });
    if (resp.ok) { f.ruta = ruta; ok++; } else { mal++; if (mal < 4) console.error("subida falló", f.sku, resp.status, (await resp.text()).slice(0, 100)); }
  }
}));
console.log(`imágenes subidas: ${ok} · fallidas: ${mal}`);

// 2) base de datos (una transacción)
const vals = nuevas.map((f) => {
  const pres = [f.tallas ? `Tallas: ${f.tallas}` : null, f.empaque ? `Empaque: ${f.empaque}` : null].filter(Boolean).join(" · ") || null;
  return `('${f.uuid}', ${q(f.sku)}, ${q(f.nombre || f.id)}, ${q(titulo(f.categoria || "General"))}, ${q(pres)}, ${q(f.descripcion)}, ${q(f.id)}, ${q(f.ruta)})`;
}).join(",\n  ");
const prov = (await sql(`select id from ${esquema}.proveedores where organizacion_id = '${org}' and lower(nombre) = 'medipar' limit 1`))[0]?.id;
const provSql = prov ? `'${prov}'::uuid` : "(select id from nuevo_prov)";
const query = `begin;
${prov ? "" : `with nuevo_prov as (insert into ${esquema}.proveedores (organizacion_id, clave, nombre, dias_credito) values ('${org}', 'MEDIPAR', 'MEDIPAR', 30) returning id) select 1;`}
with d(id, sku, nombre, categoria, presentacion, descripcion, clave_alt, imagen) as (values
  ${vals}
), ins as (
  insert into ${esquema}.productos (id, organizacion_id, sku, nombre, categoria, marca, presentacion, tipo, iva_tipo, estado, descripcion_web, origen, clave_alterna, imagen_path)
  select d.id::uuid, '${org}', d.sku, d.nombre, d.categoria, 'MEDIPAR', d.presentacion, 'venta', '16', 'activo', d.descripcion, 'catalogo_medipar', d.clave_alt, d.imagen
    from d on conflict (organizacion_id, sku) do nothing returning id, sku
)
insert into ${esquema}.proveedor_productos (organizacion_id, proveedor_id, producto_id, sku_proveedor)
select '${org}', ${prov ? provSql : `(select id from ${esquema}.proveedores where organizacion_id = '${org}' and clave = 'MEDIPAR')`}, ins.id, d.clave_alt from ins join d on d.sku = ins.sku
on conflict do nothing;
commit;`;
await sql(query);
const r = (await sql(`select count(*) total, count(*) filter (where origen = 'catalogo_medipar') medipar, count(*) filter (where origen = 'catalogo_medipar' and imagen_path is not null) con_img from ${esquema}.productos where organizacion_id = '${org}'`))[0];
console.log("listo:", JSON.stringify(r));
