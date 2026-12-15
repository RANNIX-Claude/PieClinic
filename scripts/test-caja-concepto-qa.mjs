// Pruebas de la migración 451 (Caja: concepto abierto y nota en papel ligada al ticket) contra QA.   node --test scripts/test-caja-concepto-qa.mjs
// UNA transacción que SIEMPRE se deshace: aplica la 450 y la 451 dentro de ella y actúa «como» cada cuenta. No deja nada en QA.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ambiente, conectar } from "./lib/env.mjs";

const ORG = "00000000-0000-0000-0000-00000000c0de";
const CORREOS = ["m@g.com", "e@g.com", "r@g.com", "p@g.com"];
const c = await conectar(ambiente("qa"));
const ids = {};
let n = 0, HOY, SEDE, CA, V;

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
const comoSql = async (correo, sql, p) => { await como(correo); const x = await intentar(sql, p); await owner(); return x; };
const uno = async (sql, p) => { await owner(); return (await c.query(sql, p)).rows[0]; };
const ok = (r, m) => { assert.equal(r.ok, true, `${m ?? "debió funcionar"}: ${r.message}`); return r.res ?? r.rows; };
const falla = (r, patron) => { assert.equal(r.ok, false, "debió rechazarse"); if (patron) assert.match(r.message, patron); };
const linea = (servicio, desc, precio) => comoSql("r@g.com",
  "insert into piefirme.venta_lineas (organizacion_id, sede_id, venta_id, tipo, servicio_id, descripcion, cantidad, precio_unitario) values ($1, $2, $3, 'servicio', $4, $5, 1, $6) returning importe::float, iva_monto::float, iva_tipo, descripcion",
  [ORG, SEDE, V, servicio, desc, precio]);

before(async () => {
  await c.query("begin");
  await c.query("set local statement_timeout = '10min'");
  for (const f of ["450_notas_venta_dia.sql", "451_caja_concepto_abierto_nota_papel.sql"]) await c.query(fs.readFileSync(new URL(`../migraciones/${f}`, import.meta.url), "utf8"));
  for (const r of (await c.query("select email, id from piefirme.perfiles where email = any($1)", [CORREOS])).rows) ids[r.email] = r.id;
  HOY = (await uno("select piefirme_app.hoy_org($1)::text as d", [ORG])).d;
  SEDE = (await uno("insert into piefirme.sedes (organizacion_id, clave, nombre) values ($1, 'CA451', 'Sucursal CA451') returning id", [ORG])).id;
  await c.query("update piefirme.perfiles set sedes = $2 where id = any($1)", [[ids["r@g.com"], ids["e@g.com"]], [SEDE]]);
  await c.query("insert into piefirme.turnos_caja (organizacion_id, sede_id, caja, cajero_id, fondo_inicial) values ($1, $2, 'Caja 1', $3, 500)", [ORG, SEDE, ids["r@g.com"]]);
});
after(async () => { await c.query("rollback"); await c.end(); });

test("cada clínica tiene sus dos conceptos abiertos (se crean solos si faltan)", async () => {
  CA = ok(await rpc("r@g.com", "caja_conceptos_abiertos"));
  assert.ok(CA.producto?.id && CA.servicio?.id);
  assert.equal(CA.producto.iva_tipo, "16"); assert.equal(CA.servicio.iva_tipo, "exento");
  const again = ok(await rpc("r@g.com", "caja_conceptos_abiertos"));
  assert.equal(again.producto.id, CA.producto.id, "no se duplican");
});

test("renglón de concepto abierto: exige descripción y monto; IVA según la clase; no mueve inventario", async () => {
  V = ok(await comoSql("r@g.com", "insert into piefirme.ventas (organizacion_id, sede_id, origen, folio_nota) values ($1, $2, 'mostrador', 'N-4512') returning id", [ORG, SEDE]))[0].id;
  falla(await linea(CA.producto.id, "", 500), /describe/);
  falla(await linea(CA.producto.id, CA.producto.nombre, 500), /describe/);
  falla(await linea(CA.servicio.id, "Retiro de uña a domicilio", 0), /monto/);
  const a = ok(await linea(CA.producto.id, "  Plantilla especial bordada a mano  ", 1160))[0];
  assert.deepEqual(a, { importe: 1160, iva_monto: 160, iva_tipo: "16", descripcion: "Plantilla especial bordada a mano" });
  const b = ok(await linea(CA.servicio.id, "Retiro de uña a domicilio", 450))[0];
  assert.equal(b.iva_monto, 0);
  await comoSql("r@g.com", "insert into piefirme.pagos (organizacion_id, sede_id, venta_id, metodo, monto) values ($1, $2, $3, 'efectivo', 1610)", [ORG, SEDE, V]);
  ok(await rpc("r@g.com", "cobrar_venta", [V]), "cobrar");
  const k = await uno("select count(*)::int n from piefirme.movimientos_inventario where referencia_id = $1", [V]);
  assert.equal(k.n, 0, "un concepto abierto no toca el kardex");
  const t = await uno("select estado, total::float from piefirme.ventas where id = $1", [V]);
  assert.equal(t.total, 1610); assert.notEqual(t.estado, "por_cobrar");
});

test("adjuntar la nota en papel a un ticket ya cobrado: folio y foto; el podólogo no puede", async () => {
  falla(await rpc("p@g.com", "venta_nota_adjuntar", [V, "N-9", null]), /permiso/);
  falla(await rpc("r@g.com", "venta_nota_adjuntar", [V, null, "otra-org/x.jpg"]), /ruta/);
  ok(await rpc("r@g.com", "venta_nota_adjuntar", [V, null, `${ORG}/notas-venta/${SEDE}/${HOY}/n4512.jpg`]));
  const v = await uno("select folio_nota, nota_foto_path from piefirme.ventas where id = $1", [V]);
  assert.equal(v.folio_nota, "N-4512"); assert.match(v.nota_foto_path, /n4512\.jpg$/);
  const b = await uno("select count(*)::int n from piefirme.bitacora where entidad = 'ventas' and entidad_id = $1 and accion = 'nota_papel_adjunta'", [V]);
  assert.equal(b.n, 1);
});

test("la nota del día con el folio en papel ya capturado en Caja solo se concilia (sin doble descuento)", async () => {
  const R = ok(await rpc("e@g.com", "nv_reporte_abrir", [SEDE, HOY]));
  ok(await rpc("e@g.com", "nv_nota_guardar", [R, { folio: "n 4512", renglones: [{ tipo: "otro", texto: "Plantilla especial", cantidad: 1, precio_unitario: 1610 }] }]));
  const d = ok(await rpc("e@g.com", "nv_reporte_detalle", [R]));
  assert.equal(d.previa.notas[0].cruce, "encontrado");
  assert.equal(d.previa.notas[0].modo, "concilia");
  const r = ok(await rpc("e@g.com", "nv_aplicar", [R]));
  assert.equal(r.notas_conciliadas, 1); assert.equal(r.notas_aplicadas, 0);
});
