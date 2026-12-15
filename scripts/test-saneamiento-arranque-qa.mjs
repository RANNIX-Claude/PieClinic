// Pruebas de la migración 430 contra la base QA.   node --test scripts/test-saneamiento-arranque-qa.mjs
// UNA transacción que SIEMPRE se deshace: aplica la 430 dentro de ella (es idempotente), siembra sucursales, productos y turnos de prueba y actúa
// «como» cada cuenta (SET LOCAL ROLE authenticated + claims JWT), igual que test-pedidos-especiales-qa.mjs. No deja nada en QA.
// Cubre: fecha de arranque por sucursal y tickets históricos (caso del dueño: arranque 18-dic, nota del 10 no mueve existencias y sí es venta;
// nota del día del arranque o posterior sí mueve) · corte de caja sin históricos · cambio de fecha con tickets normales pide confirmación y deja
// bitácora · Caja no vende productos pendientes de precio · captura móvil sin precio = pendiente · códigos EAN-13/UPC-A · matriz por sucursal ·
// precio único (vista previa y aplicación) · fusión de duplicados.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
import { ambiente, conectar } from "./lib/env.mjs";

const ORG = "00000000-0000-0000-0000-00000000c0de";
const CORREOS = ["m@g.com", "r@g.com"];
const c = await conectar(ambiente("qa"));
const ids = {}, S = {}, T = {}, P = {};
let n = 0;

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
const ok = (r, m) => assert.equal(r.ok, true, `${m ?? "debió funcionar"}: ${r.message}`);
const falla = (r, patron) => { assert.equal(r.ok, false, "debió rechazarse"); if (patron) assert.match(r.message, patron); };

const nuevaSede = async (clave) => (await uno("insert into piefirme.sedes (organizacion_id, clave, nombre) values ($1, $2, $3) returning id", [ORG, clave, `Sucursal ${clave}`])).id;
const nuevoTurno = async (sede, correo) => (await uno("insert into piefirme.turnos_caja (organizacion_id, sede_id, caja, cajero_id, fondo_inicial) values ($1, $2, 'Caja 1', $3, 500) returning id", [ORG, sede, ids[correo]])).id;
async function nuevoProducto(nombre, precio, { barras } = {}) {
  const p = await uno("insert into piefirme.productos (organizacion_id, sku, nombre, tipo, codigo_barras, iva_tipo) values ($1, $2, $3, 'venta', $4, 'exento') returning id",
    [ORG, "T430-" + crypto.randomUUID().slice(0, 8), nombre, barras ?? null]);
  if (precio != null) await c.query("insert into piefirme.precios (organizacion_id, item_tipo, producto_id, vigente_desde, precio) values ($1, 'producto', $2, current_date - 30, $3)", [ORG, p.id, precio]);
  return p.id;
}
/** Ticket con una línea de producto, pagado en efectivo y cobrado, como r@g.com. fechaNota null = hoy. */
async function ticket(sede, producto, precio, fechaNota = null) {
  await como("r@g.com");
  const v = await intentar("insert into piefirme.ventas (organizacion_id, sede_id, origen, fecha_nota) values ($1, $2, 'mostrador', $3) returning id", [ORG, sede, fechaNota]);
  if (!v.ok) return v;
  const id = v.rows[0].id;
  const l = await intentar("insert into piefirme.venta_lineas (organizacion_id, sede_id, venta_id, tipo, producto_id, cantidad, precio_unitario) values ($1, $2, $3, 'producto', $4, 2, $5)", [ORG, sede, id, producto, precio]);
  if (!l.ok) return { ...l, id };
  const pg = await intentar("insert into piefirme.pagos (organizacion_id, sede_id, venta_id, metodo, monto) values ($1, $2, $3, 'efectivo', $4)", [ORG, sede, id, precio * 2]);
  if (!pg.ok) return { ...pg, id };
  const r = await rpc("r@g.com", "cobrar_venta", [id]);
  return r.ok ? { ok: true, id } : { ...r, id };
}
const hoy = async () => (await uno("select piefirme_app.hoy_org($1)::text as d", [ORG])).d;
const movs = async (venta) => Number((await uno("select count(*) n from piefirme.movimientos_inventario where referencia_tipo = 'venta' and referencia_id = $1", [venta])).n);
const venta = (id) => uno("select * from piefirme.ventas where id = $1", [id]);
const fijarArranque = (sede, fecha, confirmar = false) => rpc("m@g.com", "sede_fecha_arranque", [sede, fecha, confirmar]);

