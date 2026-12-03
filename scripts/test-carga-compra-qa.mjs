// Prueba de punta a punta de la carga de compras en QA, SIEMPRE con ROLLBACK (no deja nada): lee la factura simulada (XML), cruza los renglones con el
// catálogo como lo hace la pantalla, registra la compra como administrador en la sucursal indicada y revisa existencia, kardex, precio de compra y ficha del proveedor.
//   node scripts/test-carga-compra-qa.mjs [archivo.xml] ["nombre de la sucursal"]
import fs from "fs"; import path from "path";
import { ambiente, conectar, ROOT } from "./lib/env.mjs";
import { leerCfdi } from "../src/lib/plataforma/compraCfdi.js";
import { cruzarConceptos } from "../src/lib/plataforma/compraCruce.js";
const archivo = process.argv[2] || path.join(ROOT, "datos", "pruebas_compras", "FACTURA_SIMULADA_SC-1001.xml");
const nombreSede = process.argv[3] || "Pie Clinic Centenario";
const ORG = "00000000-0000-0000-0000-00000000c0de";
const f = leerCfdi(fs.readFileSync(archivo, "utf8"));
if (!f.ok) { console.error("la factura no se pudo leer:", f.errores); process.exit(1); }
const c = await conectar(ambiente("qa"));
let fallas = 0; const ok = (cond, msg) => { console.log(`${cond ? "  ✓" : "  ✖"} ${msg}`); if (!cond) fallas++; };
try {
  await c.query("begin");
  const { rows: productos } = await c.query(`select id, sku, nombre, clave_alterna, codigo_barras from piefirme.productos where organizacion_id = $1`, [ORG]);
  const { rows: [prov] } = await c.query(`select id from piefirme.proveedores where organizacion_id = $1 and (upper(coalesce(rfc,'')) = $2 or lower(nombre) = 'super confort') limit 1`, [ORG, f.emisor.rfc]);
  const { rows: vinculos } = await c.query(`select producto_id, sku_proveedor from piefirme.proveedor_productos where proveedor_id = $1`, [prov?.id]);
  const { rows: [sede] } = await c.query(`select id from piefirme.sedes where organizacion_id = $1 and nombre = $2`, [ORG, nombreSede]);
  const cruce = cruzarConceptos(f.conceptos, productos, vinculos);
  ok(cruce.every((x) => x.via === "clave"), `los ${f.conceptos.length} renglones se ligaron por código de barras`);
  const ids = cruce.map((x) => x.producto_id);
  const antes = Object.fromEntries((await c.query(`select producto_id, existencia from piefirme.inventario_sede where sede_id = $1 and producto_id = any($2)`, [sede.id, ids])).rows.map((r) => [r.producto_id, Number(r.existencia)]));
  await c.query(`set local role postgres; select set_config('request.jwt.claims', json_build_object('sub', (select id::text from piefirme.perfiles where rol = 'administrador' and activo and organizacion_id = '${ORG}' order by created_at limit 1), 'role', 'authenticated')::text, true); set local role authenticated;`);
  const p_doc = { sede_id: sede.id, proveedor_id: prov?.id, rfc_emisor: f.emisor.rfc, fecha: new Date().toISOString().slice(0, 10), serie: f.serie, folio: f.folio, uuid_fiscal: f.uuid,
    subtotal: f.subtotal, iva: f.iva, total: f.total, fuente: "xml", nota: "prueba automática (rollback)" };
  const p_lineas = f.conceptos.map((x, i) => ({ producto_id: ids[i], descripcion: x.descripcion, clave_proveedor: x.clave, cantidad: x.cantidad, costo_unitario: x.costoUnitario, importe: x.importe }));
  const { rows: [{ r }] } = await c.query(`select piefirme.compra_registrar($1::jsonb, $2::jsonb) r`, [JSON.stringify(p_doc), JSON.stringify(p_lineas)]);
  ok(r.renglones === f.conceptos.length, `compra ${r.folio} registrada con ${r.renglones} renglones`);
  let dup = null; await c.query("savepoint s"); try { await c.query(`select piefirme.compra_registrar($1::jsonb, $2::jsonb)`, [JSON.stringify(p_doc), JSON.stringify(p_lineas)]); } catch (e) { dup = e.message; } await c.query("rollback to savepoint s");
  ok(/ya se cargó/.test(dup ?? ""), "la misma factura (UUID) no se puede cargar dos veces");
  await c.query("reset role");
  const despues = Object.fromEntries((await c.query(`select producto_id, existencia from piefirme.inventario_sede where sede_id = $1 and producto_id = any($2)`, [sede.id, ids])).rows.map((r) => [r.producto_id, Number(r.existencia)]));
  ok(f.conceptos.every((x, i) => (despues[ids[i]] ?? 0) - (antes[ids[i]] ?? 0) === x.cantidad), `la existencia en ${nombreSede} subió ${f.conceptos.map((x) => x.cantidad).join("/")} piezas por producto (${f.conceptos.reduce((a, x) => a + x.cantidad, 0)} en total)`);
  const { rows: movs } = await c.query(`select producto_id, cantidad, costo_unitario from piefirme.movimientos_inventario where referencia_id = $1`, [r.documento_id]);
  ok(movs.length === f.conceptos.length && movs.every((m) => Number(m.costo_unitario) === f.conceptos[ids.indexOf(m.producto_id)].costoUnitario), "un movimiento «compra» por renglón en el kardex, con el precio de la factura como costo");
  const { rows: pp } = await c.query(`select count(*) n from piefirme.proveedor_productos where proveedor_id = $1 and producto_id = any($2) and ultimo_costo is not null and ultima_compra is not null`, [prov.id, ids]);
  ok(Number(pp[0].n) === ids.length, "la ficha del proveedor guarda el último costo y la fecha de compra de cada producto");
  const { rows: [d] } = await c.query(`select renglones, piezas, subtotal, total from piefirme.prp_compras_documentos where id = $1`, [r.documento_id]);
  ok(Number(d.piezas) === f.conceptos.reduce((a, x) => a + x.cantidad, 0) && Number(d.subtotal) === f.subtotal, `el reporte muestra ${d.renglones} renglones, ${d.piezas} piezas, subtotal ${d.subtotal}, total ${d.total}`);
  const { rows: [pc] } = await c.query(`select p.sku, p.costo_promedio from piefirme.productos p where p.id = $1`, [ids[0]]);
  console.log(`    costo promedio de ${pc.sku} tras la compra: ${pc.costo_promedio}`);
} catch (e) { console.error("ERROR:", e.message); fallas++; }
finally { await c.query("rollback").catch(() => {}); await c.end(); }
console.log(fallas ? `${fallas} prueba(s) fallaron · ROLLBACK` : "todo bien · ROLLBACK (no quedó nada en QA)");
process.exit(fallas ? 1 : 0);
