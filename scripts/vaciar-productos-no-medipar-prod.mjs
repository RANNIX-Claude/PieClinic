// Borra de PRODUCCIÓN los productos pausados que no son Medipar, con lo que cuelga de ellos (una sola transacción) y deja respaldo JSON.
//   node scripts/vaciar-productos-no-medipar-prod.mjs --confirmo-produccion
import fs from "fs"; import { cargarEnv } from "./lib/env.mjs";
if (!process.argv.includes("--confirmo-produccion")) { console.error("Falta --confirmo-produccion"); process.exit(3); }
const tok = cargarEnv().SB_TOKEN, S = "pieclinic", org = "00000000-0000-0000-0000-00000000c0de";
const sql = async (query) => { const r = await fetch("https://api.supabase.com/v1/projects/esximvxedczymlueyzfb/database/query", { method: "POST", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" }, body: JSON.stringify({ query }) }); const t = await r.text(); if (!r.ok) throw new Error(t.slice(0, 500)); return JSON.parse(t); };
const P = `(select id from ${S}.productos where organizacion_id='${org}' and estado='pausado' and coalesce(marca,'') not ilike '%medipar%')`;
const existe = new Set((await sql(`select table_name from information_schema.tables where table_schema='${S}'`)).map((r) => r.table_name));
const BORRAR = ["auditoria_fotos", "consumos_consulta", "conteo_capturas", "conteo_lineas", "devoluciones_proveedor", "historico_costos", "inventario_sede", "mermas",
  "recepcion_lineas", "traspaso_lineas", "venta_lineas", "pedido_especial_lineas", "oc_lineas", "oferta_componentes", "pedidos_web_lineas", "precios", "precios_lista",
  "proveedor_productos", "movimientos_inventario", "lotes_producto"].filter((t) => existe.has(t));
const NULIF = ["gasto_lineas", "notas_compra_lineas", "catalogo_proveedor_productos"].filter((t) => existe.has(t));
const HIJOS_LV = ["devoluciones_venta", "factura_conceptos", "plan_sesiones_consumo", "planes_adquiridos", "usos_promocion"].filter((t) => existe.has(t));
// respaldo
const resp = {};
for (const t of ["productos", ...BORRAR.filter((t) => ["precios", "inventario_sede", "proveedor_productos", "venta_lineas", "movimientos_inventario"].includes(t))]) {
  resp[t] = await sql(`select * from ${S}.${t} where ${t === "productos" ? "id" : "producto_id"} in ${P}`);
}
const f = "datos/respaldo_prod_productos_no_medipar_2026-12-02.json"; fs.writeFileSync(f, JSON.stringify(resp));
console.log("respaldo:", f, Object.entries(resp).map(([k, v]) => `${k}=${v.length}`).join(" "));
const LV = `(select id from ${S}.venta_lineas where producto_id in ${P})`;
const q = ["begin;"];
for (const t of [...BORRAR, ...HIJOS_LV]) q.push(`alter table ${S}.${t} disable trigger user;`);
q.push(`alter table ${S}.productos disable trigger user;`);
for (const t of NULIF) q.push(`update ${S}.${t} set producto_id = null where producto_id in ${P};`);
for (const t of HIJOS_LV) q.push(`delete from ${S}.${t} where venta_linea_id in ${LV};`);
if (existe.has("bono_detalle")) q.push(`update ${S}.bono_detalle set venta_linea_id = null where venta_linea_id in ${LV};`);
for (const t of BORRAR) q.push(`delete from ${S}.${t} where producto_id in ${P};`);
q.push(`delete from ${S}.productos where organizacion_id='${org}' and estado='pausado' and coalesce(marca,'') not ilike '%medipar%';`);
for (const t of [...BORRAR, ...HIJOS_LV]) q.push(`alter table ${S}.${t} enable trigger user;`);
q.push(`alter table ${S}.productos enable trigger user;`, "commit;");
await sql(q.join("\n"));
console.log(JSON.stringify(await sql(`select estado, (marca ilike '%medipar%') medipar, count(*) from ${S}.productos where organizacion_id='${org}' group by 1,2 order by 1,2`)));
console.log(JSON.stringify(await sql(`select (select count(*) from ${S}.venta_lineas where tipo='producto') lineas_producto, (select count(*) from ${S}.movimientos_inventario) movimientos, (select count(*) from ${S}.inventario_sede) inv_sede, (select count(*) from ${S}.precios where item_tipo='producto') precios, (select count(*) from ${S}.ventas) ventas, (select count(*) from ${S}.inventario_sede where existencia<0) negativos`)));