before(async () => {
  await c.query("begin");
  await c.query("set local statement_timeout = '10min'");
  await c.query(fs.readFileSync(new URL("../migraciones/430_saneamiento_precio_unico_arranque.sql", import.meta.url), "utf8"));
  // la 430 vuelve a crear invm_producto_nuevo con su firma de 15 parámetros; las posteriores que la redefinen se aplican encima (455 deja una sola)
  for (const m of ["454_producto_fusionar_corrige.sql", "455_invm_alta_busca_parecidos.sql", "456_invm_alta_simultanea_y_nombre.sql", "457_invm_alta_con_categoria.sql"]) await c.query(fs.readFileSync(new URL(`../migraciones/${m}`, import.meta.url), "utf8"));
  for (const r of (await c.query("select email, id from piefirme.perfiles where email = any($1)", [CORREOS])).rows) ids[r.email] = r.id;
  for (const e of CORREOS) assert.ok(ids[e], `falta la cuenta de prueba ${e}`);
  await c.query("update piefirme.perfiles set sedes = '{}' where id = any($1)", [[ids["m@g.com"], ids["r@g.com"]]]);
  for (const k of ["A", "B", "C"]) { S[k] = await nuevaSede("SN" + k); T[k] = await nuevoTurno(S[k], "r@g.com"); }
  P.faja = await nuevoProducto("Faja de prueba 430", 350, { barras: "036000291452" });
  P.sinPrecio = await nuevoProducto("Muñequera sin precio 430", null);
});
after(async () => { try { await c.query("rollback"); } finally { await c.end(); } });

test("códigos: EAN-13 y UPC-A con dígito de control; el UPC de 12 que perdió el 7 queda por confirmar", async () => {
  const r = await uno(`select piefirme_app.codigo_barras_estado('7501031311309', null) ean, piefirme_app.codigo_barras_estado('036000291452', null) upc,
    piefirme_app.codigo_barras_estado('036000291453', null) mal, piefirme_app.codigo_barras_estado('INT-000123', 'PROV-INT-000123') interno,
    piefirme_app.codigo_barras_estado('SC-675', null) sku, piefirme_app.texto_normalizado('Muñequera  ELÁSTICA / Wrist') norm`);
  assert.deepEqual(r, { ean: "valido", upc: "valido", mal: "por_confirmar", interno: "interno", sku: "sku", norm: "munequera elastica wrist" });
  const g = await uno("select nombre_normalizado, codigo_estado from piefirme.productos where id = $1", [P.faja]);
  assert.deepEqual(g, { nombre_normalizado: "faja de prueba 430", codigo_estado: "valido" });
});

test("caso del dueño: arranque 18-dic · nota del 10 = histórico (venta sí, existencias no) · sin arranque = como hoy", async () => {
  ok(await fijarArranque(S.A, "2026-12-18"));
  assert.equal((await uno("select fecha_arranque::text f from piefirme.sedes where id = $1", [S.A])).f, "2026-12-18");
  const t10 = await ticket(S.A, P.faja, 350, "2026-12-10");
  ok(t10, "ticket del 10");
  const v = await venta(t10.id);
  assert.equal(v.historica, true, "el del 10 es histórico");
  assert.equal(v.turno_id, T.A, "conserva el turno en que se capturó (el corte lo excluye)");
  assert.equal(await movs(t10.id), 0, "el histórico no mueve existencias");
  assert.equal((await uno("select (cobrada_en at time zone piefirme_app.zona_org($1))::date::text d from piefirme.ventas where id = $2", [ORG, t10.id])).d, "2026-12-10", "la venta queda con su fecha original");
  const ing = await filas("select fecha_pago::text f, importe from piefirme.ingresos where venta_id = $1 and not es_reembolso", [t10.id]);
  assert.ok(ing.length && ing.every(i => i.f === "2026-12-10"), "el ingreso (reporte de ventas) cae el día de la nota");
  const pv = await uno("select historica, fecha_nota::text from piefirme.prp_ventas where id = $1", [t10.id]);
  assert.deepEqual(pv, { historica: true, fecha_nota: "2026-12-10" }, "la vista de ventas lo marca como histórico");
  // sucursal SIN fecha de arranque: todo descuenta, igual que hoy
  const tb = await ticket(S.C, P.faja, 350, "2026-12-10");
  ok(tb); assert.equal((await venta(tb.id)).historica, false); assert.equal(await movs(tb.id), 1, "sin arranque, la nota también descuenta");
});

