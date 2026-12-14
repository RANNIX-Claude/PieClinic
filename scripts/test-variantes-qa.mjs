// Pruebas del GRAN PRODUCTO (modelo) con variantes color × talla contra la base QA.   node --test scripts/test-variantes-qa.mjs
// UNA transacción que SIEMPRE se deshace (no deja modelos, productos, precios ni movimientos): se siembra como dueño de la base y se actúa «como» cada cuenta
// de prueba (SET LOCAL ROLE authenticated + claims JWT), igual que scripts/test-pedidos-especiales-qa.mjs. NO correr dos suites a la vez (candados compartidos).
// Cubre: quién da de alta (administrador y supervisor sí; recepción, podología y anon no) · color × talla con SKU y código de barras propios · unicidad de variante,
// SKU y código · precio base heredado y precio propio · existencia por variante y sucursal (kardex) · consulta de la red · costos ocultos a recepción y podología.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { ambiente, conectar } from "./lib/env.mjs";

const cfg = ambiente("qa");
const c = await conectar(cfg);
const ids = {};
const CORREOS = ["m@g.com", "s@g.com", "p@g.com", "r@g.com"];
const SEDE1 = "5e000000-0000-0000-0000-000000000002";   // Centenario
const SEDE2 = "5e000000-0000-0000-0000-000000000001";   // Chalco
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
const rpc = async (correo, fn, args = []) => {
  await como(correo);
  const x = await intentar(`select piefirme.${fn}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as r`, args);
  await owner();
  return x.ok ? { ...x, res: x.rows[0].r } : x;
};
const uno = async (sql, params) => { await owner(); return (await c.query(sql, params)).rows[0]; };
const filas = async (sql, params) => { await owner(); return (await c.query(sql, params)).rows; };
const comoFilas = async (correo, sql, params) => { await como(correo); const x = await intentar(sql, params); await owner(); return x; };
const ok = (r, msg) => assert.equal(r.ok, true, `${msg ?? "debió funcionar"}: ${r.message}`);
const falla = (r, patron, code) => { assert.equal(r.ok, false, "debió rechazarse"); if (patron) assert.match(r.message, patron); if (code) assert.equal(r.code, code); };
const J = (x) => JSON.stringify(x);

const datos = (extra = {}) => ({ codigo: "TZ-ORT1", nombre: "Zapato ortopédico TZ", marca: "Marca TZ", categoria: "Calzado ortopédico (prueba)", precio_base: 1200, eje_color: true, eje_talla: true, ...extra });
const combos = (cols, tals) => cols.flatMap((color) => tals.map((talla) => ({ color, talla })));

before(async () => {
  await c.query("begin");
  const r = await c.query("select email, id from auth.users where email = any($1)", [CORREOS]);
  for (const x of r.rows) ids[x.email] = x.id;
  for (const e of CORREOS) assert.ok(ids[e], `falta la cuenta de prueba ${e} en QA`);
});
after(async () => { await owner(); await c.query("rollback"); await c.end(); });

let M;   // modelo de la prueba principal

test("recepción, podología y anon NO dan de alta; administrador y supervisor sí", async () => {
  for (const u of ["r@g.com", "p@g.com"]) falla(await rpc(u, "modelo_crear", [J(datos()), J(combos(["Negro"], ["26"]))]), /solo administración/, "42501");
  await owner(); await c.query("set local role anon");
  const x = await intentar("select piefirme.modelo_crear('{}'::jsonb, '[]'::jsonb)");
  await owner();
  falla(x, /permission denied/);
  const a = await rpc("m@g.com", "modelo_crear", [J(datos()), J(combos(["Negro", "Beige"], ["26", "27", "28"]))]);
  ok(a); M = a.res;
  assert.equal(M.variantes, 6); assert.match(M.folio, /^MOD-\d{6}$/);
  const s = await rpc("s@g.com", "modelo_crear", [J(datos({ codigo: "TZ-SUP1", nombre: "Plantilla supervisor", eje_color: false })), J(combos([null], ["CH", "M"]))]);
  ok(s); assert.equal(s.res.variantes, 2);
});

