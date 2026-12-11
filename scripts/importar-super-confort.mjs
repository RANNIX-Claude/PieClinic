// Carga «CODIGOS DE BARRA SC.xlsx» (modelo, descripción, código de barras) al catálogo de DESARROLLO (API de administración).
//   node scripts/importar-super-confort.mjs "<archivo.xlsx>" [--aplicar]     (sin --aplicar: solo muestra el plan, no escribe)
// ID del producto = código de barras. Existe por código (o SKU = código) → se actualizan modelo, talla y color; no existe → se da de alta.
// Un producto con SKU = modelo y sin código de barras adopta el código. Idempotente. Escribe observaciones en datos/super_confort_observaciones.csv.
import fs from "fs"; import XLSX from "xlsx";
import { conectarApi } from "./lib/api-pg.mjs";
import { arg } from "./lib/env.mjs";
import { convertirListaSuperConfort } from "../src/lib/plataforma/listaSuperConfort.js";
const archivo = process.argv[2]; if (!archivo) { console.error('uso: node scripts/importar-super-confort.mjs "<archivo.xlsx>" [--aplicar]'); process.exit(2); }
const wb = XLSX.read(fs.readFileSync(archivo), { type: "buffer" });
const m = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "", raw: false });
const filas = m.map((r, i) => ({ n: i + 1, modelo: r[0], desc: r[1], cb: r[2] })).filter((f, i) => i >= 4 && String(f.modelo).trim() && String(f.desc).trim());
const { variantes, observaciones } = convertirListaSuperConfort(filas);
fs.writeFileSync("datos/super_confort_observaciones.csv", "\uFEFFfila,modelo,motivo\n" + observaciones.map(o => `${o.fila},"${o.modelo}","${o.motivo}"`).join("\n"));
const c = await conectarApi(); const q = async (s, p) => (await c.query(s, p)).rows;
const [{ id: org }] = await q("select id from piefirme.organizaciones limit 1");
const prods = await q("select id, sku, codigo_barras, modelo, color, talla, nombre, origen, estado from piefirme.productos");
const porCb = new Map(prods.filter(p => p.codigo_barras).map(p => [p.codigo_barras.trim(), p])), porSku = new Map(prods.map(p => [p.sku.trim().toLowerCase(), p]));
const porGen = new Map(prods.filter(p => p.origen === 'lista_super_confort' && p.codigo_barras?.startsWith('2')).map(p => [`${p.modelo}|${p.nombre}`, p]));
const tomados = new Set(), upd = [], ins = []; let adopta = 0;
for (const v of variantes) {
  let p = porCb.get(v.id) ?? porSku.get(v.id.toLowerCase()) ?? null, adopt = false
  if (!p && v.modelo) { const cand = porSku.get(v.modelo.toLowerCase()); if (cand && !cand.codigo_barras && !tomados.has(cand.id)) { p = cand; adopt = true; adopta++ } }
  if (!p && v.generado) { const g = porGen.get(`${v.modelo}|${v.nombre}`); if (g && !tomados.has(g.id)) p = g }   // corrida anterior: ya tiene su código interno
  if (p) { tomados.add(p.id); upd.push({ id: p.id, modelo: v.modelo, talla: v.talla, color: v.color, cb: adopt ? v.codigo_barras : null }) }
  else ins.push({ sku: v.id, nombre: v.nombre, cb: v.codigo_barras, modelo: v.modelo, talla: v.talla, color: v.color })
}
// La base no admite dos productos activos con el mismo modelo+color+talla: un alta que choque con uno ajeno al archivo se distingue con los últimos 4 dígitos de su código.
const k = (m, c, t) => [m, (c || '').toLowerCase(), (t || '').toLowerCase()].join('|');
const ocupadas = new Set(prods.filter(p => p.modelo && p.estado !== 'pausado' && !tomados.has(p.id)).map(p => k(p.modelo, p.color, p.talla)));
for (const u of upd) { const p = prods.find(x => x.id === u.id); ocupadas.add(k(u.modelo ?? p.modelo, u.color ?? p.color, u.talla ?? p.talla)); }
let desambig = 0;
for (const v of ins) { if (v.modelo && ocupadas.has(k(v.modelo, v.color, v.talla))) { v.talla = `${v.talla ? v.talla + ' · ' : ''}${v.sku.slice(-4)}`; desambig++ } ocupadas.add(k(v.modelo, v.color, v.talla)); }
if (desambig) console.log(`altas que chocaban con un producto existente y se distinguieron con el final del código: ${desambig}`);
console.log(`archivo: ${filas.length} renglones → ${variantes.length} variantes · existentes a actualizar: ${upd.length} (adoptan código: ${adopta}) · altas: ${ins.length} · con código generado: ${variantes.filter(v => v.generado).length} · observaciones: ${observaciones.length}`);
console.log(`con talla: ${variantes.filter(v => v.talla).length} · con color: ${variantes.filter(v => v.color).length}`);
if (!arg("--aplicar")) { console.log("PLAN (no se escribió nada). Use --aplicar."); process.exit(0); }
const lote = 100; let hechos = 0;
for (let i = 0; i < upd.length; i += lote) {
  const js = JSON.stringify(upd.slice(i, i + lote));
  await q(`update piefirme.productos p set modelo = coalesce(v.modelo, p.modelo), talla = coalesce(v.talla, p.talla), color = coalesce(v.color, p.color), codigo_barras = coalesce(v.cb, p.codigo_barras), marca = coalesce(p.marca, 'Super Confort'), updated_at = now()
           from jsonb_to_recordset($1::jsonb) as v(id uuid, modelo text, talla text, color text, cb text) where p.id = v.id`, [js]); hechos += Math.min(lote, upd.length - i);
}
let nuevos = 0;
for (let i = 0; i < ins.length; i += lote) {
  const js = JSON.stringify(ins.slice(i, i + lote));
  const r = await q(`insert into piefirme.productos (organizacion_id, sku, nombre, categoria, marca, tipo, iva_tipo, estado, origen, codigo_barras, modelo, color, talla)
           select $2::uuid, v.sku, v.nombre, 'General', 'Super Confort', 'venta', '16', 'activo', 'lista_super_confort', v.cb, v.modelo, v.color, v.talla
             from jsonb_to_recordset($1::jsonb) as v(sku text, nombre text, cb text, modelo text, talla text, color text) on conflict do nothing returning id`, [js, org]); nuevos += r.length;
}
console.log(`APLICADO: actualizados ${hechos} · altas ${nuevos}`);
const [t] = await q("select count(*) total, count(*) filter (where origen='lista_super_confort') nuevos_sc, count(*) filter (where marca='Super Confort') sc, count(*) filter (where modelo is not null and marca='Super Confort') sc_modelo from piefirme.productos");
console.log("catálogo después:", JSON.stringify(t));
