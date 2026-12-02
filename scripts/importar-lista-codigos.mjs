// Importa la lista «CODIGOS DE BARRA 2026» (datos/tynor/lista_codigos_2026.json) como variantes de producto: modelo, color, talla, código de barras y precio.
//   node scripts/importar-lista-codigos.mjs qa <organizacion_id> [--aplicar]      (sin --aplicar: ROLLBACK)
// Una transacción. SKU o variante que ya existe no se toca. Escribe datos/tynor/observaciones.csv con lo que quedó sin código, sin precio o repetido.
// Solo QA por conexión directa; producción se carga por la API de administración con otro script, y solo con confirmación.
import fs from "fs"; import path from "path";
import { ambiente, conectar, ROOT, arg } from "./lib/env.mjs";
import { conectarApi } from "./lib/api-pg.mjs";
import { convertirListaCodigos } from "../src/lib/plataforma/listaCodigos.js";
const [amb, org] = process.argv.slice(2);
if (!["qa", "dev"].includes(amb) || !/^[0-9a-f-]{36}$/i.test(org || "")) { console.error("uso: node scripts/importar-lista-codigos.mjs qa <organizacion_id> [--aplicar]"); process.exit(2); }
const filas = JSON.parse(fs.readFileSync(path.join(ROOT, "datos", "tynor", "lista_codigos_2026.json"), "utf8"));
const { variantes, observaciones } = convertirListaCodigos(filas);
fs.writeFileSync(path.join(ROOT, "datos", "tynor", "observaciones.csv"), "sku,hoja,motivo\n" + observaciones.map((o) => `${o.sku},${o.hoja},"${o.motivo}"`).join("\n"));
if (amb === "dev" && !arg("--aplicar")) { console.error("dev (API) no admite corrida en seco: use --aplicar"); process.exit(2); }
const c = amb === "dev" ? await conectarApi() : await conectar(ambiente("qa"));
try {
  await c.query("begin");
  let nuevos = 0, existentes = 0, precios = 0;
  for (const v of variantes) {
    const r = await c.query(
      `insert into piefirme.productos (organizacion_id, sku, nombre, categoria, marca, tipo, iva_tipo, estado, origen, clave_alterna, codigo_barras, modelo, color, talla)
       values ($1,$2,$3,$4,$5,'venta','16','activo','lista_codigos_2026',$6,$7,$6,$8,$9) on conflict do nothing returning id`,
      [org, v.sku, v.nombre, v.categoria, v.marca, v.modelo, v.codigo_barras, v.color, v.talla]);
    if (!r.rows[0]) { existentes++; continue; }
    nuevos++;
    if (v.precio) { await c.query(`insert into piefirme.precios (organizacion_id, item_tipo, producto_id, vigente_desde, precio, tipo_precio, motivo) values ($1,'producto',$2,current_date,$3,'fijo','Alta desde lista de códigos de barras 2026')`, [org, r.rows[0].id, v.precio]); precios++; }
  }
  console.log(`lista: ${filas.length} renglones → ${variantes.length} variantes · nuevos: ${nuevos} · ya existían/omitidos: ${existentes} · precios: ${precios} · observaciones: ${observaciones.length}`);
  const [t] = (await c.query(`select count(*) total, count(distinct modelo) modelos, count(codigo_barras) con_codigo from piefirme.productos where origen='lista_codigos_2026'`)).rows;
  console.log("después:", JSON.stringify(t));
  if (arg("--aplicar")) { await c.query("commit"); console.log("COMMIT"); } else { await c.query("rollback"); console.log("ROLLBACK (corrida en seco)"); }
} catch (e) { await c.query("rollback").catch(() => {}); console.error("ERROR:", e.message, e.detail || ""); process.exit(1); }
finally { await c.end(); }
