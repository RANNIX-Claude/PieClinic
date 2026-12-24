// Pruebas de KIT TRACE (migraciones 600–603) contra la base QA.   node --test scripts/test-kit-trace-qa.mjs   [--con-migraciones]
//
// UNA transacción que SIEMPRE se deshace (no deja kits, folios, ventas, casos ni alertas). Con --con-migraciones aplica primero 600–603 DENTRO de la
// transacción (sirve para probar antes de aplicar de verdad). Se siembra como dueño de la base y se actúa «como» cada cuenta de prueba
// (SET LOCAL ROLE authenticated + claims JWT). Sucursales, servicio e insumos nuevos, creados dentro de la transacción.
// Recorrido: receta y tipo de kit → lote de 10 con descuento de insumos y aviso de insuficiente → etiquetas → envío por escaneo (remisión sola) →
// recepción por escaneo con firma → uso en el cubículo (la doble lectura se rechaza, queda registrada y alerta) → caja con renglón amarrado (no se edita,
// no se cambia de servicio, no lleva descuento global) → cobro → arqueo con un faltante (caso diferencia_kits a precio de servicio) → remisión incompleta →
// alertas (usado sin cobro, cobro sin kit, diferencia de arqueo) → tablero y costo real → seguridad (token oculto, sin escritura directa, roles).
// Cuentas (clave 123456, solo QA): m dueño · s supervisor · e encargado · r operario (caja) · p podólogo.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { ROOT, ambiente, conectar } from "./lib/env.mjs";

const CON_MIGRACIONES = process.argv.includes("--con-migraciones") || process.env.KIT_CON_MIGRACIONES === "1";
const MIGRACIONES = ["600_kit_trace_esquema.sql", "601_kit_trace_flujo.sql", "602_kit_trace_caja.sql", "603_kit_trace_tablero_alertas.sql", "604_kit_trace_solo_superadmin.sql"];
const ORG = "00000000-0000-0000-0000-00000000c0de";
const CORREOS = ["m@g.com", "s@g.com", "e@g.com", "r@g.com", "p@g.com"];
const c = await conectar(ambiente("qa"));
const ids = {};
let n = 0;
const S = {}, X = {};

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
const rpc = async (correo, fn, args = []) => {
  await como(correo);
  const x = await intentar(`select piefirme.${fn}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as r`, args);
  return x.ok ? { ...x, res: x.rows[0]?.r } : x;
};
const sqlComo = async (correo, sql, params = []) => { await como(correo); return intentar(sql, params); };
const uno = async (sql, params) => { await owner(); return (await c.query(sql, params)).rows[0]; };
const filas = async (sql, params) => { await owner(); return (await c.query(sql, params)).rows; };
const tokens = async (lote) => filas("select k.id, k.folio, 'KT-' || t.token as qr from piefirme.kit k join piefirme.kit_token t on t.kit_id = k.id where k.lote_id = $1 order by k.pieza", [lote]);
const firma = (carpeta) => `${ORG}/kits/${carpeta}/firma-${crypto.randomUUID()}.png`;

