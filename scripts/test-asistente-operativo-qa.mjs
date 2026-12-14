// Pruebas del ASISTENTE OPERATIVO (migración 440) contra la base QA.   node --test scripts/test-asistente-operativo-qa.mjs
// UNA transacción que SIEMPRE se deshace: se actúa «como» cada cuenta de prueba (SET LOCAL ROLE authenticated + claims JWT).
// Cubre: fijar/sumar/restar existencia por kardex (ajuste con referencia «asistente»), precio de lista y por sucursal (versión nueva y corrección
// del mismo día), mínimo/máximo, alta de producto nuevo con existencia inicial en una sucursal, habilitar un producto existente en otra sucursal,
// edición de ficha, registro en asistente_operaciones y bitácora, y que podólogo y operario NO puedan operar.
// Cuentas (clave 123456, solo QA): m administrador · p podólogo · r operario.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { ambiente, conectar } from "./lib/env.mjs";

const c = await conectar(ambiente("qa"));
const ids = {};
let n = 0, ORG, SEDE_A, SEDE_B, PROD;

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
  catch (e) { await c.query(`rollback to savepoint ${sp}`); return { ok: false, error: e.message }; }
}
const uno = async (sql, p) => { const r = await intentar(sql, p); if (!r.ok) throw new Error(r.error); return r.rows[0]; };
const existencia = async (sede, prod) => Number((await uno("select coalesce((select existencia from piefirme.inventario_sede where sede_id = $1 and producto_id = $2), 0) e", [sede, prod])).e);

before(async () => {
  await c.query("begin");
  for (const e of ["m@g.com", "p@g.com", "r@g.com"]) ids[e] = (await c.query("select id from auth.users where email = $1", [e])).rows[0]?.id;
  ORG = (await c.query("select organizacion_id from piefirme.perfiles where id = $1", [ids["m@g.com"]])).rows[0].organizacion_id;
  const sedes = (await c.query("select id from piefirme.sedes where organizacion_id = $1 and activa order by nombre limit 2", [ORG])).rows;
  [SEDE_A, SEDE_B] = sedes.map(s => s.id);
  PROD = (await c.query("select id from piefirme.productos where organizacion_id = $1 and estado = 'activo' order by sku limit 1", [ORG])).rows[0].id;
});
after(async () => { await c.query("rollback"); await c.end(); });

test("existencia: fijar, sumar y restar pasan por el kardex", async () => {
  await como("m@g.com");
  const r1 = (await uno("select piefirme.asistente_existencia($1, $2, 12, 'fijar', 'pon 12 piezas') r", [PROD, SEDE_A])).r;
  assert.equal(Number(r1.despues), 12);
  assert.equal(await existencia(SEDE_A, PROD), 12);
  await uno("select piefirme.asistente_existencia($1, $2, 5, 'sumar', 'agrega 5') r", [PROD, SEDE_A]);
  await uno("select piefirme.asistente_existencia($1, $2, 3, 'restar', 'resta 3') r", [PROD, SEDE_A]);
  assert.equal(await existencia(SEDE_A, PROD), 14);
  const mov = await uno("select count(*)::int n, bool_and(tipo = 'ajuste' and referencia_tipo = 'asistente') ok from piefirme.movimientos_inventario where producto_id = $1 and sede_id = $2 and referencia_tipo = 'asistente'", [PROD, SEDE_A]);
  assert.equal(mov.n, 3); assert.equal(mov.ok, true);
  const op = await uno("select count(*)::int n from piefirme.asistente_operaciones where producto_id = $1 and intencion = 'existencia'", [PROD]);
  assert.equal(op.n, 3);
  // fijar al mismo valor no mueve el kardex pero sí queda la operación
  await uno("select piefirme.asistente_existencia($1, $2, 14, 'fijar', 'igual') r", [PROD, SEDE_A]);
  assert.equal((await uno("select count(*)::int n from piefirme.movimientos_inventario where producto_id = $1 and sede_id = $2 and referencia_tipo = 'asistente'", [PROD, SEDE_A])).n, 3);
});