test("igual o posterior al arranque = operación normal: mueve existencias y entra al corte; el corte no incluye históricos", async () => {
  const h = await hoy();
  ok(await fijarArranque(S.B, h));   // arranque = hoy (el «20» del caso: un ticket del día del arranque o después)
  const tHoy = await ticket(S.B, P.faja, 350);
  ok(tHoy); const v = await venta(tHoy.id);
  assert.equal(v.historica, false); assert.equal(v.turno_id, T.B); assert.equal(await movs(tHoy.id), 1, "el normal sí descuenta");
  const tViejo = await ticket(S.B, P.faja, 350, "2026-12-01");
  ok(tViejo); assert.equal((await venta(tViejo.id)).historica, true);
  const futuro = await ticket(S.B, P.faja, 350, "2099-01-01");
  falla(futuro, /posterior a hoy/);
  await como("r@g.com");
  const corte = await intentar("select piefirme.cerrar_turno($1, $2, 'prueba 430') as id", [T.B, 500 + 700]);
  ok(corte, "cierre de turno");
  const k = await uno("select ventas_total, ventas_efectivo from piefirme.cortes_caja where id = $1", [corte.rows[0].id]);
  assert.equal(Number(k.ventas_total), 700, "el corte solo trae el ticket normal (el histórico del mismo turno no)");
  assert.equal(Number(k.ventas_efectivo), 700);
});

test("cambiar la fecha de arranque con tickets normales advierte, pide confirmación y deja bitácora; a mano no se puede", async () => {
  const r1 = await fijarArranque(S.B, "2026-12-20");
  ok(r1); assert.equal(r1.res.requiere_confirmacion, true); assert.ok(r1.res.tickets_normales >= 1);
  assert.notEqual((await uno("select fecha_arranque::text f from piefirme.sedes where id = $1", [S.B])).f, "2026-12-20", "sin confirmar no cambia");
  const r2 = await fijarArranque(S.B, "2026-12-20", true);
  ok(r2); assert.equal(r2.res.ok, true);
  const b = await uno("select usuario_id, detalle from piefirme.bitacora where entidad = 'sede_fecha_arranque' and entidad_id = $1 order by id desc limit 1", [String(S.B)]);
  assert.equal(b.usuario_id, ids["m@g.com"]); assert.equal(b.detalle.despues, "2026-12-20"); assert.equal(b.detalle.confirmado, true);
  await como("m@g.com");
  falla(await intentar("update piefirme.sedes set fecha_arranque = null where id = $1", [S.B]), /Configuración › Sucursales/);
  falla(await rpc("r@g.com", "sede_fecha_arranque", [S.B, null, true]), /Administración/);
});

test("Caja no vende un producto pendiente de precio; el ticket histórico sí lo registra (trae su precio de la nota)", async () => {
  ok(await fijarArranque(S.C, "2026-12-18", true));   // C ya tiene un ticket normal: se confirma
  const t = await ticket(S.C, P.sinPrecio, 120);   // hoy (13) < 18: histórico → se permite
  ok(t, "histórico con producto sin precio");
  ok(await fijarArranque(S.C, null, true));
  const t2 = await ticket(S.C, P.sinPrecio, 120);
  falla(t2, /precio_pendiente/);
  assert.equal((await uno("select piefirme_app.producto_precio_pendiente($1) p", [P.sinPrecio])).p, true);
  assert.equal((await uno("select piefirme_app.producto_precio_pendiente($1) p", [P.faja])).p, false);
});

test("captura móvil: producto nuevo SIN precio se guarda pendiente; con nombre original en inglés", async () => {
  await owner();
  await c.query("update piefirme.perfiles set inv_sede_id = $1, inv_captura_cerrada = false where id = $2", [S.A, ids["m@g.com"]]);
  await c.query("insert into piefirme.conteos_fisicos (organizacion_id, sede_id, responsable_id, estado, tipo) values ($1, $2, $3, 'borrador', 'inicial')", [ORG, S.A, ids["m@g.com"]]);
  const cod = "7" + String(Date.now()).slice(-11) + "0";
  const r = await rpc("m@g.com", "invm_producto_nuevo", [cod, "Muñequera", 3, null, null, "M", null, null, "WT-025", null, null, null, null,
    JSON.stringify([{ campo: "nombre_original", mensaje: "Nombre traducido del inglés", capturado: "Wrist Support" }]), "Adlon", true, "Ortopedia"]);   // true = «es otro producto» (456: en QA ya hay una muñequera talla MED)
  ok(r); assert.equal(r.res.precio_pendiente, true);
  const p = await uno("select estado, nombre_original, modelo from piefirme.productos where id = $1", [r.res.id]);
  assert.deepEqual(p, { estado: "provisional", nombre_original: "Wrist Support", modelo: "WT-025" });
  const k = await uno("select precio_observado, inconsistencias from piefirme.conteo_capturas where producto_id = $1", [r.res.id]);
  assert.equal(k.precio_observado, null);
  assert.ok(k.inconsistencias.some(i => i.campo === "precio_pendiente"), "queda marcado para revisión");
  assert.equal((await uno("select piefirme_app.producto_precio_pendiente($1) p", [r.res.id])).p, true);
  falla(await rpc("m@g.com", "invm_producto_nuevo", [cod + "1", "Otra", 1, 0, null, "M", null, null, null, null, null, null, null, null, null, false, "Ortopedia"]), /mayor que cero/);
  P.movil = r.res.id;
});

