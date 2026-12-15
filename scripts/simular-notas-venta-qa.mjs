// Simulación de un mes de notas de venta del día (migración 450) en QA, SOLO organización sintética de pruebas.
//   node scripts/simular-notas-venta-qa.mjs [--desde 2026-11-15] [--hasta 2026-12-14] [--semilla 450]
// Qué hace (idempotente: un día que ya tiene notas no se vuelve a simular):
//   1. Existencia inicial (14-nov) de 80 productos con precio en las 5 sucursales «Pie Clinic …» (kardex «compra», referencia «simulacion_nv»).
//   2. Una cuenta por pagar por sucursal con 3 proveedores (folio SIM-NV-…), para abonarlas desde la caja de la sucursal.
//   3. Cada día y sucursal: 4 a 12 notas en papel (productos y servicios, forma de pago mixta, algún descuento), 0 a 2 notas de cargo
//      (gastos y abonos a proveedor), y se APLICA con la vista previa; los días viejos los revisa la supervisora (s@g.com) con el efectivo
//      entregado (a veces con faltante).
//   Casos borde: renglón escrito sin ligar que se liga buscando (nv_buscar), existencias que quedan negativas, nota anulada y vuelta a capturar,
//   folios que ya estaban cobrados en Caja (Centenario, 25-nov → se concilian, uno con total distinto), precio distinto al de lista,
//   y los dos últimos días SIN aplicar (uno con un renglón sin ligar que bloquea) para ver el flujo en pantalla.
// Actúa «como» m@g.com (administrador: captura y aplica) y s@g.com (supervisor: revisa), con SET LOCAL ROLE authenticated + claims JWT.
import { ambiente, conectar, arg } from "./lib/env.mjs";

const ORG = "00000000-0000-0000-0000-00000000c0de";
const desde = arg("--desde") || "2026-11-15";
const hasta = arg("--hasta") || "2026-12-14";
let semilla = Number(arg("--semilla") || 450);
const rnd = () => { semilla |= 0; semilla = (semilla + 0x6d2b79f5) | 0; let t = Math.imul(semilla ^ (semilla >>> 15), 1 | semilla); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const entre = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const elegir = a => a[Math.floor(rnd() * a.length)];
const r2 = v => Math.round(v * 100) / 100;

const c = await conectar(ambiente("qa"));
const org = (await c.query("select parametros->>'es_prueba' p from piefirme.organizaciones where id = $1", [ORG])).rows[0];
if (org?.p !== "true") { console.error("La organización no está marcada como de prueba: no se simula."); process.exit(3); }
const ids = Object.fromEntries((await c.query("select email, id from piefirme.perfiles where email in ('m@g.com', 's@g.com')")).rows.map(r => [r.email, r.id]));

async function como(correo) {
  await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: ids[correo], role: "authenticated", email: correo })]);
  await c.query("set local role authenticated");
}
async function rpc(correo, fn, args) {
  await como(correo);
  try { return (await c.query(`select piefirme.${fn}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as r`, args)).rows[0].r; }
  finally { try { await c.query("reset role"); } catch {} }
}

const sedes = (await c.query("select id, nombre, codigo_corto from piefirme.sedes where organizacion_id = $1 and nombre like 'Pie Clinic %' order by nombre", [ORG])).rows;
if (sedes.length !== 5) { console.error(`Se esperaban 5 sucursales «Pie Clinic …», hay ${sedes.length}`); process.exit(3); }
const productos = (await c.query(`select p.id, p.nombre, piefirme_app.producto_precio_catalogo(p.id)::float precio, coalesce(nullif(p.costo_promedio, 0), piefirme_app.producto_precio_catalogo(p.id) * 0.45)::float costo
  from piefirme.productos p where p.organizacion_id = $1 and p.estado = 'activo' and p.tipo = 'venta' and piefirme_app.producto_precio_catalogo(p.id) between 40 and 4000
  order by md5(p.id::text) limit 80`, [ORG])).rows;
const servicios = (await c.query("select s.id, s.nombre, piefirme.precio_de_lista('servicio', s.id)::float precio from piefirme.servicios s where s.organizacion_id = $1 and s.estado = 'activo' and coalesce(piefirme.precio_de_lista('servicio', s.id), 0) > 0", [ORG])).rows;
const proveedores = (await c.query("select id, nombre from piefirme.proveedores where organizacion_id = $1 order by nombre limit 3", [ORG])).rows;
console.log(`${sedes.length} sucursales · ${productos.length} productos · ${servicios.length} servicios · ${proveedores.length} proveedores`);

