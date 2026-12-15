// Pruebas de la migración 450 (nota de venta del día) contra la base QA.   node --test scripts/test-notas-venta-qa.mjs
// UNA transacción que SIEMPRE se deshace: aplica la 450 dentro de ella (es idempotente), siembra sucursales, productos, existencias,
// un proveedor con cuenta por pagar y un ticket de Caja, y actúa «como» cada cuenta (SET LOCAL ROLE authenticated + claims JWT). No deja nada en QA.
// Cuentas: m@g.com administrador · e@g.com encargado · r@g.com operario · s@g.com supervisor · p@g.com podólogo.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
import { ambiente, conectar } from "./lib/env.mjs";

const ORG = "00000000-0000-0000-0000-00000000c0de";
const CORREOS = ["m@g.com", "e@g.com", "r@g.com", "s@g.com", "p@g.com"];
const c = await conectar(ambiente("qa"));
const ids = {}, S = {}, P = {}, R = {};
let n = 0, HOY;

const owner = async () => { await c.query("reset role"); await c.query("select set_config('request.jwt.claims', '', true)"); };
async function como(correo) {
  await owner();
  await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: ids[correo], role: "authenticated", email: correo })]);
  await c.query("set local role authenticated");
}
async function intentar(sql, params = []) {
  const sp = `sp_${++n}`;
  await c.query(`savepoint ${sp}`);
  try { const r = await c.query(sql, params); await c.query(`release savepoint ${sp}`); return { ok: true, rows: r.rows }; }
  catch (e) { await c.query(`rollback to savepoint ${sp}`); return { ok: false, code: e.code, message: e.message }; }
}
const rpc = async (correo, fn, args = []) => { await como(correo); const x = await intentar(`select piefirme.${fn}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as r`, args); await owner(); return x.ok ? { ...x, res: x.rows[0].r } : x; };
const uno = async (sql, p) => { await owner(); return (await c.query(sql, p)).rows[0]; };
const filas = async (sql, p) => { await owner(); return (await c.query(sql, p)).rows; };
const ok = (r, m) => { assert.equal(r.ok, true, `${m ?? "debió funcionar"}: ${r.message}`); return r.res; };
const falla = (r, patron) => { assert.equal(r.ok, false, "debió rechazarse"); if (patron) assert.match(r.message, patron); };

const nuevaSede = async (clave) => (await uno("insert into piefirme.sedes (organizacion_id, clave, nombre) values ($1, $2, $3) returning id", [ORG, clave, `Sucursal ${clave}`])).id;
async function nuevoProducto(nombre, precio, { barras, iva = "exento", tipo = "venta" } = {}) {
  const p = await uno("insert into piefirme.productos (organizacion_id, sku, nombre, tipo, codigo_barras, iva_tipo) values ($1, $2, $3, $4, $5, $6) returning id",
    [ORG, "T450-" + crypto.randomUUID().slice(0, 8), nombre, tipo, barras ?? null, iva]);
  await c.query("insert into piefirme.precios (organizacion_id, item_tipo, producto_id, vigente_desde, precio) values ($1, 'producto', $2, current_date - 30, $3)", [ORG, p.id, precio]);
  return p.id;
}
const existencia = async (sede, prod) => Number((await uno("select coalesce((select existencia from piefirme.inventario_sede where sede_id = $1 and producto_id = $2), 0) e", [sede, prod])).e);
const entrada = (sede, prod, cant) => c.query("insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, costo_unitario, referencia_tipo, nota) values ($1, $2, $3, 'compra', $4, 50, 'prueba', 'prueba 450')", [ORG, sede, prod, cant]);
const renglon = (producto_id, cantidad, precio_unitario, texto) => ({ tipo: "producto", producto_id, cantidad, precio_unitario, texto });

