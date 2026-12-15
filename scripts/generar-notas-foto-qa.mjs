// Notas de venta «hechas a mano» de diciembre para probar la importación en paquete de fotos (VENTAS › Importar fotos de notas).
//   node scripts/generar-notas-foto-qa.mjs <carpeta de salida> [--desde 2026-12-01] [--hasta 2026-12-14] [--semilla 1201]
//   python scripts/dibujar-notas-foto.py <carpeta de salida>        → dibuja un PNG por nota (parece foto de celular)
// SOLO QA y SOLO la organización sintética de pruebas. Qué hace:
//   1. Asegura las sucursales «Centenario» y «Pie Clinic Pabellón del Valle» (misma id que en desarrollo) y les da existencia inicial
//      (30-nov, kardex «compra», referencia «notas_foto_dic») de los productos que aparecen en las notas.
//   2. Elige productos y servicios del catálogo cuyo texto escrito a mano «se encuentra» en el catálogo (lo verifica con nv_buscar) y arma
//      5 a 11 notas por día y sucursal: folio impreso consecutivo, cliente a veces, 1 a 3 renglones, forma de pago (a veces mixta).
//   3. Casos para la revisión: una foto repetida de la misma nota, un total escrito que no cuadra, un renglón ambiguo («faja»), un concepto
//      fuera de catálogo y un renglón que no se alcanza a leer.
//   Escribe <carpeta>/notas.json (lo que dice cada nota). NO captura nada en notas de venta: eso lo hace la pantalla al importar.
import fs from "fs";
import path from "path";
import { ambiente, conectar, arg } from "./lib/env.mjs";

const ORG = "00000000-0000-0000-0000-00000000c0de";
const SUCURSALES = [
  { id: "5e000000-0000-0000-0000-000000000002", nombre: "Centenario", rotulo: "Centenario", folio0: 8101, codigo: "07" },
  { id: "7a029401-73bf-492b-8d76-9bde6723f9bb", nombre: "Pie Clinic Pabellón del Valle", rotulo: "Pabellón del Valle", folio0: 12401, codigo: "23" },
];
const salida = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : null;
if (!salida) { console.error("Uso: node scripts/generar-notas-foto-qa.mjs <carpeta de salida>"); process.exit(2); }
const desde = arg("--desde") || "2026-12-01";
const hasta = arg("--hasta") || "2026-12-14";
let semilla = Number(arg("--semilla") || 1201);
const rnd = () => { semilla |= 0; semilla = (semilla + 0x6d2b79f5) | 0; let t = Math.imul(semilla ^ (semilla >>> 15), 1 | semilla); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const entre = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const elegir = a => a[Math.floor(rnd() * a.length)];
const r2 = v => Math.round(v * 100) / 100;

const c = await conectar(ambiente("qa"));
const org = (await c.query("select parametros->>'es_prueba' p from piefirme.organizaciones where id = $1", [ORG])).rows[0];
if (org?.p !== "true") { console.error("La organización no está marcada como de prueba: no se genera nada."); process.exit(3); }
const admin = (await c.query("select id from piefirme.perfiles where email = 'm@g.com'")).rows[0].id;
async function rpc(fn, args) {
  await c.query("begin");
  await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: admin, role: "authenticated", email: "m@g.com" })]);
  await c.query("set local role authenticated");
  try { return (await c.query(`select piefirme.${fn}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as r`, args)).rows[0].r; }
  finally { await c.query("commit"); }
}

// 1) sucursales
for (const s of SUCURSALES) {
  await c.query(`insert into piefirme.sedes (id, organizacion_id, clave, nombre, codigo_corto) values ($1, $2, $3, $4, $5) on conflict (id) do nothing`,
    [s.id, ORG, "S" + s.codigo, s.nombre, s.codigo]);
}