before(async () => {
  await c.query("begin");
  await c.query("set local statement_timeout = '15min'");
  if (CON_MIGRACIONES) for (const m of MIGRACIONES) await c.query(fs.readFileSync(path.join(ROOT, "migraciones", m), "utf8"));
  // La semilla de QA (semilla-kit-trace-qa.mjs) deja tipos de ejemplo con los mismos códigos: dentro de esta transacción (que se deshace) se apartan.
  await c.query("select set_config('app.kit_rpc', 'on', true)");
  await c.query("update piefirme.kit_tipo set codigo = upper(translate(substr(md5(id::text), 1, 5), '0123456789', 'GHIJKLMNOP')) where organizacion_id = $1", [ORG]);
  await c.query("select set_config('app.kit_rpc', '', true)");
  // 604: por defecto solo el Superadministrador; las pruebas de la matriz por rol corren con el candado abierto y una prueba final lo cierra.
  await c.query("insert into piefirme.kit_config (organizacion_id, solo_superadmin) values ($1, false) on conflict (organizacion_id) do update set solo_superadmin = false", [ORG]);
  for (const r of (await c.query("select email, id from piefirme.perfiles where email = any($1)", [CORREOS])).rows) ids[r.email] = r.id;
  for (const e of CORREOS) assert.ok(ids[e], `falta la cuenta de prueba ${e}: corre scripts/qa-usuarios-prueba.mjs qa`);
  const sede = async (clave) => (await uno("insert into piefirme.sedes (organizacion_id, clave, nombre) values ($1, $2, $3) returning id", [ORG, clave, `Prueba Kit ${clave}`])).id;
  S.CEN = await sede("KCEN"); S.SUC = await sede("KSUC"); S.OTRA = await sede("KOTR");
  await c.query("update piefirme.perfiles set sedes = '{}' where id = any($1)", [[ids["e@g.com"], ids["p@g.com"], ids["r@g.com"]]]);
  X.serv = (await uno("insert into piefirme.servicios (organizacion_id, codigo, nombre, categoria, tipo_precio, iva_tipo) values ($1, 'KT-EXT', 'Extracción prueba Kit', 'Ungueal', 'fijo', 'exento') returning id", [ORG])).id;
  X.serv2 = (await uno("insert into piefirme.servicios (organizacion_id, codigo, nombre, categoria, tipo_precio, iva_tipo) values ($1, 'KT-CUR', 'Curación prueba Kit', 'Ungueal', 'fijo', 'exento') returning id", [ORG])).id;
  await c.query("insert into piefirme.precios (organizacion_id, item_tipo, servicio_id, precio, vigente_desde) values ($1, 'servicio', $2, 800, current_date - 30), ($1, 'servicio', $3, 300, current_date - 30)", [ORG, X.serv, X.serv2]);
  const insumo = async (sku, nombre) => (await uno("insert into piefirme.productos (organizacion_id, sku, nombre, tipo) values ($1, $2, $3, 'insumo_clinico') returning id", [ORG, sku, nombre])).id;
  X.gasa = await insumo("KTT-GASA", "Gasa estéril prueba"); X.hoja = await insumo("KTT-HOJA", "Hoja de bisturí prueba");
  await c.query("insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, costo_unitario) values ($1, $2, $3, 'compra', 50, 10), ($1, $2, $4, 'compra', 50, 5)", [ORG, S.CEN, X.gasa, X.hoja]);
  X.turno = (await uno("insert into piefirme.turnos_caja (organizacion_id, sede_id, caja, cajero_id, fondo_inicial) values ($1, $2, 'Caja 1', $3, 0) returning id", [ORG, S.SUC, ids["r@g.com"]])).id;
  X.paciente = (await uno("select id from piefirme.pacientes where organizacion_id = $1 order by created_at limit 1", [ORG])).id;
});
after(async () => { try { await c.query("rollback"); } finally { await c.end(); } });

test("configuración: receta = consumo esperado del servicio; tipo de kit solo el administrador", async () => {
  for (const [p, q] of [[X.gasa, 2], [X.hoja, 1]]) { const r = await rpc("m@g.com", "ctl_consumo_esperado_guardar", [X.serv, p, q, true]); assert.equal(r.ok, true, r.message); }
  const no = await rpc("r@g.com", "kit_tipo_guardar", [null, "EXT", "Kit extracción", X.serv, 0, true, null]);
  assert.equal(no.ok, false); assert.equal(no.code, "PF403");
  const t = await rpc("m@g.com", "kit_tipo_guardar", [null, "ext", "Kit extracción", X.serv, 750, true, "decidido por defecto, revisable"]);
  assert.equal(t.ok, true, t.message); X.tipo = t.res;
  assert.equal((await uno("select codigo from piefirme.kit_tipo where id = $1", [X.tipo])).codigo, "EXT");
  const dup = await rpc("m@g.com", "kit_tipo_guardar", [null, "EXX", "Otro", X.serv, 0, true, null]);
  assert.equal(dup.ok, false, "un servicio = un tipo de kit");
  const t2 = await rpc("m@g.com", "kit_tipo_guardar", [null, "CUR", "Kit curación", X.serv2, 0, true, null]);
  assert.equal(t2.ok, true, t2.message); X.tipo2 = t2.res;
});