before(async () => {
  await c.query("begin");
  await c.query("set local statement_timeout = '10min'");
  await c.query(fs.readFileSync(new URL("../migraciones/450_notas_venta_dia.sql", import.meta.url), "utf8"));
  for (const r of (await c.query("select email, id from piefirme.perfiles where email = any($1)", [CORREOS])).rows) ids[r.email] = r.id;
  for (const e of CORREOS) assert.ok(ids[e], `falta la cuenta de prueba ${e}`);
  HOY = (await uno("select piefirme_app.hoy_org($1)::text as d", [ORG])).d;
  for (const k of ["A", "B", "C"]) S[k] = await nuevaSede("NV" + k);
  await c.query("update piefirme.perfiles set sedes = '{}' where id = any($1)", [[ids["m@g.com"], ids["r@g.com"], ids["s@g.com"]]]);
  await c.query("update piefirme.perfiles set sedes = $2 where id = $1", [ids["e@g.com"], [S.A, S.B]]);
  P.funda = await nuevoProducto("Funda de gel talón zx450", 350, { barras: "7501031311309" });
  P.plantilla = await nuevoProducto("Plantilla ortopédica deportiva zx450", 890, { iva: "16" });
  P.encargo = await nuevoProducto("Zapato a la medida zx450", 2500, { tipo: "por_encargo" });
  await entrada(S.A, P.funda, 5); await entrada(S.A, P.plantilla, 1); await entrada(S.B, P.funda, 2);
  const pv = await uno("insert into piefirme.proveedores (organizacion_id, clave, nombre, categoria) values ($1, 'ZX450PROV', 'Laboratorio ZX450', 'insumos') returning id", [ORG]);
  P.prov = pv.id;
  P.cxp = (await uno("insert into piefirme.cuentas_por_pagar (organizacion_id, sede_id, proveedor_id, folio_factura, concepto, fecha_emision, fecha_vencimiento, importe) values ($1, $2, $3, 'F-ZX450', 'Plantillas noviembre', current_date - 10, current_date + 20, 1000) returning id", [ORG, S.A, P.prov])).id;
});
after(async () => { try { await c.query("rollback"); } finally { await c.end(); } });

test("abrir el reporte del día: personal de la sucursal y Administración sí; podólogo y otra sucursal no; día futuro no", async () => {
  R.A = ok(await rpc("e@g.com", "nv_reporte_abrir", [S.A, HOY]), "encargado en su sucursal");
  assert.equal(ok(await rpc("r@g.com", "nv_reporte_abrir", [S.A, HOY])), R.A, "mismo reporte: uno por sucursal y día");
  falla(await rpc("p@g.com", "nv_reporte_abrir", [S.A, HOY]), /captura/);
  falla(await rpc("e@g.com", "nv_reporte_abrir", [S.C, HOY]), /captura/);
  falla(await rpc("m@g.com", "nv_reporte_abrir", [S.A, "2099-01-01"]), /no se reporta/);
});

test("búsqueda de lo escrito en la nota: por palabras sin acentos y por código de barras, con precio y existencia", async () => {
  const r = ok(await rpc("r@g.com", "nv_buscar", ["funda gel zx450", S.A]));
  assert.equal(r[0].id, P.funda); assert.equal(Number(r[0].precio), 350); assert.equal(Number(r[0].existencia), 5); assert.equal(r[0].coincide_todo, true);
  const o = ok(await rpc("r@g.com", "nv_buscar", ["ORTOPEDICA zx450", S.A]));
  assert.equal(o[0].id, P.plantilla, "sin acento y en mayúsculas");
  const b = ok(await rpc("r@g.com", "nv_buscar", ["7501031311309", S.A]));
  assert.equal(b[0].id, P.funda, "código de barras exacto");
  falla(await rpc("p@g.com", "nv_buscar", ["funda", S.A]), /acceso/);
});