test("matriz por sucursal, precio único con vista previa y fusión de duplicados", async () => {
  // dos sucursales capturan el MISMO producto con precios distintos (error de captura)
  const conteo = async (sede) => (await uno("insert into piefirme.conteos_fisicos (organizacion_id, sede_id, responsable_id, estado, tipo) values ($1, $2, $3, 'borrador', 'inicial') returning id", [ORG, sede, ids["m@g.com"]])).id;
  const zona = async (sede, cid) => (await uno("insert into piefirme.conteo_zonas (organizacion_id, sede_id, conteo_id, nombre) values ($1, $2, $3, 'Z 430') returning id", [ORG, sede, cid])).id;
  const capturar = async (sede, cid, z, prod, cant, precio) => c.query("insert into piefirme.conteo_capturas (organizacion_id, sede_id, conteo_id, zona_id, producto_id, cantidad, metodo, precio_observado, foto_path) values ($1,$2,$3,$4,$5,$6,'manual',$7,$8)", [ORG, sede, cid, z, prod, cant, precio, `${ORG}/x/${crypto.randomUUID()}.jpg`]);
  const cB = await conteo(S.B), zB = await zona(S.B, cB), cC = await conteo(S.C), zC = await zona(S.C, cC);
  const prod = await nuevoProducto("Rodillera graduada 430", 400, { barras: "7501031311309" });
  await capturar(S.B, cB, zB, prod, 4, 400); await capturar(S.C, cC, zC, prod, 2, 450);
  const m = await rpc("m@g.com", "inv_matriz_productos", [false]);
  ok(m);
  const fila = m.res.find(x => x.id === prod);
  assert.ok(fila, "el producto aparece una sola vez");
  assert.equal(m.res.filter(x => x.codigo === "7501031311309").length, 1, "un renglón por código");
  assert.deepEqual(fila.sedes.map(s => Number(s.precio)).sort(), [400, 450]);
  falla(await rpc("r@g.com", "inv_matriz_productos", [false]), /Administración/);

  const prev = await rpc("m@g.com", "inv_precio_unico", [prod, 400, false]);
  ok(prev); assert.equal(prev.res.hojas, 1, "solo cambia la hoja de la sucursal con 450"); assert.equal(prev.res.catalogo, false);
  const ap = await rpc("m@g.com", "inv_precio_unico", [prod, 400, true]);
  ok(ap);
  const hojas = await filas("select precio_observado from piefirme.conteo_capturas where producto_id = $1", [prod]);
  assert.ok(hojas.every(h => Number(h.precio_observado) === 400), "todas las sucursales quedan con el mismo precio");
  assert.ok(await uno("select 1 x from piefirme.bitacora where entidad = 'precio_unico' and entidad_id = $1 and usuario_id = $2", [String(prod), ids["m@g.com"]]), "bitácora del precio único");

  // duplicado sin código: el mismo producto dado de alta dos veces con nombre distinto
  const d1 = await nuevoProducto("Plantilla GRUDUADO 430", null), d2 = await nuevoProducto("Plantilla graduada 430", 290);
  await capturar(S.B, cB, zB, d1, 5, 290); await capturar(S.C, cC, zC, d2, 3, 290);
  const f = await rpc("m@g.com", "producto_fusionar", [d2, d1]);
  ok(f, "fusión");
  const caps = await filas("select sede_id, cantidad from piefirme.conteo_capturas where producto_id = $1 order by cantidad", [d2]);
  assert.deepEqual(caps.map(x => Number(x.cantidad)), [3, 5], "conserva las existencias de cada sucursal");
  const abs = await uno("select estado, codigo_barras, provisional_nota from piefirme.productos where id = $1", [d1]);
  assert.equal(abs.estado, "pausado"); assert.match(abs.provisional_nota, /Fusionado en/);
  assert.ok(await uno("select 1 x from piefirme.bitacora where accion = 'fusionar' and entidad_id = $1", [String(d2)]), "bitácora de la fusión");
  falla(await rpc("m@g.com", "producto_fusionar", [d2, d1]), /ya está en pausa/);
  falla(await rpc("r@g.com", "producto_fusionar", [d2, prod]), /Administración/);
});