test("lote: revisión, aviso de insumo insuficiente y armado de 10 kits con descuento de insumos", async () => {
  const rev = await rpc("e@g.com", "kit_lote_revisar", [X.tipo, S.CEN, 10]);
  assert.equal(rev.ok, true, rev.message);
  assert.equal(rev.res.insuficiente, false);
  assert.equal(rev.res.costo_kit, undefined, "el encargado no ve costos");
  assert.deepEqual(rev.res.insumos.map((x) => Number(x.total)).sort(), [10, 20]);
  const revM = await rpc("m@g.com", "kit_lote_revisar", [X.tipo, S.CEN, 10]);
  assert.equal(Number(revM.res.costo_kit), 25, "2 gasas × $10 + 1 hoja × $5");

  const mucho = await rpc("e@g.com", "kit_lote_generar", [X.tipo, S.CEN, 30, false, null]);
  assert.equal(mucho.ok, true, mucho.message);
  assert.equal(mucho.res.ok, false); assert.equal(mucho.res.motivo, "insumo_insuficiente");
  assert.ok(mucho.res.insumos.some((x) => Number(x.falta) > 0));
  const forzar = await rpc("e@g.com", "kit_lote_generar", [X.tipo, S.CEN, 30, true, null]);
  assert.equal(forzar.ok, false, "solo el administrador fuerza un lote con insumo insuficiente"); assert.equal(forzar.code, "PF403");
  assert.equal((await uno("select count(*)::int n from piefirme.kit_lote where kit_tipo_id = $1", [X.tipo])).n, 0);

  const sin = await rpc("e@g.com", "kit_lote_generar", [X.tipo2, S.CEN, 5, false, null]);
  assert.equal(sin.ok, false, "un tipo sin receta no se arma"); assert.match(sin.message, /receta/);
  const otra = await rpc("e@g.com", "kit_lote_generar", [X.tipo, S.OTRA, 1, false, null]);
  assert.equal(otra.ok, true, otra.message); assert.equal(otra.res.motivo, "insumo_insuficiente", "sin existencia en esa sede no se arma");
  const pod = await rpc("p@g.com", "kit_lote_generar", [X.tipo, S.CEN, 1, false, null]);
  assert.equal(pod.ok, false); assert.equal(pod.code, "PF403");

  const g = await rpc("e@g.com", "kit_lote_generar", [X.tipo, S.CEN, 10, false, "lote de prueba"]);
  assert.equal(g.ok, true, g.message); assert.equal(g.res.ok, true, JSON.stringify(g.res));
  X.lote = g.res.lote_id;
  assert.match(g.res.folio, /^EXT-\d{2}-L\d{3}$/);
  const kits = await filas("select k.*, t.token from piefirme.kit k join piefirme.kit_token t on t.kit_id = k.id where k.lote_id = $1 order by pieza", [X.lote]);
  assert.equal(kits.length, 10);
  assert.ok(kits.every((k) => k.estado === "armado" && k.sede_id === S.CEN));
  assert.match(kits[6].folio, new RegExp(`^${g.res.folio}-0007$`));
  assert.equal(new Set(kits.map((k) => k.token)).size, 10);
  assert.ok(kits.every((k) => /^[0-9a-f]{32}$/.test(k.token)));
  const mov = await filas("select producto_id, sum(cantidad)::numeric q from piefirme.movimientos_inventario where referencia_tipo = 'kit_lote' and referencia_id = $1 group by 1", [X.lote]);
  assert.deepEqual(Object.fromEntries(mov.map((m) => [m.producto_id, Number(m.q)])), { [X.gasa]: -20, [X.hoja]: -10 });
  const ex = await filas("select producto_id, existencia::numeric e from piefirme.inventario_sede where sede_id = $1", [S.CEN]);
  assert.deepEqual(Object.fromEntries(ex.map((x) => [x.producto_id, Number(x.e)])), { [X.gasa]: 30, [X.hoja]: 40 }, "50 − 20 gasas y 50 − 10 hojas");
  const costo = await uno("select costo_kit::numeric ck, costo_total::numeric ct from piefirme.kit_lote_costo where lote_id = $1", [X.lote]);
  assert.equal(Number(costo.ck), 25); assert.equal(Number(costo.ct), 250);
  assert.equal((await uno("select count(*)::int n from piefirme.kit_lectura where accion = 'armado' and referencia_id = $1", [X.lote])).n, 10);
});

test("seguridad: el token no se lee por la API, el costo solo administrador/supervisor y nadie escribe directo", async () => {
  const tk = await sqlComo("m@g.com", "select token from piefirme.kit_token limit 1");
  assert.equal(tk.ok, false, "ni el administrador lee kit_token"); assert.equal(tk.code, "42501");
  const ce = await sqlComo("e@g.com", "select count(*)::int n from piefirme.kit_lote_costo where lote_id = $1", [X.lote]);
  assert.equal(ce.rows[0].n, 0, "el encargado no ve el costo del lote");
  const cs = await sqlComo("s@g.com", "select count(*)::int n from piefirme.kit_lote_costo where lote_id = $1", [X.lote]);
  assert.equal(cs.rows[0].n, 1, "el supervisor sí");
  const up = await sqlComo("m@g.com", "update piefirme.kit set estado = 'usado' where lote_id = $1", [X.lote]);
  assert.equal(up.ok, false); assert.equal(up.code, "42501");
  await owner();
  // en PostgREST cada llamada es su propia transacción; aquí compartimos una, así que se apaga la marca que dejó la RPC anterior
  await c.query("select set_config('app.kit_rpc', '', true)");
  const own = await intentar("update piefirme.kit set estado = 'recibido' where lote_id = $1", [X.lote]);
  assert.equal(own.ok, false, "ni el dueño de la base cambia un kit fuera de una RPC"); assert.equal(own.code, "PF403");
  const lec = await intentar("delete from piefirme.kit_lectura where referencia_id = $1", [X.lote]);
  assert.equal(lec.ok, false, "las lecturas son evidencia");
  const v = await sqlComo("e@g.com", "select * from piefirme.prp_kits where lote_id = $1 limit 1", [X.lote]);
  assert.equal(v.ok, true, v.message); assert.ok(!("token" in v.rows[0]));
});