test("captura: folio obligatorio y único, renglón sin ligar y pagos que no cuadran BLOQUEAN; precio distinto y sin foto son aviso", async () => {
  falla(await rpc("r@g.com", "nv_nota_guardar", [R.A, { folio: " ", renglones: [renglon(P.funda, 1, 350)] }]), /folio/);
  falla(await rpc("r@g.com", "nv_nota_guardar", [R.A, { folio: "A-100", renglones: [] }]), /renglón/);
  const n1 = ok(await rpc("r@g.com", "nv_nota_guardar", [R.A, { folio: "A-100", cliente: "Juana", renglones: [renglon(P.funda, 2, 350, "funda gel")] }]));
  falla(await rpc("r@g.com", "nv_nota_guardar", [R.A, { folio: "a 100", renglones: [renglon(P.funda, 1, 350)] }]), /ya se reportó/);
  const nota = await uno("select total, pago_efectivo from piefirme.nv_notas where id = $1", [n1]);
  assert.deepEqual([Number(nota.total), Number(nota.pago_efectivo)], [700, 700], "sin forma de pago = todo en efectivo");
  R.n2 = ok(await rpc("r@g.com", "nv_nota_guardar", [R.A, { folio: "A-101", pago_efectivo: 500, pago_tarjeta: 300,
    renglones: [{ tipo: "producto", texto: "funda de silicón rara", cantidad: 1, precio_unitario: 800 }] }]));
  const d = ok(await rpc("r@g.com", "nv_reporte_detalle", [R.A]));
  const a101 = d.previa.notas.find(x => x.folio === "A-101");
  assert.ok(a101.alertas.some(a => a.nivel === "bloquea" && /no está ligado/.test(a.texto)));
  assert.equal(d.previa.bloqueados, 1);
  falla(await rpc("e@g.com", "nv_aplicar", [R.A]), /no se pueden aplicar.*A-101/);
  // se liga el renglón con precio distinto de lista y los pagos no cuadran
  ok(await rpc("r@g.com", "nv_nota_guardar", [R.A, { id: R.n2, folio: "A-101", pago_efectivo: 500, pago_tarjeta: 200, renglones: [renglon(P.plantilla, 1, 800, "plantilla dep")] }]));
  const d2 = ok(await rpc("r@g.com", "nv_reporte_detalle", [R.A]));
  const b = d2.previa.notas.find(x => x.folio === "A-101");
  assert.ok(b.alertas.some(a => a.nivel === "bloquea" && /formas de pago suman/.test(a.texto)), "pagos 700 vs nota 800");
  assert.ok(b.alertas.some(a => a.nivel === "aviso" && /precio de lista \$890/.test(a.texto)), "precio distinto = aviso");
  assert.ok(b.alertas.some(a => /Sin foto/.test(a.texto)));
  ok(await rpc("r@g.com", "nv_nota_guardar", [R.A, { id: R.n2, folio: "A-101", pago_efectivo: 500, pago_tarjeta: 300, referencia_pago: "CLIP-1", renglones: [renglon(P.plantilla, 1, 800, "plantilla dep")] }]));
});

test("vista previa: movimientos con existencia antes/después proyectada nota por nota; negativo = aviso; encargo no mueve", async () => {
  ok(await rpc("r@g.com", "nv_nota_guardar", [R.A, { folio: "A-102", renglones: [renglon(P.funda, 4, 350), renglon(P.encargo, 1, 2500, "zapato medida")] }]));
  const d = ok(await rpc("e@g.com", "nv_reporte_detalle", [R.A]));
  const m100 = d.previa.notas.find(x => x.folio === "A-100").movimientos[0];
  assert.deepEqual([Number(m100.existencia_antes), Number(m100.existencia_despues)], [5, 3]);
  const a102 = d.previa.notas.find(x => x.folio === "A-102");
  assert.equal(a102.movimientos.length, 1, "el producto por encargo no mueve inventario");
  assert.deepEqual([Number(a102.movimientos[0].existencia_antes), Number(a102.movimientos[0].existencia_despues)], [3, -1], "proyecta sobre la nota anterior");
  assert.ok(a102.alertas.some(a => a.nivel === "aviso" && /quedaría en -1/.test(a.texto)));
  assert.equal(d.previa.bloqueados, 0);
  assert.equal(Number(d.previa.totales.ventas), 700 + 800 + 3900);
  assert.equal(d.puede.aplicar, true);
});