// 1) existencia inicial y 2) cuentas por pagar
await c.query("begin");
for (const s of sedes) {
  const ya = (await c.query("select 1 from piefirme.movimientos_inventario where sede_id = $1 and referencia_tipo = 'simulacion_nv' limit 1", [s.id])).rowCount;
  if (!ya) for (const p of productos) {
    await c.query(`insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, costo_unitario, referencia_tipo, referencia_folio, nota, fecha)
      values ($1, $2, $3, 'compra', $4, $5, 'simulacion_nv', 'SIM-NV', 'Existencia inicial de la simulación de notas de venta', $6)`, [ORG, s.id, p.id, entre(2, 14), r2(p.costo), `${desde} 09:00-06`]);
  }
  for (const [i, pv] of proveedores.entries()) {
    const folio = `SIM-NV-${s.codigo_corto}-${i + 1}`;
    await c.query(`insert into piefirme.cuentas_por_pagar (organizacion_id, sede_id, proveedor_id, folio_factura, concepto, fecha_emision, fecha_vencimiento, importe)
      select $1, $2, $3, $4, $5, $6::date - 5, $6::date + 40, $7 where not exists (select 1 from piefirme.cuentas_por_pagar where organizacion_id = $1 and proveedor_id = $3 and folio_factura = $4)`,
      [ORG, s.id, pv.id, folio, `Mercancía ${pv.nombre} (simulación)`, desde, entre(30, 80) * 100]);
  }
}
await c.query("commit");