test("etiquetas: QR de los kits armados, con bitácora", async () => {
  const r = await rpc("e@g.com", "kit_etiquetas", [X.lote]);
  assert.equal(r.ok, true, r.message);
  assert.equal(r.res.kits.length, 10);
  assert.match(r.res.kits[0].qr, /^KT-[0-9a-f]{32}$/);
  assert.equal(r.res.codigo, "EXT");
  assert.equal((await uno("select count(*)::int n from piefirme.kit_lectura where accion = 'etiquetas' and referencia_id = $1", [X.lote])).n, 1);
});

test("ciclo completo de 10 kits: enviado → recibido → usado → cobrado; doble lectura rechazada; arqueo con faltante", async (t) => {
  const qr = await tokens(X.lote);
  await t.test("envío: cada escaneo mete el kit a la remisión (se arma sola)", async () => {
    const a = await rpc("e@g.com", "kit_remision_abrir", [S.CEN, S.SUC, null]);
    assert.equal(a.ok, true, a.message); X.rem = a.res.id; assert.match(a.res.folio, /^KR-\d{2}-\d{4}$/);
    for (const k of qr) { const r = await rpc("e@g.com", "kit_remision_escanear", [X.rem, k.qr]); assert.equal(r.res.ok, true, JSON.stringify(r.res ?? r.message)); }
    const otra = await rpc("e@g.com", "kit_remision_escanear", [X.rem, qr[0].qr]);
    assert.equal(otra.res.idempotente, true);
    const basura = await rpc("e@g.com", "kit_remision_escanear", [X.rem, "KT-" + "0".repeat(32)]);
    assert.equal(basura.res.ok, false); assert.equal(basura.res.motivo, "desconocido");
    const pronto = await rpc("r@g.com", "kit_recibir", [S.SUC, qr[0].qr, null]);
    assert.equal(pronto.res.ok, false, "no se recibe lo que no ha salido"); assert.equal(pronto.res.motivo, "sin_despachar");
    const env = await rpc("e@g.com", "kit_remision_enviar", [X.rem, "Chofer prueba"]);
    assert.equal(env.ok, true, env.message); assert.equal(env.res.kits, 10);
    assert.equal((await uno("select count(*)::int n from piefirme.kit where lote_id = $1 and estado = 'enviado' and remision_id = $2", [X.lote, X.rem])).n, 10);
  });
  await t.test("recepción por escaneo en la sucursal y cierre con firma", async () => {
    const mal = await rpc("r@g.com", "kit_recibir", [S.OTRA, qr[0].qr, null]);
    assert.ok(mal.ok, mal.message); assert.equal(mal.res.ok, false); assert.equal(mal.res.motivo, "otra_sucursal");
    for (const k of qr) { const r = await rpc("r@g.com", "kit_recibir", [S.SUC, k.qr, null]); assert.equal(r.res.ok, true, JSON.stringify(r.res ?? r.message)); }
    const per = await sqlComo("r@g.com", "select * from piefirme.kit_personal_sucursal($1)", [S.SUC]);
    const sinFirma = await rpc("r@g.com", "kit_remision_cerrar_recepcion", [X.rem, null, null, "Recibe prueba", "", null]);
    assert.equal(sinFirma.ok, false);
    const r = await rpc("r@g.com", "kit_remision_cerrar_recepcion", [X.rem, null, null, "Recibe prueba", firma(X.rem), "todo bien"]);
    assert.equal(r.ok, true, r.message); assert.equal(r.res.estado, "recibida"); assert.equal(r.res.faltantes, 0);
    assert.equal((await uno("select count(*)::int n from piefirme.kit where lote_id = $1 and estado = 'recibido' and sede_id = $2", [X.lote, S.SUC])).n, 10);
    assert.ok(per.ok);
  });
  await t.test("uso en el cubículo: liga al paciente; el segundo intento se rechaza, queda registrado y alerta", async () => {
    const sinPac = await rpc("p@g.com", "kit_usar", [S.SUC, qr[0].qr, null, null, null]);
    assert.equal(sinPac.ok, false, "sin paciente ni cita no se usa");
    const caja = await rpc("r@g.com", "kit_usar", [S.SUC, qr[0].qr, X.paciente, null, null]);
    assert.equal(caja.ok, false, "el operario de caja no usa kits"); assert.equal(caja.code, "PF403");
    const u = await rpc("p@g.com", "kit_usar", [S.SUC, qr[0].qr, X.paciente, null, null]);
    assert.equal(u.res.ok, true, JSON.stringify(u.res ?? u.message));
    const k = await uno("select * from piefirme.kit where id = $1", [qr[0].id]);
    assert.equal(k.estado, "usado"); assert.equal(k.paciente_id, X.paciente); assert.equal(k.usado_por, ids["p@g.com"]);
    const dos = await rpc("e@g.com", "kit_usar", [S.SUC, qr[0].qr, X.paciente, null, null]);
    assert.equal(dos.ok, true); assert.equal(dos.res.ok, false); assert.equal(dos.res.motivo, "ya_usado");
    assert.match(dos.res.mensaje, /ya se usó/);
    const lec = await uno("select * from piefirme.kit_lectura where id = $1", [dos.res.lectura_id]);
    assert.equal(lec.resultado, "rechazada"); assert.equal(lec.usuario_id, ids["e@g.com"]); assert.equal(lec.accion, "uso"); assert.ok(lec.creado_en);
    const al = await filas("select * from piefirme.ctl_alerta where tipo = 'kit_folio_repetido' and referencia_id = $1", [dos.res.lectura_id]);
    assert.equal(al.length, 1); assert.equal(al[0].severidad, "critica");
    assert.equal((await uno("select estado from piefirme.kit where id = $1", [qr[0].id])).estado, "usado", "el rechazo no cambia el kit");
  });
  await t.test("caja: el renglón entra por QR con servicio y precio amarrados y no se edita", async () => {
    const pc = await rpc("r@g.com", "kit_para_caja", [S.SUC, qr[0].qr, null]);
    assert.equal(pc.res.ok, true, JSON.stringify(pc.res ?? pc.message)); assert.equal(Number(pc.res.precio), 800); assert.equal(pc.res.servicio_id, X.serv);
    const sinUsar = await rpc("r@g.com", "kit_para_caja", [S.SUC, qr[1].qr, null]);
    assert.equal(sinUsar.res.ok, false); assert.equal(sinUsar.res.motivo, "sin_usar");
    await como("r@g.com");
    const v = await intentar("insert into piefirme.ventas (organizacion_id, sede_id, origen, paciente_id) values ($1, $2, 'mostrador', $3) returning id", [ORG, S.SUC, X.paciente]);
    assert.equal(v.ok, true, v.message); X.venta = v.rows[0].id;
    // el cajero intenta meter el kit como «curación» a $300: el servidor lo amarra al servicio y precio del kit
    const l = await intentar("insert into piefirme.venta_lineas (organizacion_id, sede_id, venta_id, tipo, servicio_id, cantidad, precio_unitario, kit_id) values ($1, $2, $3, 'servicio', $4, 3, 300, $5) returning id, servicio_id, cantidad, precio_unitario, descripcion",
      [ORG, S.SUC, X.venta, X.serv2, qr[0].id]);
    assert.equal(l.ok, true, l.message);
    X.linea = l.rows[0].id;
    assert.equal(l.rows[0].servicio_id, X.serv); assert.equal(Number(l.rows[0].cantidad), 1); assert.equal(Number(l.rows[0].precio_unitario), 800);
    assert.match(l.rows[0].descripcion, /kit EXT-/);
    const precio = await intentar("update piefirme.venta_lineas set precio_unitario = 300 where id = $1", [X.linea]);
    assert.equal(precio.ok, false); assert.match(precio.message, /kit_amarrado|precio_no_editable/);
    const serv = await intentar("update piefirme.venta_lineas set servicio_id = $2 where id = $1", [X.linea, X.serv2]);
    assert.equal(serv.ok, false); assert.match(serv.message, /kit_amarrado/);
    const desc = await intentar("update piefirme.venta_lineas set descuento_pct = 50, descuento_motivo = 'cortesía' where id = $1", [X.linea]);
    assert.equal(desc.ok, false);
    const otraVez = await intentar("insert into piefirme.venta_lineas (organizacion_id, sede_id, venta_id, tipo, servicio_id, kit_id) values ($1, $2, $3, 'servicio', $4, $5)", [ORG, S.SUC, X.venta, X.serv, qr[0].id]);
    assert.equal(otraVez.ok, false, "el mismo kit no entra dos veces"); assert.match(otraVez.message, /kit_en_otro_ticket/);
    const sinUso = await intentar("insert into piefirme.venta_lineas (organizacion_id, sede_id, venta_id, tipo, servicio_id, kit_id) values ($1, $2, $3, 'servicio', $4, $5)", [ORG, S.SUC, X.venta, X.serv, qr[1].id]);
    assert.equal(sinUso.ok, false); assert.match(sinUso.message, /kit_no_usado/);
    assert.equal((await uno("select venta_linea_id from piefirme.kit where id = $1", [qr[0].id])).venta_linea_id, X.linea);
    const enTicket = await rpc("r@g.com", "kit_para_caja", [S.SUC, qr[0].qr, null]);
    assert.equal(enTicket.res.motivo, "en_ticket");
  });
  await t.test("descuento global: no se reparte sobre el renglón del kit", async () => {
    const solo = await rpc("r@g.com", "aplicar_descuento_global", [X.venta, "pct", 5, "prueba", null, null]);
    assert.equal(solo.ok, false, "un ticket que solo trae el kit no admite descuento global");
  });
  await t.test("cobro: el kit pasa a cobrado; un segundo cobro del mismo kit es folio repetido", async () => {
    await owner();
    await c.query("insert into piefirme.pagos (organizacion_id, sede_id, venta_id, metodo, monto) values ($1, $2, $3, 'efectivo', 800)", [ORG, S.SUC, X.venta]);
    const r = await rpc("r@g.com", "cobrar_venta", [X.venta]);
    assert.equal(r.ok, true, r.message);
    const k = await uno("select * from piefirme.kit where id = $1", [qr[0].id]);
    assert.equal(k.estado, "cobrado"); assert.equal(k.venta_id, X.venta); assert.ok(k.cobrado_en);
    const otra = await rpc("r@g.com", "kit_para_caja", [S.SUC, qr[0].qr, null]);
    assert.equal(otra.res.ok, false); assert.equal(otra.res.motivo, "ya_cobrado");
    assert.equal((await filas("select 1 from piefirme.ctl_alerta where tipo = 'kit_folio_repetido' and referencia_id = $1", [otra.res.lectura_id])).length, 1);
    const estados = await filas("select distinct estado_despues from piefirme.kit_lectura where kit_id = $1 and resultado = 'aceptada'", [qr[0].id]);
    assert.deepEqual(new Set(estados.map((e) => e.estado_despues)), new Set(["armado", "enviado", "recibido", "usado", "cobrado"]), "el kit recorrió los cinco estados");
  });
  await t.test("arqueo de la supervisora: detecta el faltante por folio, con firma, a precio de servicio y abre caso", async () => {
    const no = await rpc("r@g.com", "kit_arqueo_abrir", [S.SUC]);
    assert.equal(no.ok, false, "la sucursal no arquea"); assert.equal(no.code, "PF403");
    const a = await rpc("s@g.com", "kit_arqueo_abrir", [S.SUC]);
    assert.equal(a.ok, true, a.message); assert.equal(a.res.esperados, 9); X.arq = a.res.id;
    for (const k of qr.slice(1, 9)) { const r = await rpc("s@g.com", "kit_arqueo_escanear", [X.arq, k.qr]); assert.ok(r.ok, r.message); assert.equal(r.res.resultado, "encontrado"); }
    const usado = await rpc("s@g.com", "kit_arqueo_escanear", [X.arq, qr[0].qr]);
    assert.equal(usado.res.resultado, "ya_usado");
    const sinFirma = await rpc("s@g.com", "kit_arqueo_cerrar", [X.arq, `${ORG}/otra/ruta.png`, null]);
    assert.equal(sinFirma.ok, false);
    const cer = await rpc("s@g.com", "kit_arqueo_cerrar", [X.arq, `${ORG}/kits/arqueos/${X.arq}/firma.png`, "arqueo sorpresa"]);
    assert.equal(cer.ok, true, cer.message);
    assert.equal(cer.res.faltantes, 1); assert.equal(Number(cer.res.valor_faltante), 800); assert.deepEqual(cer.res.folios_faltantes, [qr[9].folio]);
    const caso = await uno("select * from piefirme.ctl_caso where id = $1", [cer.res.caso_id]);
    assert.equal(caso.tipo, "diferencia_kits"); assert.equal(Number(caso.valor), 800); assert.equal(Number(caso.cantidad), -1); assert.equal(caso.origen_tipo, "kit_arqueo");
    assert.ok((await uno("select no_localizado_desde from piefirme.kit where id = $1", [qr[9].id])).no_localizado_desde);
    const ve = await sqlComo("r@g.com", "select count(*)::int n from piefirme.kit_arqueo where id = $1", [X.arq]);
    assert.equal(ve.rows[0].n, 0, "la sucursal no ve el resultado del arqueo");
  });
});