test("precio: versión nueva, corrección del mismo día y precio por sucursal", async () => {
  await como("m@g.com");
  const r = (await uno("select piefirme.asistente_precio($1, 777, null, null, 'cambia a 777') r", [PROD])).r;
  assert.equal(Number(r.despues), 777);
  assert.equal(Number((await uno("select piefirme.precio_vigente('producto', $1, null, null) p", [PROD])).p), 777);
  const r2 = (await uno("select piefirme.asistente_precio($1, 780, null, null, 'mejor 780') r", [PROD])).r;
  assert.equal(r2.correccion, true);
  assert.equal(Number((await uno("select piefirme.precio_vigente('producto', $1, null, null) p", [PROD])).p), 780);
  await uno("select piefirme.asistente_precio($1, 800, $2, null, 'en esa sucursal 800') r", [PROD, SEDE_B]);
  assert.equal(Number((await uno("select piefirme.precio_vigente('producto', $1, $2, null) p", [PROD, SEDE_B])).p), 800);
  assert.equal(Number((await uno("select piefirme.precio_vigente('producto', $1, $2, null) p", [PROD, SEDE_A])).p), 780);
  // el precio sigue sin poder sobrescribirse fuera del asistente
  const directo = await intentar("update piefirme.precios set precio = 1 where producto_id = $1", [PROD]);
  assert.equal(directo.ok, false);
});

test("mínimo y máximo por sucursal", async () => {
  await como("m@g.com");
  await uno("select piefirme.asistente_minmax($1, $2, 3, 10, 'min 3 max 10') r", [PROD, SEDE_A]);
  const i = await uno("select minimo, maximo from piefirme.inventario_sede where sede_id = $1 and producto_id = $2", [SEDE_A, PROD]);
  assert.deepEqual([Number(i.minimo), Number(i.maximo)], [3, 10]);
  assert.equal((await intentar("select piefirme.asistente_minmax($1, $2, 20, 10, 'x')", [PROD, SEDE_A])).ok, false);
});

test("alta de producto nuevo con existencia y habilitarlo en otra sucursal", async () => {
  await como("m@g.com");
  const a = (await uno("select piefirme.asistente_producto_alta($1, null, 'PRUEBA ASISTENTE PLANTILLA', 'Ortopedia', 320, 'Medipar', null, 150, 5, 2, 8, null, null, '26', 'da de alta') r", [SEDE_A])).r;
  assert.equal(a.nuevo, true);
  assert.equal(await existencia(SEDE_A, a.producto_id), 5);
  assert.equal(Number((await uno("select piefirme.precio_vigente('producto', $1, null, null) p", [a.producto_id])).p), 320);
  const p = await uno("select talla, marca, categoria from piefirme.productos where id = $1", [a.producto_id]);
  assert.deepEqual([p.talla, p.marca, p.categoria], ["26", "Medipar", "Ortopedia"]);
  const b = (await uno("select piefirme.asistente_producto_alta($1, $2, p_existencia => 3, p_frase => 'habilita') r", [SEDE_B, a.producto_id])).r;
  assert.equal(b.nuevo, false); assert.equal(b.ya_estaba, false);
  assert.equal(await existencia(SEDE_B, a.producto_id), 3);
  // edición de ficha
  const e = (await uno("select piefirme.asistente_producto_editar($1, $2::jsonb, 'cambia marca') r", [a.producto_id, JSON.stringify({ marca: "Tynor", estado: "pausado" })])).r;
  assert.equal(e.despues.marca, "Tynor");
  assert.equal((await uno("select estado from piefirme.productos where id = $1", [a.producto_id])).estado, "pausado");
  assert.equal((await intentar("select piefirme.asistente_producto_editar($1, '{\"costo_promedio\": 1}'::jsonb)", [a.producto_id])).ok, false);
});

test("podólogo y operario no operan; el registro solo lo ven los suyos y los dueños", async () => {
  await como("p@g.com");
  assert.equal((await intentar("select piefirme.asistente_existencia($1, $2, 1, 'fijar')", [PROD, SEDE_A])).ok, false);
  assert.equal((await intentar("select piefirme.asistente_precio($1, 1)", [PROD])).ok, false);
  assert.equal((await uno("select count(*)::int n from piefirme.asistente_operaciones")).n, 0);
  await como("r@g.com");
  assert.equal((await intentar("select piefirme.asistente_existencia($1, $2, 1, 'fijar')", [PROD, SEDE_A])).ok, false);
  assert.equal((await intentar("select piefirme.asistente_producto_alta($1, null, 'X', 'Ortopedia', 10)", [SEDE_A])).ok, false);
  assert.equal((await intentar("insert into piefirme.asistente_operaciones (organizacion_id, intencion) values ($1, 'x')", [ORG])).ok, false);
  await como("m@g.com");
  assert.ok((await uno("select count(*)::int n from piefirme.prp_asistente_operaciones")).n >= 8);
});