const dias = [];
for (let d = new Date(`${desde}T12:00:00Z`); d <= new Date(`${hasta}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) dias.push(d.toISOString().slice(0, 10));
const pendientes = new Set(dias.slice(-2));
const revisables = new Set(dias.slice(0, -3));
const folio = {};   // consecutivo por sucursal; al reanudar sigue después del último folio numérico ya reportado
for (const [i, s] of sedes.entries()) folio[s.id] = Number((await c.query("select max(folio::int) m from piefirme.nv_notas where sede_id = $1 and folio ~ '^[0-9]+$'", [s.id])).rows[0].m ?? 1000 * (i + 1));
const GASTOS = [["limpieza_aseo", "Cloro, jabón y toallas", 60, 180], ["otros", "Garrafones de agua", 40, 90], ["papeleria", "Copias y hojas", 20, 120], ["servicios", "Recarga de internet móvil", 100, 200], ["ferreteria", "Foco y cinta", 50, 160]];
const cuenta = { notas: 0, aplicadas: 0, conciliadas: 0, cargos: 0, anuladas: 0, bloqueos_resueltos: 0, dias: 0, omitidos: 0 };

function renglones() {
  const out = [];
  const nr = rnd() < 0.55 ? 1 : rnd() < 0.75 ? 2 : 3;
  for (let i = 0; i < nr; i++) {
    if (servicios.length && rnd() < 0.3) { const s = elegir(servicios); out.push({ tipo: "servicio", servicio_id: s.id, texto: s.nombre.toLowerCase(), cantidad: 1, precio_unitario: s.precio }); continue; }
    const p = elegir(productos);
    const descuento = rnd() < 0.08 ? 0.9 : 1;
    out.push({ tipo: "producto", producto_id: p.id, texto: p.nombre.toLowerCase().split(" ").slice(0, 3).join(" "), cantidad: rnd() < 0.85 ? 1 : 2, precio_unitario: r2(p.precio * descuento) });
  }
  return out;
}
function pagos(total) {
  const x = rnd();
  if (x < 0.55) return { pago_efectivo: total };
  if (x < 0.85) return { pago_tarjeta: total, referencia_pago: `CLIP-${entre(100000, 999999)}` };
  if (x < 0.93) return { pago_transferencia: total, referencia_pago: `SPEI-${entre(1000, 9999)}` };
  const ef = r2(Math.round(total * 0.4)); return { pago_efectivo: ef, pago_tarjeta: r2(total - ef), referencia_pago: `CLIP-${entre(100000, 999999)}` };
}

for (const dia of dias) {
  for (const s of sedes) {
    await c.query("begin");
    try {
      await c.query("select set_config('app.ignorar_cierre', 'on', true)");
      const rep = await rpc("m@g.com", "nv_reporte_abrir", [s.id, dia]);
      if ((await c.query("select 1 from piefirme.nv_notas where reporte_id = $1 limit 1", [rep])).rowCount) { await c.query("rollback"); cuenta.omitidos++; continue; }
      const finde = [0, 6].includes(new Date(`${dia}T12:00:00Z`).getUTCDay());
      const nNotas = entre(finde ? 6 : 4, finde ? 12 : 9);
      for (let i = 0; i < nNotas; i++) {
        const rs = renglones();
        const total = r2(rs.reduce((a, g) => a + g.cantidad * g.precio_unitario, 0));
        await rpc("m@g.com", "nv_nota_guardar", [rep, { folio: String(++folio[s.id]).padStart(6, "0"), cliente: rnd() < 0.4 ? elegir(["Sra. López", "Juan Pérez", "Marta R.", "Don Chema", "Lucía H."]) : null, ...pagos(total), renglones: rs }]);
        cuenta.notas++;
      }
      // renglón escrito sin ligar → se busca y se liga (en el último día de una sucursal se deja sin ligar: bloquea en pantalla)
      if (rnd() < 0.25 || (dia === dias.at(-1) && s === sedes[0])) {
        const p = elegir(productos);
        const texto = p.nombre.toLowerCase().split(" ").filter(w => w.length > 2).slice(0, 2).join(" ");
        const fol = String(++folio[s.id]).padStart(6, "0");
        const nid = await rpc("m@g.com", "nv_nota_guardar", [rep, { folio: fol, renglones: [{ tipo: "producto", texto, cantidad: 1, precio_unitario: p.precio }] }]);
        cuenta.notas++;
        if (!(dia === dias.at(-1) && s === sedes[0])) {
          const res = await rpc("m@g.com", "nv_buscar", [texto, s.id, 5]);
          const hit = res.find(x => x.id === p.id) ?? res.find(x => x.tipo === "producto");
          if (hit) { await rpc("m@g.com", "nv_nota_guardar", [rep, { id: nid, folio: fol, pago_efectivo: hit.precio ?? p.precio, renglones: [{ tipo: "producto", producto_id: hit.id, texto, cantidad: 1, precio_unitario: hit.precio ?? p.precio }] }]); cuenta.bloqueos_resueltos++; }
          else await rpc("m@g.com", "nv_nota_guardar", [rep, { id: nid, folio: fol, renglones: [{ tipo: "otro", texto, cantidad: 1, precio_unitario: p.precio }] }]);
        }
      }
      // folios que ya estaban cobrados en Caja: Centenario el 25-nov
      if (s.nombre === "Pie Clinic Centenario" && dia === "2026-11-25") {
        const vs = (await c.query("select v.id, v.folio, v.total::float total from piefirme.ventas v where v.sede_id = $1 and v.estado in ('cobrada', 'por_facturar') order by v.folio limit 3", [s.id])).rows;
        for (const [k, v] of vs.entries()) {
          const total = k === 2 ? v.total + 50 : v.total;   // el tercero, con total distinto
          await rpc("m@g.com", "nv_nota_guardar", [rep, { folio: v.folio, pago_efectivo: total, renglones: [{ tipo: "otro", texto: `Ticket de Caja ${v.folio}`, cantidad: 1, precio_unitario: total }] }]);
          cuenta.notas++;
        }
      }
      // notas de cargo
      if (rnd() < 0.6) { const [cl, txt, a, b] = elegir(GASTOS); await rpc("m@g.com", "nv_cargo_guardar", [rep, { tipo: "gasto", grupo_clave: cl, concepto: txt, monto: entre(a, b), folio_comprobante: `T-${entre(100, 999)}` }]); cuenta.cargos++; }
      if (rnd() < 0.15) {
        const cx = (await c.query("select id, proveedor_id, saldo::float saldo from piefirme.cuentas_por_pagar where sede_id = $1 and folio_factura like 'SIM-NV-%' and saldo > 0 order by random() limit 1", [s.id])).rows[0];
        if (cx) { await rpc("m@g.com", "nv_cargo_guardar", [rep, { tipo: "pago_proveedor", proveedor_id: cx.proveedor_id, cuenta_pagar_id: cx.id, concepto: "Abono a la cuenta del proveedor desde la caja", monto: Math.min(cx.saldo, entre(5, 15) * 100) }]); cuenta.cargos++; }
      }
      if (!pendientes.has(dia)) {
        const pv = (await rpc("m@g.com", "nv_reporte_detalle", [rep])).previa;
        await rpc("m@g.com", "nv_reporte_actualizar", [rep, Math.max(0, r2(Number(pv.totales.efectivo_a_entregar) - (rnd() < 0.1 ? entre(1, 4) * 50 : 0))), null]);
        const r = await rpc("m@g.com", "nv_aplicar", [rep]);
        cuenta.aplicadas += r.notas_aplicadas; cuenta.conciliadas += r.notas_conciliadas;
        if (rnd() < 0.12) {   // nota duplicada: se anula y se vuelve a capturar bien
          const n = (await c.query("select id, folio from piefirme.nv_notas where reporte_id = $1 and estado = 'aplicada' order by random() limit 1", [rep])).rows[0];
          await rpc("m@g.com", "nv_nota_anular", [n.id, "Se capturó con la cantidad equivocada"]);
          const p = elegir(productos);
          await rpc("m@g.com", "nv_nota_guardar", [rep, { folio: n.folio, renglones: [{ tipo: "producto", producto_id: p.id, texto: p.nombre.toLowerCase(), cantidad: 1, precio_unitario: p.precio }] }]);
          await rpc("m@g.com", "nv_aplicar", [rep]);
          cuenta.anuladas++;
        }
        if (revisables.has(dia)) await rpc("s@g.com", "nv_revisar", [rep, "Revisado contra el efectivo entregado", false]);
      }
      await c.query("commit");
      cuenta.dias++;
    } catch (e) {
      await c.query("rollback");
      console.error(`${dia} ${s.nombre}: ${e.message}`);
      throw e;
    }
  }
  process.stdout.write(`${dia} `);
}
console.log("\n", cuenta);
await c.end();