test("cada variante tiene SKU y código de barras propios, nombre armado y precio heredado", async () => {
  const v = await filas("select * from piefirme.productos where modelo_id = $1 order by color, talla", [M.modelo_id]);
  assert.equal(v.length, 6);
  assert.equal(new Set(v.map((x) => x.sku)).size, 6);
  assert.equal(new Set(v.map((x) => x.codigo_barras)).size, 6);
  assert.ok(v.every((x) => /^29\d{11}$/.test(x.codigo_barras)));
  assert.equal(v[0].sku, "TZORT1-BEI-26"); assert.equal(v[0].nombre, "Zapato ortopédico TZ · Beige · 26"); assert.equal(v[0].modelo, "TZ-ORT1");
  assert.ok(v.every((x) => x.precio_hereda && x.origen === "modelo"));
  const p = await filas("select precio from piefirme.precios where producto_id = any($1) and vigente_hasta is null", [v.map((x) => x.id)]);
  assert.equal(p.length, 6); assert.ok(p.every((x) => Number(x.precio) === 1200));
  // EAN-13 válido
  for (const x of v) { const d = x.codigo_barras.split("").map(Number); const s = d.slice(0, 12).reduce((a, k, i) => a + k * (i % 2 ? 3 : 1), 0); assert.equal((10 - (s % 10)) % 10, d[12]); }
});

test("unicidad: ID de modelo, variante, SKU y código de barras", async () => {
  falla(await rpc("m@g.com", "modelo_crear", [J(datos({ codigo: "tz-ort1" })), J(combos(["Negro"], ["26"]))]), /ya existe un modelo/, "PF409");
  falla(await rpc("m@g.com", "modelo_variantes_agregar", [M.modelo_id, J(combos(["Negro"], ["26"]))]), /ya existe en el modelo/, "PF409");
  falla(await rpc("m@g.com", "modelo_variantes_agregar", [M.modelo_id, J([{ color: "Azul", talla: "26", sku: "TZORT1-NEG-26" }])]), /SKU .* ya existe/, "PF409");
  const cb = (await uno("select codigo_barras from piefirme.productos where modelo_id = $1 limit 1", [M.modelo_id])).codigo_barras;
  falla(await rpc("m@g.com", "modelo_variantes_agregar", [M.modelo_id, J([{ color: "Azul", talla: "26", codigo_barras: cb }])]), /código de barras/, "PF409");
  falla(await rpc("m@g.com", "modelo_variantes_agregar", [M.modelo_id, J([{ color: "Azul", talla: "30" }, { color: "azul", talla: "30" }])]), /repetida/);
  // el índice único de la base también lo impide si alguien inserta directo
  await owner();
  const dup = await intentar("insert into piefirme.productos (organizacion_id, sku, nombre, modelo_id, color, talla) select organizacion_id, 'DUP-1', 'x', modelo_id, 'negro', '26' from piefirme.productos where modelo_id = $1 limit 1", [M.modelo_id]);
  falla(dup, /productos_variante_unica/);
  // falta eje
  falla(await rpc("m@g.com", "modelo_variantes_agregar", [M.modelo_id, J([{ color: "Azul" }])]), /falta la talla/);
  falla(await rpc("m@g.com", "modelo_crear", [J(datos({ codigo: "SIN-EJE", eje_color: false, eje_talla: false })), J([{}])]), /al menos un eje/);
});

test("agregar un color nuevo genera solo las combinaciones que faltan", async () => {
  const r = await rpc("m@g.com", "modelo_variantes_generar", [M.modelo_id, ["Negro", "Café"], ["26", "27", "28"], "interno"]);
  ok(r); assert.equal(r.res.creadas, 3); assert.equal(r.res.omitidas, 3);
  assert.equal((await uno("select count(*)::int n from piefirme.productos where modelo_id = $1", [M.modelo_id])).n, 9);
});