test("cargos: pago a proveedor con cuenta por pagar (no excede saldo) y gasto en efectivo de la sucursal", async () => {
  const cx = ok(await rpc("r@g.com", "nv_cuentas_proveedor", [P.prov]));
  assert.equal(cx[0].id, P.cxp); assert.equal(Number(cx[0].saldo), 1000);
  R.k1 = ok(await rpc("r@g.com", "nv_cargo_guardar", [R.A, { tipo: "pago_proveedor", proveedor_id: P.prov, cuenta_pagar_id: P.cxp, concepto: "Abono plantillas", monto: 1200 }]));
  let d = ok(await rpc("r@g.com", "nv_reporte_detalle", [R.A]));
  assert.ok(d.previa.cargos[0].alertas.some(a => a.nivel === "bloquea" && /excede el saldo/.test(a.texto)));
  ok(await rpc("r@g.com", "nv_cargo_guardar", [R.A, { id: R.k1, tipo: "pago_proveedor", proveedor_id: P.prov, cuenta_pagar_id: P.cxp, concepto: "Abono plantillas", monto: 400 }]));
  R.k2 = ok(await rpc("r@g.com", "nv_cargo_guardar", [R.A, { tipo: "gasto", grupo_clave: "limpieza_aseo", concepto: "Jabón y cloro", monto: 85.5, folio_comprobante: "T-9" }]));
  falla(await rpc("r@g.com", "nv_cargo_guardar", [R.A, { tipo: "pago_proveedor", concepto: "x", monto: 10 }]), /proveedor/);
  d = ok(await rpc("r@g.com", "nv_reporte_detalle", [R.A]));
  assert.equal(d.previa.cargos[0].efecto.efecto, "abono"); assert.equal(Number(d.previa.cargos[0].efecto.saldo_despues), 600);
  assert.equal(Number(d.previa.totales.efectivo_a_entregar), (700 + 500 + 3900) - 485.5);
});

test("aplicar: operario y podólogo no; encargado sí, una sola vez; kardex, ingresos por forma de pago, pago a proveedor y gasto", async () => {
  falla(await rpc("r@g.com", "nv_aplicar", [R.A]), /aplican/);
  falla(await rpc("p@g.com", "nv_aplicar", [R.A]), /aplican|acceso/);
  const r = ok(await rpc("e@g.com", "nv_aplicar", [R.A]));
  assert.deepEqual(r, { notas_aplicadas: 3, notas_conciliadas: 0, movimientos: 3, cargos_aplicados: 2 });
  assert.equal(await existencia(S.A, P.funda), -1); assert.equal(await existencia(S.A, P.plantilla), 0);
  const mov = await filas("select tipo, cantidad::int c from piefirme.movimientos_inventario where referencia_tipo = 'nota_venta' and sede_id = $1 order by cantidad", [S.A]);
  assert.deepEqual(mov.map(m => m.c), [-4, -2, -1]);
  const ing = await filas("select n.folio, i.forma_pago, i.importe::float imp, i.iva::float iva, i.fecha_pago::text f from piefirme.ingresos i join piefirme.nv_notas n on i.id = any(n.ingreso_ids) where n.reporte_id = $1 order by n.folio, i.forma_pago", [R.A]);
  assert.deepEqual(ing.map(i => [i.folio, i.forma_pago, i.imp]), [["A-100", "efectivo", 700], ["A-101", "efectivo", 500], ["A-101", "tarjeta", 300], ["A-102", "efectivo", 3900]]);
  assert.ok(ing.every(i => i.f === HOY));
  const ivaPlantilla = ing.filter(i => i.folio === "A-101").reduce((s, i) => s + i.iva, 0);
  assert.ok(Math.abs(ivaPlantilla - 110.34) < 0.02, `IVA 16 % de 800 prorrateado: ${ivaPlantilla}`);
  const cxp = await uno("select pagado::float, estado from piefirme.cuentas_por_pagar where id = $1", [P.cxp]);
  assert.deepEqual(cxp, { pagado: 400, estado: "parcial" });
  const g = await filas("select metodo_pago, total::float from piefirme.gastos where id in (select gasto_id from piefirme.nv_cargos where reporte_id = $1) order by total", [R.A]);
  assert.deepEqual(g, [{ metodo_pago: "efectivo_caja", total: 85.5 }, { metodo_pago: "efectivo_caja", total: 400 }]);
  falla(await rpc("e@g.com", "nv_aplicar", [R.A]), /nada pendiente/);
  falla(await rpc("r@g.com", "nv_nota_guardar", [R.A, { id: R.n2, folio: "A-101", renglones: [renglon(P.funda, 1, 1)] }]), /no se edita/);
  falla(await rpc("r@g.com", "nv_nota_eliminar", [R.n2]), /no se borra/);
});

