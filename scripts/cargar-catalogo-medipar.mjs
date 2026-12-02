// Carga el catálogo MEDIPAR (extraído del PDF, ver datos/medipar/) como productos de una organización de Pie Firme.
//   node scripts/cargar-catalogo-medipar.mjs qa <organizacion_id>
// Una transacción: proveedor MEDIPAR + productos + vínculo proveedor_productos; después sube las imágenes al bucket pf-catalogo
// (<org>/productos/<id>.jpg) y fija imagen_path. SKU = ID del catálogo (los repetidos llevan sufijo -INF o -2). Sin precios ni costos:
// el catálogo no los trae (los productos entran en $0 hasta que administración fije precio de lista).
import fs from "fs";
import path from "path";
import { ambiente, conectar, ROOT, exigirConfirmacionProd } from "./lib/env.mjs";

const [amb, org] = process.argv.slice(2);
if (!amb || !/^[0-9a-f-]{36}$/i.test(org || "")) { console.error("uso: node scripts/cargar-catalogo-medipar.mjs qa|prod <organizacion_id>"); process.exit(2); }
exigirConfirmacionProd(amb);
const cfg = ambiente(amb);
const base = path.join(ROOT, "datos", "medipar");
const filas = JSON.parse(fs.readFileSync(path.join(base, "catalogo_medipar.json"), "utf8"));
const titulo = (s) => s.toLowerCase().replace(/(^|[ /\-(])([a-záéíóúñ])/g, (m, a, b) => a + b.toUpperCase());
const c = await conectar(cfg);
try {
  await c.query("begin");
  const pv = await c.query(
    `insert into piefirme.proveedores (organizacion_id, clave, nombre, dias_credito) values ($1, 'MEDIPAR', 'MEDIPAR', 30)
     on conflict do nothing returning id`, [org]);
  const provId = pv.rows[0]?.id ?? (await c.query(`select id from piefirme.proveedores where organizacion_id = $1 and clave = 'MEDIPAR'`, [org])).rows[0].id;
  let n = 0;
  const ids = [];
  for (const f of filas) {
    const pres = [f.tallas ? `Tallas: ${f.tallas}` : null, f.empaque ? `Empaque: ${f.empaque}` : null].filter(Boolean).join(" · ") || null;
    const r = await c.query(
      `insert into piefirme.productos (organizacion_id, sku, nombre, categoria, marca, presentacion, tipo, iva_tipo, estado, descripcion_web, origen, clave_alterna)
       values ($1,$2,$3,$4,'MEDIPAR',$5,'venta','16','activo',$6,'catalogo_medipar',$7) on conflict (organizacion_id, sku) do nothing returning id`,
      [org, f.sku, f.nombre || f.id, titulo(f.categoria || "General"), pres, f.descripcion || null, f.id]);
    if (!r.rows[0]) continue;
    n++; ids.push({ id: r.rows[0].id, f });
    await c.query(`insert into piefirme.proveedor_productos (organizacion_id, proveedor_id, producto_id, sku_proveedor) values ($1,$2,$3,$4) on conflict do nothing`, [org, provId, r.rows[0].id, f.id]);
  }
  await c.query("commit");
  console.log(`productos insertados: ${n} de ${filas.length}`);
  // imágenes
  let ok = 0, mal = 0;
  for (const { id, f } of ids) {
    if (!f.jpg) continue;
    const ruta = `${org}/productos/${id}.jpg`;
    const resp = await fetch(`${cfg.url}/storage/v1/object/pf-catalogo/${ruta}`, {
      method: "POST", headers: { Authorization: `Bearer ${cfg.service}`, apikey: cfg.service, "Content-Type": "image/jpeg", "x-upsert": "true" },
      body: fs.readFileSync(path.join(base, "imagenes", f.jpg)) });
    if (!resp.ok) { mal++; if (mal < 4) console.error("subida falló", f.sku, resp.status, (await resp.text()).slice(0, 120)); continue; }
    await c.query(`update piefirme.productos set imagen_path = $2 where id = $1`, [id, ruta]); ok++;
  }
  console.log(`imágenes subidas: ${ok} · fallidas: ${mal}`);
} catch (e) {
  await c.query("rollback").catch(() => {});
  console.error("ERROR (rollback):", e.message, e.detail || ""); process.exit(1);
} finally { await c.end(); }