test("precio propio, herencia y cambio del precio base", async () => {
  const v = await uno("select id from piefirme.productos where modelo_id = $1 and color = 'Negro' and talla = '26'", [M.modelo_id]);
  // el precio se creó hoy: cambiarlo el mismo día se rechaza con mensaje claro (la versión anterior no se sobrescribe)
  falla(await rpc("m@g.com", "variante_guardar", [v.id, J({ precio: 1500 })]), /ya cambió de precio hoy/, "PF409");
  // una variante nueva con precio propio sí nace con él y no hereda
  const a = await rpc("m@g.com", "modelo_variantes_agregar", [M.modelo_id, J([{ color: "Rojo", talla: "26", precio: 1500 }]), "ninguno"]);
  ok(a);
  const r = await uno("select p.precio_hereda, p.codigo_barras, (select precio from piefirme.precios where producto_id = p.id and vigente_hasta is null) as precio from piefirme.productos p where sku = $1", [a.res.skus[0]]);
  assert.equal(r.precio_hereda, false); assert.equal(Number(r.precio), 1500); assert.equal(r.codigo_barras, null);
  // pausar y reactivar el modelo cascada a las variantes
  ok(await rpc("m@g.com", "modelo_actualizar", [M.modelo_id, J({ estado: "pausado" })]));
  assert.equal((await uno("select count(*)::int n from piefirme.productos where modelo_id = $1 and estado <> 'pausado'", [M.modelo_id])).n, 0);
  ok(await rpc("m@g.com", "modelo_actualizar", [M.modelo_id, J({ estado: "activo", nombre: "Zapato ortopédico TZ v2", marca: "Otra marca" })]));
  const x = await uno("select nombre, marca from piefirme.productos where sku = 'TZORT1-NEG-26'");
  assert.equal(x.nombre, "Zapato ortopédico TZ v2 · Negro · 26"); assert.equal(x.marca, "Otra marca");
  assert.equal((await uno("select modelo from piefirme.productos where sku = 'TZORT1-NEG-26'")).modelo, "TZ-ORT1");
});

test("inventario por sucursal de cada variante: existencia, mínimo, máximo y ubicación", async () => {
  const v = await filas("select id, sku from piefirme.productos where modelo_id = $1 and color = 'Negro' order by talla", [M.modelo_id]);
  const r = await rpc("m@g.com", "inventario_variantes_guardar", [M.modelo_id, J([
    { producto_id: v[0].id, sede_id: SEDE1, existencia: 3, minimo: 1, maximo: 8, ubicacion: "A-1" },
    { producto_id: v[0].id, sede_id: SEDE2, existencia: 7, minimo: 2 },
    { producto_id: v[1].id, sede_id: SEDE1, minimo: 1 }])]);
  ok(r); assert.equal(r.res.renglones, 3); assert.equal(r.res.movimientos, 2);
  const i = await filas("select sede_id, existencia, minimo, maximo, ubicacion from piefirme.inventario_sede where producto_id = $1 order by existencia", [v[0].id]);
  assert.deepEqual(i.map((x) => Number(x.existencia)), [3, 7]);
  assert.equal(i.find((x) => Number(x.existencia) === 3).ubicacion, "A-1"); assert.equal(Number(i.find((x) => Number(x.existencia) === 3).maximo), 8);
  const k = await filas("select tipo, cantidad, referencia_tipo, nota from piefirme.movimientos_inventario where producto_id = $1", [v[0].id]);
  assert.equal(k.length, 2); assert.ok(k.every((x) => x.tipo === "ajuste" && x.referencia_tipo === "alta_modelo"));
  // reglas
  falla(await rpc("m@g.com", "inventario_variantes_guardar", [M.modelo_id, J([{ producto_id: v[0].id, sede_id: SEDE1, existencia: -2 }])]), /negativa/);
  falla(await rpc("m@g.com", "inventario_variantes_guardar", [M.modelo_id, J([{ producto_id: v[0].id, sede_id: SEDE1, minimo: 5, maximo: 2 }])]), /máximo/);
  const otra = await uno("select id from piefirme.productos where modelo_id is null limit 1");
  falla(await rpc("m@g.com", "inventario_variantes_guardar", [M.modelo_id, J([{ producto_id: otra?.id ?? ids["m@g.com"], sede_id: SEDE1, existencia: 1 }])]), /no pertenece al modelo/, "PF404");
  falla(await rpc("r@g.com", "inventario_variantes_guardar", [M.modelo_id, J([{ producto_id: v[0].id, sede_id: SEDE1, existencia: 1 }])]), /solo administración/, "42501");
  // la existencia no se puede editar directo (el candado app.kardex dura toda la transacción de prueba: se apaga para probarlo)
  await owner(); await c.query("select set_config('app.kardex', 'off', true)");
  await como("m@g.com");
  falla(await intentar("update piefirme.inventario_sede set existencia = 99 where producto_id = $1", [v[0].id]));
  await owner();
});