test("no se descuenta dos veces: folio que ya está cobrado en Caja solo se concilia", async () => {
  // ticket de Caja en la sucursal B, cobrado (descuenta 1 funda)
  const turno = (await uno("insert into piefirme.turnos_caja (organizacion_id, sede_id, caja, cajero_id, fondo_inicial) values ($1, $2, 'Caja 1', $3, 500) returning id", [ORG, S.B, ids["r@g.com"]])).id;
  assert.ok(turno);
  await como("r@g.com");
  const v = (await c.query("insert into piefirme.ventas (organizacion_id, sede_id, origen) values ($1, $2, 'mostrador') returning id", [ORG, S.B])).rows[0].id;
  await c.query("insert into piefirme.venta_lineas (organizacion_id, sede_id, venta_id, tipo, producto_id, cantidad, precio_unitario) values ($1, $2, $3, 'producto', $4, 1, 350)", [ORG, S.B, v, P.funda]);
  await c.query("insert into piefirme.pagos (organizacion_id, sede_id, venta_id, metodo, monto) values ($1, $2, $3, 'efectivo', 350)", [ORG, S.B, v]);
  ok(await rpc("r@g.com", "cobrar_venta", [v]), "cobrar en Caja");
  const folio = (await uno("select folio from piefirme.ventas where id = $1", [v])).folio;
  assert.equal(await existencia(S.B, P.funda), 1);
  R.B = ok(await rpc("e@g.com", "nv_reporte_abrir", [S.B, HOY]));
  ok(await rpc("e@g.com", "nv_nota_guardar", [R.B, { folio: folio.toLowerCase(), renglones: [renglon(P.funda, 1, 350)] }]));
  ok(await rpc("e@g.com", "nv_nota_guardar", [R.B, { folio: "B-7", renglones: [renglon(P.funda, 1, 300)] }]));
  const d = ok(await rpc("e@g.com", "nv_reporte_detalle", [R.B]));
  const conc = d.previa.notas.find(x => x.folio === folio.toLowerCase());
  assert.equal(conc.modo, "concilia"); assert.equal(conc.cruce, "encontrado"); assert.equal(conc.movimientos.length, 0);
  const r = ok(await rpc("e@g.com", "nv_aplicar", [R.B]));
  assert.deepEqual([r.notas_aplicadas, r.notas_conciliadas, r.movimientos], [1, 1, 1]);
  assert.equal(await existencia(S.B, P.funda), 0, "solo la nota B-7 descontó; la del ticket ya lo había hecho Caja");
  const nota = await uno("select estado, venta_id from piefirme.nv_notas where reporte_id = $1 and folio_norm = upper($2)", [R.B, folio.replace(/[^A-Za-z0-9]/g, "")]);
  assert.deepEqual(nota, { estado: "conciliada", venta_id: v });
});