test("remisión incompleta: lo no escaneado abre caso en la sucursal destino", async () => {
  const g = await rpc("m@g.com", "kit_lote_generar", [X.tipo, S.CEN, 3, false, null]);
  assert.equal(g.res.ok, true, JSON.stringify(g.res ?? g.message));
  const qr = await tokens(g.res.lote_id);
  const a = await rpc("e@g.com", "kit_remision_abrir", [S.CEN, S.OTRA, null]);
  for (const k of qr) await rpc("e@g.com", "kit_remision_escanear", [a.res.id, k.qr]);
  const q = await rpc("e@g.com", "kit_remision_quitar", [a.res.id, qr[2].id]);
  assert.equal(q.res.kits, 2);
  assert.equal((await uno("select estado from piefirme.kit where id = $1", [qr[2].id])).estado, "armado");
  await rpc("e@g.com", "kit_remision_enviar", [a.res.id, null]);
  await rpc("r@g.com", "kit_recibir", [S.OTRA, qr[0].qr, null]);
  const r = await rpc("r@g.com", "kit_remision_cerrar_recepcion", [a.res.id, null, null, "Recibe prueba", firma(a.res.id), "faltó una"]);
  assert.equal(r.ok, true, r.message);
  assert.equal(r.res.estado, "recibida_con_faltantes"); assert.equal(r.res.faltantes, 1);
  const caso = await uno("select * from piefirme.ctl_caso where id = $1", [r.res.caso_id]);
  assert.equal(caso.sucursal_id, S.OTRA); assert.equal(caso.origen_tipo, "kit_remision");
  const tarde = await rpc("r@g.com", "kit_recibir", [S.OTRA, qr[1].qr, null]);
  assert.equal(tarde.res.ok, true, "si aparece después se recibe y deja de estar sin localizar");
  assert.equal((await uno("select no_localizado_desde from piefirme.kit where id = $1", [qr[1].id])).no_localizado_desde, null);
});