test("una venta de la variante descuenta ESA variante en ESA sucursal; el traspaso y la compra también operan sobre la variante", async () => {
  const v = await filas("select id from piefirme.productos where modelo_id = $1 and color = 'Negro' order by talla", [M.modelo_id]);
  await owner();
  await c.query("insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, referencia_tipo, nota) select organizacion_id, $1, $2, 'venta', -2, 'venta', 'prueba' from piefirme.productos where id = $2", [SEDE2, v[0].id]);
  const e = await filas("select sede_id, existencia from piefirme.inventario_sede where producto_id = $1", [v[0].id]);
  assert.equal(Number(e.find((x) => x.sede_id === SEDE2).existencia), 5);
  assert.equal(Number(e.find((x) => x.sede_id === SEDE1).existencia), 3);
  assert.equal(Number((await uno("select coalesce(sum(existencia),0) t from piefirme.inventario_sede where producto_id = $1", [v[1].id])).t), 0);
  await c.query("insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, costo_unitario, referencia_tipo) select organizacion_id, $1, $2, 'compra', 4, 500, 'prueba' from piefirme.productos where id = $2", [SEDE1, v[1].id]);
  assert.equal(Number((await uno("select existencia from piefirme.inventario_sede where producto_id = $1 and sede_id = $2", [v[1].id, SEDE1])).existencia), 4);
});

test("consulta de la red: por modelo, SKU, código de barras y nombre; todas las variantes y sucursales", async () => {
  const sku = "TZORT1-NEG-26";
  const cb = (await uno("select codigo_barras from piefirme.productos where sku = $1", [sku])).codigo_barras;
  for (const t of ["TZ-ORT1", sku.toLowerCase(), cb, "zapato ortopédico tz negro", "tz-ort1"]) {
    const x = await comoFilas("r@g.com", "select * from piefirme.modelo_existencias($1)", [t]);
    ok(x, t);
    assert.ok(x.rows.length >= 10, `«${t}» debe traer todas las variantes del modelo (${x.rows.length})`);
    assert.ok(x.rows.every((f) => f.modelo_codigo === "TZ-ORT1"));
  }
  const r = (await comoFilas("r@g.com", "select * from piefirme.modelo_existencias('TZ-ORT1')")).rows;
  const neg26 = r.filter((f) => f.sku === sku);
  const tot = Object.fromEntries(neg26.map((f) => [f.sede_id, Number(f.existencia)]));
  assert.equal(tot[SEDE1], 3); assert.equal(tot[SEDE2], 5);
  assert.ok(!("costo_promedio" in r[0]), "la consulta de la red no expone costos");
  const sin = await comoFilas("p@g.com", "select * from piefirme.modelo_existencias('TZ-SUP1')");
  ok(sin); assert.ok(sin.rows.length >= 2);
});