test("anular lo aplicado: solo Administración, con motivo; devuelve inventario, registra reembolso y deshace el pago a proveedor", async () => {
  const n100 = (await uno("select id from piefirme.nv_notas where reporte_id = $1 and folio = 'A-100'", [R.A])).id;
  falla(await rpc("e@g.com", "nv_nota_anular", [n100, "error"]), /Administración/);
  falla(await rpc("m@g.com", "nv_nota_anular", [n100, " "]), /motivo/);
  ok(await rpc("m@g.com", "nv_nota_anular", [n100, "Nota duplicada con otra sucursal"]));
  assert.equal(await existencia(S.A, P.funda), 1, "vuelven 2 fundas");
  const re = await filas("select importe::float, es_reembolso from piefirme.ingresos where concepto = 'Anulación de la nota de venta A-100'");
  assert.deepEqual(re, [{ importe: 700, es_reembolso: true }]);
  ok(await rpc("m@g.com", "nv_cargo_anular", [R.k1, "Se pagó por transferencia"]));
  assert.deepEqual(await uno("select pagado::float, estado from piefirme.cuentas_por_pagar where id = $1", [P.cxp]), { pagado: 0, estado: "programada" });
  assert.equal((await uno("select g.estado from piefirme.gastos g join piefirme.nv_cargos k on k.gasto_id = g.id where k.id = $1", [R.k1])).estado, "anulado");
  // el folio anulado se puede volver a reportar
  ok(await rpc("r@g.com", "nv_nota_guardar", [R.A, { folio: "A-100", renglones: [renglon(P.funda, 1, 350)] }]));
});

test("fecha anterior al arranque de la sucursal: registra el ingreso sin mover inventario", async () => {
  ok(await rpc("m@g.com", "sede_fecha_arranque", [S.C, HOY, true]));
  const ayer = (await uno("select ($1::date - 1)::text d", [HOY])).d;
  const rc = ok(await rpc("m@g.com", "nv_reporte_abrir", [S.C, ayer]));
  ok(await rpc("m@g.com", "nv_nota_guardar", [rc, { folio: "C-1", renglones: [renglon(P.funda, 1, 350)] }]));
  const d = ok(await rpc("m@g.com", "nv_reporte_detalle", [rc]));
  assert.ok(d.previa.notas[0].alertas.some(a => /anterior al arranque/.test(a.texto)));
  const r = ok(await rpc("m@g.com", "nv_aplicar", [rc]));
  assert.deepEqual([r.notas_aplicadas, r.movimientos], [1, 0]);
  assert.equal(await existencia(S.C, P.funda), 0);
});

test("revisión y reporte del periodo: supervisor revisa; ya revisado no admite notas; resumen por día y por sucursal", async () => {
  falla(await rpc("s@g.com", "nv_revisar", [R.A, "ok"]), /pendiente/);
  ok(await rpc("e@g.com", "nv_aplicar", [R.A]));
  ok(await rpc("r@g.com", "nv_reporte_actualizar", [R.A, 4200, "Entregado a la supervisora"]));
  falla(await rpc("e@g.com", "nv_revisar", [R.A, "ok"]), /supervisión/);
  ok(await rpc("s@g.com", "nv_revisar", [R.A, "Cuadra"]));
  falla(await rpc("r@g.com", "nv_nota_guardar", [R.A, { folio: "A-200", renglones: [renglon(P.funda, 1, 350)] }]), /revisado/);
  const res = ok(await rpc("s@g.com", "nv_resumen", [HOY, HOY, S.A]));
  assert.equal(res.dias.length, 1);
  const dA = res.dias[0];
  // A-101 (800) + A-102 (3900) + A-100 reemitida (350); la anulada no cuenta. Cargos: solo el gasto (85.5), el pago se anuló.
  assert.equal(Number(dA.ventas), 5050); assert.equal(Number(dA.cargos), 85.5); assert.equal(dA.revisado, true);
  assert.equal(Number(dA.efectivo_a_entregar), 500 + 3900 + 350 - 85.5);
  assert.equal(Number(dA.diferencia_efectivo), 4200 - (4750 - 85.5));
  const todo = ok(await rpc("m@g.com", "nv_resumen", [HOY, HOY]));
  assert.ok(todo.por_sede.length >= 2);
  assert.ok(todo.productos.some(p => p.nombre.includes("Funda de gel")));
  // el encargado solo ve sus sucursales (A y B), no la C
  const enc = ok(await rpc("e@g.com", "nv_resumen", [(await uno("select ($1::date - 1)::text d", [HOY])).d, HOY]));
  assert.ok(enc.dias.every(x => x.sede_id !== S.C));
});
