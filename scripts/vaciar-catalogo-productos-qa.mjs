// Vacía piefirme.productos y todo lo que cuelga de ellos (solo QA, organización indicada). Una sola transacción.
//   node scripts/vaciar-catalogo-productos-qa.mjs <organizacion_id> [--aplicar]      (sin --aplicar: corrida en seco con ROLLBACK)
// Antes de borrar guarda un respaldo JSON de productos, precios, inventario_sede y proveedor_productos en datos/.
import fs from "fs";
import path from "path";
import { ambiente, conectar, ROOT } from "./lib/env.mjs";

const org = process.argv[2];
const aplicar = process.argv.includes("--aplicar");
if (!/^[0-9a-f-]{36}$/i.test(org || "")) { console.error("uso: node scripts/vaciar-catalogo-productos-qa.mjs <organizacion_id> [--aplicar]"); process.exit(2); }
const cfg = ambiente("qa");
const c = await conectar(cfg);
const P = `(select id from piefirme.productos where organizacion_id = '${org}')`;

// Tablas con producto_id: se borran sus filas (orden: hijos antes que padres cuando hay dependencia conocida).
const BORRAR = ["auditoria_fotos", "consumos_consulta", "conteo_capturas", "conteo_lineas", "devoluciones_proveedor", "historico_costos",
  "inventario_sede", "mermas", "recepcion_lineas", "traspaso_lineas", "venta_lineas", "pedido_especial_lineas", "oc_lineas", "oferta_componentes",
  "pedidos_web_lineas", "precios", "precios_lista", "proveedor_productos", "movimientos_inventario", "lotes_producto"];
const NULIFICAR = ["gasto_lineas", "notas_compra_lineas", "catalogo_proveedor_productos"];
const RESPALDO = ["productos", "precios", "inventario_sede", "proveedor_productos"];

try {
  const resp = {};
  for (const t of RESPALDO) {
    const col = t === "productos" ? "id" : "producto_id";
    resp[t] = (await c.query(`select * from piefirme.${t} where ${col} in ${P}`)).rows;
  }
  const f = path.join(ROOT, "datos", `respaldo_qa_productos_${new Date().toISOString().slice(0, 10)}.json`);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(resp));
  console.log("respaldo:", f, Object.entries(resp).map(([k, v]) => `${k}=${v.length}`).join(" "));

  await c.query("begin");
  const tocadas = [...BORRAR, ...NULIFICAR];
  // triggers de usuario fuera (inmutabilidad, kardex, recálculos); se vuelven a activar al final de la misma transacción
  for (const t of BORRAR) await c.query(`alter table piefirme.${t} disable trigger user`);
  await c.query("alter table piefirme.productos disable trigger user");
  for (const t of NULIFICAR) {
    if (!(await c.query(`select to_regclass('piefirme.${t}') r`)).rows[0].r) { console.log(`  ${t}: no existe en este ambiente, se omite`); continue; }
    const r = await c.query(`update piefirme.${t} set producto_id = null where producto_id in ${P}`);
    console.log(`  ${t}: producto_id → null en ${r.rowCount}`);
  }
  // hijos de las líneas de venta de producto (devoluciones, conceptos de factura…)
  const LV = `(select id from piefirme.venta_lineas where producto_id in ${P})`;
  for (const t of ["devoluciones_venta", "factura_conceptos", "plan_sesiones_consumo", "planes_adquiridos", "usos_promocion"]) {
    await c.query(`alter table piefirme.${t} disable trigger user`);
    const r = await c.query(`delete from piefirme.${t} where venta_linea_id in ${LV}`);
    console.log(`  ${t} (de líneas de venta): ${r.rowCount} borradas`);
    await c.query(`alter table piefirme.${t} enable trigger user`);
  }
  await c.query(`update piefirme.bono_detalle set venta_linea_id = null where venta_linea_id in ${LV}`);
  for (const t of BORRAR) {
    const r = await c.query(`delete from piefirme.${t} where producto_id in ${P}`);
    console.log(`  ${t}: ${r.rowCount} borradas`);
  }
  const rp = await c.query(`delete from piefirme.productos where organizacion_id = '${org}'`);
  console.log(`  productos: ${rp.rowCount} borrados`);
  for (const t of BORRAR) await c.query(`alter table piefirme.${t} enable trigger user`);
  await c.query("alter table piefirme.productos enable trigger user");
  if (aplicar) { await c.query("commit"); console.log("COMMIT: aplicado en QA."); }
  else { await c.query("rollback"); console.log("ROLLBACK: corrida en seco, nada cambió."); }
} catch (e) {
  await c.query("rollback").catch(() => {});
  console.error("ERROR (rollback):", e.message, e.detail || "", e.constraint || ""); process.exit(1);
} finally { await c.end(); }