// 2) catálogo: lo que se escribe a mano y que el buscador encuentra solo
const titulo = t => t.toLowerCase().replace(/(^|\s)(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
const corto = p => {
  const pal = p.nombre.replace(/[«»"“”]/g, "").split(/\s+/).filter(w => !/^(de|para|con|la|el|y|en)$/i.test(w));
  return titulo([...pal.slice(0, 4), p.talla && !pal.includes(p.talla) ? p.talla : null].filter(Boolean).join(" "));
};
const prods = (await c.query(`select p.id, p.nombre, p.talla, piefirme_app.producto_precio_catalogo(p.id) precio, p.costo_promedio costo
  from piefirme.productos p where p.organizacion_id = $1 and p.estado = 'activo' and p.tipo = 'venta' and piefirme_app.producto_precio_catalogo(p.id) between 90 and 2500
  order by md5(p.id::text) limit 140`, [ORG])).rows;
const sede0 = SUCURSALES[0].id;
const productos = [];
for (const p of prods) {
  const texto = corto(p);
  const res = await rpc("nv_buscar", [texto, sede0, 10]);
  const iguales = (res ?? []).filter(x => x.coincide_todo && Number(x.precio) === Number(p.precio));
  if (iguales.length === 1 && iguales[0].id === p.id) productos.push({ ...p, precio: Number(p.precio), texto });
  if (productos.length >= 45) break;
}
const servicios = (await c.query(`select s.id, s.nombre, piefirme.precio_de_lista('servicio', s.id) precio from piefirme.servicios s
  where s.organizacion_id = $1 and s.estado = 'activo' and s.concepto_abierto is null and s.codigo in ('SV-001','SV-002','SV-003','SV-005','SV-006','SV-007','SV-011','SV-012')`, [ORG])).rows
  .map(s => ({ ...s, precio: Number(s.precio), texto: s.nombre }));
console.log(`Productos que se encuentran escritos a mano: ${productos.length} · servicios: ${servicios.length}`);
if (productos.length < 20) { console.error("Muy pocos productos encontrables: revisa el catálogo de QA."); process.exit(3); }

// existencia inicial de esos productos en las dos sucursales (una sola vez)
for (const s of SUCURSALES) {
  const ya = (await c.query("select 1 from piefirme.movimientos_inventario where sede_id = $1 and referencia_tipo = 'notas_foto_dic' limit 1", [s.id])).rowCount;
  if (ya) continue;
  for (const p of productos) {
    await c.query(`insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, costo_unitario, referencia_tipo, referencia_folio, nota, fecha)
      values ($1, $2, $3, 'compra', $4, $5, 'notas_foto_dic', 'FOTO-DIC', 'Existencia inicial para las notas de diciembre en foto', '2026-11-30 09:00-06')`,
      [ORG, s.id, p.id, entre(6, 18), r2(Number(p.costo ?? p.precio * 0.45))]);
  }
}

// 3) notas
const CLIENTES = ["Sra. López", "Juan Pérez", "Don Chema", "Martha R.", "Lupita", "Sr. Hernández", "Rosa Ma.", "Paty G.", "Ing. Torres", "Carmen", "Alberto", "Sra. Ruiz"];
const VENDEDORAS = ["Ana", "Bety", "Caro", "Dulce", "Fer"];
const OTROS = [["Plantilla especial bordada", 1160], ["Arreglo de plantilla", 250], ["Ajuste de calzado", 180], ["Taloneras gel par (encargo)", 320]];
const dias = [];
for (let d = new Date(desde + "T12:00:00"); d <= new Date(hasta + "T12:00:00"); d.setDate(d.getDate() + 1)) dias.push(d.toISOString().slice(0, 10));

const notas = [];
for (const s of SUCURSALES) {
  let folio = s.folio0;
  for (const f of dias) {
    const dom = new Date(f + "T12:00:00").getDay() === 0;
    const k = dom ? entre(3, 6) : entre(5, 11);
    for (let i = 0; i < k; i++) {
      const renglones = [];
      const nr = rnd() < 0.55 ? 1 : rnd() < 0.75 ? 2 : 3;
      for (let j = 0; j < nr; j++) {
        const u = rnd();
        if (u < 0.3) { const sv = elegir(servicios); renglones.push({ cantidad: 1, descripcion: sv.texto, precio: sv.precio }); }
        else { const p = elegir(productos); const cant = rnd() < 0.85 ? 1 : 2; const precio = rnd() < 0.07 ? r2(Math.round(p.precio * 0.9 / 5) * 5) : p.precio; renglones.push({ cantidad: cant, descripcion: p.texto, precio }); }
      }
      const total = r2(renglones.reduce((a, g) => a + g.cantidad * g.precio, 0));
      const u = rnd();
      const pagos = u < 0.55 ? { efectivo: total } : u < 0.82 ? { tarjeta: total } : u < 0.92 ? { transferencia: total }
        : (() => { const ef = Math.min(total, Math.round(total * (0.3 + rnd() * 0.4) / 50) * 50); return { efectivo: ef, tarjeta: r2(total - ef) }; })();
      notas.push({ sucursal: s.rotulo, sede_id: s.id, fecha: f, folio: String(folio++).padStart(6, "0"), cliente: rnd() < 0.45 ? elegir(CLIENTES) : null,
        vendedora: elegir(VENDEDORAS), renglones, total_escrito: total, pagos, caso: "normal" });
    }
  }
}
// casos para revisar
const de = (suc, f) => notas.filter(x => x.sucursal === suc && x.fecha === f);
const ult = dias[dias.length - 1], penult = dias[dias.length - 2] ?? ult;
{ const x = de("Centenario", penult)[1]; if (x) { x.total_escrito = r2(x.total_escrito + 100); x.caso = "total_no_cuadra"; } }
{ const x = de("Pabellón del Valle", penult)[2]; if (x) { x.renglones[0] = { cantidad: 1, descripcion: "Faja", precio: x.renglones[0].precio }; x.total_escrito = r2(x.renglones.reduce((a, g) => a + g.cantidad * g.precio, 0)); x.pagos = { efectivo: x.total_escrito }; x.caso = "ambiguo"; } }
{ const x = de("Centenario", ult)[0]; if (x) { const [d, p] = OTROS[0]; x.renglones = [{ cantidad: 1, descripcion: d, precio: p }]; x.total_escrito = p; x.pagos = { efectivo: p }; x.caso = "otro_concepto"; } }
{ const x = de("Pabellón del Valle", ult)[1]; if (x) { x.renglones[0] = { ...x.renglones[0], descripcion: x.renglones[0].descripcion, ilegible: true }; x.caso = "ilegible"; } }
{ const x = de("Pabellón del Valle", ult)[3]; if (x) notas.push({ ...x, caso: "foto_repetida", foto_de: x.folio }); }

fs.mkdirSync(salida, { recursive: true });
fs.writeFileSync(path.join(salida, "notas.json"), JSON.stringify(notas, null, 1));
const tot = s => r2(notas.filter(x => x.sucursal === s && x.caso !== "foto_repetida").reduce((a, x) => a + x.renglones.reduce((b, g) => b + g.cantidad * g.precio, 0), 0));
console.log(`${notas.length} fotos de notas (${dias.length} días). Centenario ${tot("Centenario")} · Pabellón del Valle ${tot("Pabellón del Valle")}`);
await c.end();