test("costos: administrador y supervisor los ven; recepción y podología NUNCA", async () => {
  await owner();
  await c.query("update piefirme.productos set costo_promedio = 400 where modelo_id = $1", [M.modelo_id]);
  for (const [u, ve] of [["m@g.com", true], ["s@g.com", true], ["r@g.com", false], ["p@g.com", false]]) {
    const x = await comoFilas(u, "select costo_promedio, valor, precio_lista from piefirme.prp_modelo_existencias where modelo_id = $1 and sede_id is not null", [M.modelo_id]);
    ok(x, u); assert.ok(x.rows.length >= 1, `${u} ve filas (la podología solo las de su sucursal)`);
    for (const f of x.rows) { assert.equal(f.costo_promedio != null, ve, `${u} costo_promedio`); assert.equal(f.valor != null, ve, `${u} valor`); }
    const p = await comoFilas(u, "select costo_promedio from piefirme.prp_productos where modelo_id = $1", [M.modelo_id]);
    assert.ok(p.rows.every((f) => (f.costo_promedio != null) === ve), `${u} prp_productos`);
  }
  const rec = await comoFilas("r@g.com", "select precio_lista from piefirme.prp_modelo_existencias where modelo_id = $1 and sku = 'TZORT1-NEG-26'", [M.modelo_id]);
  assert.equal(Number(rec.rows[0].precio_lista), 1200);
});

test("RLS: recepción y podología leen modelos pero no escriben directo", async () => {
  for (const u of ["r@g.com", "p@g.com", "m@g.com"]) {
    ok(await comoFilas(u, "select id from piefirme.producto_modelos where id = $1", [M.modelo_id]));
    falla(await comoFilas(u, "update piefirme.producto_modelos set nombre = 'x' where id = $1", [M.modelo_id]).then((x) => (x.ok && x.rows.length === 0 ? { ok: false, message: "0 filas" } : x)));
    falla(await comoFilas(u, "insert into piefirme.producto_modelos (organizacion_id, codigo, nombre) select organizacion_id, 'HACK', 'x' from piefirme.producto_modelos limit 1"));
  }
});

test("un producto que nace con `modelo` en texto (compras, conteo, importaciones) se liga solo a su modelo", async () => {
  await owner();
  const org = (await uno("select organizacion_id o from piefirme.producto_modelos where id = $1", [M.modelo_id])).o;
  await c.query("insert into piefirme.productos (organizacion_id, sku, nombre, modelo, color, talla) values ($1, 'LEG-1', 'Legacy', 'TZ-LEG', 'Negro', 'M')", [org]);
  const x = await uno("select p.modelo_id, m.codigo, m.eje_color, m.eje_talla from piefirme.productos p join piefirme.producto_modelos m on m.id = p.modelo_id where p.sku = 'LEG-1'");
  assert.equal(x.codigo, "TZ-LEG"); assert.equal(x.eje_color, true); assert.equal(x.eje_talla, true);
  await c.query("insert into piefirme.productos (organizacion_id, sku, nombre, modelo) values ($1, 'LEG-2', 'Legacy 2', 'tz-leg')", [org]);
  assert.equal((await uno("select count(*)::int n from piefirme.producto_modelos where lower(codigo) = 'tz-leg'")).n, 1);
});

test("los productos existentes ya quedaron agrupados en su modelo (backfill) sin perder nada", async () => {
  const r = await uno("select count(*) filter (where modelo is not null and modelo_id is null)::int huerfanos, count(*) filter (where modelo_id is not null and modelo is null)::int sin_texto from piefirme.productos");
  assert.equal(r.huerfanos, 0); assert.equal(r.sin_texto, 0);
});