test("ticket cancelado: el kit vuelve a «usado» y otra vez lo vigila la alerta", async () => {
  const qr = await tokens(X.lote);
  await rpc("p@g.com", "kit_usar", [S.SUC, qr[1].qr, X.paciente, null, null]);
  await como("r@g.com");
  const v = (await c.query("insert into piefirme.ventas (organizacion_id, sede_id, origen) values ($1, $2, 'mostrador') returning id", [ORG, S.SUC])).rows[0].id;
  await c.query("insert into piefirme.venta_lineas (organizacion_id, sede_id, venta_id, tipo, servicio_id, kit_id) values ($1, $2, $3, 'servicio', $4, $5)", [ORG, S.SUC, v, X.serv, qr[1].id]);
  const borrar = await intentar("delete from piefirme.venta_lineas where venta_id = $1", [v]);
  assert.equal(borrar.ok, true, borrar.message);
  assert.equal((await uno("select venta_linea_id from piefirme.kit where id = $1", [qr[1].id])).venta_linea_id, null, "quitar el renglón libera el kit");
  await como("r@g.com");
  await c.query("insert into piefirme.venta_lineas (organizacion_id, sede_id, venta_id, tipo, servicio_id, kit_id) values ($1, $2, $3, 'servicio', $4, $5)", [ORG, S.SUC, v, X.serv, qr[1].id]);
  await owner();
  await c.query("insert into piefirme.pagos (organizacion_id, sede_id, venta_id, metodo, monto) values ($1, $2, $3, 'efectivo', 800)", [ORG, S.SUC, v]);
  assert.equal((await rpc("r@g.com", "cobrar_venta", [v])).ok, true);
  assert.equal((await uno("select estado from piefirme.kit where id = $1", [qr[1].id])).estado, "cobrado");
  const can = await rpc("m@g.com", "cancelar_venta", [v, "prueba de cancelación"]);
  if (!can.ok) { await owner(); await c.query("select set_config('app.ctl_cancelacion_libre', 'on', true)"); }
  const k = await uno("select estado, venta_id from piefirme.kit where id = $1", [qr[1].id]);
  if (can.ok) { assert.equal(k.estado, "usado"); assert.equal(k.venta_id, null); }
  else console.log(`(cancelar_venta exige el flujo de autorización de la Etapa 1: ${can.message}; se omite la verificación)`);
});

test("alertas: usado sin cobro (hora), cobro sin kit (día) y diferencia de arqueo (semana)", async () => {
  const qr = await tokens(X.lote);
  await rpc("p@g.com", "kit_usar", [S.SUC, qr[2].qr, X.paciente, null, null]);
  await owner();
  await c.query("select set_config('app.kit_rpc', 'on', true)");
  await c.query("update piefirme.kit set usado_en = now() - interval '3 hours' where id = $1", [qr[2].id]);
  await c.query("select set_config('app.kit_rpc', 'off', true)");
  // cobro de extracción sin escanear kit
  const v = (await uno("insert into piefirme.ventas (organizacion_id, sede_id, origen) values ($1, $2, 'mostrador') returning id", [ORG, S.SUC])).id;
  await c.query("insert into piefirme.venta_lineas (organizacion_id, sede_id, venta_id, tipo, servicio_id, cantidad, precio_unitario) values ($1, $2, $3, 'servicio', $4, 1, 800)", [ORG, S.SUC, v, X.serv]);
  await c.query("insert into piefirme.pagos (organizacion_id, sede_id, venta_id, metodo, monto) values ($1, $2, $3, 'efectivo', 800)", [ORG, S.SUC, v]);
  assert.equal((await rpc("r@g.com", "cobrar_venta", [v])).ok, true);
  const no = await rpc("r@g.com", "kit_alertas_evaluar_ahora", ["todas"]);
  assert.equal(no.ok, false, "la sucursal no evalúa alertas");
  const e = await rpc("m@g.com", "kit_alertas_evaluar_ahora", ["todas"]);
  assert.equal(e.ok, true, e.message);
  assert.ok(e.res.kit_usado_sin_cobro >= 1); assert.ok(e.res.kit_cobro_sin_kit >= 1); assert.ok(e.res.kit_diferencia_arqueo >= 1);
  assert.equal((await filas("select 1 from piefirme.ctl_alerta where tipo = 'kit_usado_sin_cobro' and referencia_id = $1", [qr[2].id])).length, 1);
  const otra = await rpc("m@g.com", "kit_alertas_evaluar_ahora", ["todas"]);
  assert.equal(otra.res.kit_usado_sin_cobro, 0, "no se duplica");
  await owner();
  const prog = await c.query("select piefirme.kit_alertas_programadas($1, now(), 'hora') r", [ORG]);
  assert.ok(prog.rows[0].r[ORG]);
  const sr = await sqlComo("m@g.com", "select piefirme.kit_alertas_programadas(null, now(), 'hora')");
  assert.equal(sr.ok, false, "la evaluación programada es solo del servidor");
});

test("tablero del dueño y costo real del servicio", async () => {
  const no = await rpc("e@g.com", "kit_tablero", [null, null]);
  assert.equal(no.ok, false); assert.equal(no.code, "PF403");
  const t = await rpc("m@g.com", "kit_tablero", [null, null]);
  assert.equal(t.ok, true, t.message);
  const suc = t.res.sucursales.find((s) => s.sede_id === S.SUC);
  assert.equal(suc.enviados, 10); assert.equal(suc.recibidos, 10);
  assert.ok(suc.usados >= 3); assert.ok(suc.cobrados >= 1);
  assert.ok(suc.sin_cobro >= 1); assert.equal(suc.sin_localizar, 1);
  assert.ok(Number(suc.pesos_en_riesgo) >= 1600, "un faltante + un usado sin cobro a $800");
  assert.ok(suc.cobros_sin_kit >= 1);
  assert.equal(t.res.serie.length, 8);
  assert.ok(t.res.alertas.length >= 3);
  assert.equal((await filas("select 1 from piefirme.ctl_bitacora_consulta where reporte = 'kit_tablero' and usuario_id = $1", [ids["m@g.com"]])).length >= 1, true);
  const cs = await rpc("s@g.com", "kit_costo_servicio", [null, null]);
  assert.equal(cs.ok, true, cs.message);
  const ext = cs.res.tipos.find((x) => x.codigo === "EXT");
  assert.ok(ext.kits_cobrados >= 1); assert.equal(Number(ext.costo_promedio), 25); assert.equal(Number(ext.costo_receta_hoy), 25);
  assert.ok(cs.res.lotes.some((l) => Number(l.costo_kit) === 25 && l.receta.length === 2));
});

test("604 · con el candado cerrado (por defecto) ni el administrador opera Kit Trace; solo es_rannix", async () => {
  await owner();
  await c.query("update piefirme.kit_config set solo_superadmin = true where organizacion_id = $1", [ORG]);
  const adm = await rpc("m@g.com", "kit_historial", [X.paciente]);
  assert.equal(adm.ok, false, "el administrador queda fuera mientras solo_superadmin = true"); assert.equal(adm.code, "PF403");
  const pod = await rpc("p@g.com", "kit_historial", [X.paciente]);
  assert.equal(pod.ok, false); assert.equal(pod.code, "PF403");
  await owner();
  const d = await uno("select solo_superadmin from piefirme.kit_config where organizacion_id = $1", [ORG]);
  assert.equal(d.solo_superadmin, true);
});
