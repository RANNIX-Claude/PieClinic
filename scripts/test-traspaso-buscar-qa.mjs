// Prueba de la RPC traspaso_buscar_articulos (migración 485) contra QA. Todo corre en UNA transacción que se deshace (no deja datos).
//   node scripts/test-traspaso-buscar-qa.mjs
// Comprueba: mínimo 2 caracteres, sin mayúsculas ni acentos, coincidencia parcial en código/modelo/nombre, varias palabras,
// solo existencia > 0 en la sucursal de origen, existencia y precio DE LA SUCURSAL (precio propio de sede gana al de lista),
// máximo de filas con total real, comodines escapados, y que un usuario sin acceso a la sede no recibe nada.
import { ambiente, conectar } from "./lib/env.mjs";

const c = await conectar(ambiente("qa"));
let ok = 0, mal = 0;
const prueba = (nombre, cond, extra = "") => { if (cond) { ok++; console.log(`  ✓ ${nombre}`); } else { mal++; console.log(`  ✗ ${nombre} ${extra}`); } };
const q = async (sql, args = []) => (await c.query(sql, args)).rows;
const ids = Object.fromEntries((await q("select email, id from piefirme.perfiles where email in ('m@g.com','p@g.com')")).map(r => [r.email, r.id]));

async function buscar(correo, sede, texto, limite = 20, explorar = false, desde = 0) {
  await c.query("savepoint sp");
  await c.query("select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)", [JSON.stringify({ sub: ids[correo], role: "authenticated", email: correo }), ids[correo]]);
  await c.query("set local role authenticated");
  try {
    const r = (await c.query("select piefirme.traspaso_buscar_articulos($1, $2, $3, $4, $5) as r", [sede, texto, limite, explorar, desde])).rows[0].r;
    await c.query("reset role"); await c.query("release savepoint sp");
    return r;
  } catch (e) { await c.query("rollback to savepoint sp"); await c.query("reset role"); return { error: e.message, total: 0, filas: [] }; }
}

await c.query("begin");
try {
  const [sede] = await q("select s.id, s.organizacion_id from piefirme.sedes s join piefirme.inventario_sede i on i.sede_id = s.id where i.existencia > 0 group by 1, 2 order by count(*) desc limit 1");
  const [sede2] = await q("select id from piefirme.sedes where organizacion_id = $1 and id <> $2 limit 1", [sede.organizacion_id, sede.id]);
  const con = await q(`select p.id, p.sku, p.nombre, i.existencia::float8 e from piefirme.inventario_sede i join piefirme.productos p on p.id = i.producto_id
                        where i.sede_id = $1 and i.existencia > 0 and p.estado <> 'pausado' and length(p.nombre) > 8 order by p.nombre limit 1`, [sede.id]);
  const p = con[0];
  const sin = (await q(`select p.id, p.nombre from piefirme.productos p left join piefirme.inventario_sede i on i.producto_id = p.id and i.sede_id = $1
                         where coalesce(i.existencia, 0) <= 0 and p.organizacion_id = $2 order by p.nombre limit 1`, [sede.id, sede.organizacion_id]))[0];

  console.log("Mínimo y formato");
  prueba("1 carácter no busca", (await buscar("m@g.com", sede.id, "a")).total === 0);
  prueba("vacío no busca", (await buscar("m@g.com", sede.id, "  ")).total === 0);
  const mitad = p.nombre.slice(2, 8);
  const r1 = await buscar("m@g.com", sede.id, mitad);
  prueba(`coincidencia parcial en cualquier parte del nombre («${mitad}»)`, r1.filas.some(f => f.producto_id === p.id), r1.error);
  prueba("sin distinguir mayúsculas", (await buscar("m@g.com", sede.id, mitad.toUpperCase())).filas.some(f => f.producto_id === p.id));
  const r3 = await buscar("m@g.com", sede.id, p.sku.toLowerCase());
  prueba("por código (SKU)", r3.filas.some(f => f.producto_id === p.id) && r3.filas[0].producto_id === p.id, "el SKU exacto debe ir primero");
  const conAcento = (await q(`select p.id, p.nombre from piefirme.inventario_sede i join piefirme.productos p on p.id = i.producto_id
                               where i.sede_id = $1 and i.existencia > 0 and p.nombre ~ '[áéíóúñÁÉÍÓÚÑ]' limit 1`, [sede.id]))[0];
  if (conAcento) {
    const sinAc = conAcento.nombre.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const w = sinAc.split(/\s+/).find(x => x.length >= 4 && /[a-z]/.test(x)) ?? sinAc.slice(0, 6);
    prueba(`sin acentos: «${w}» encuentra «${conAcento.nombre}»`, (await buscar("m@g.com", sede.id, w)).filas.some(f => f.producto_id === conAcento.id));
    prueba("con acentos en lo escrito también", (await buscar("m@g.com", sede.id, conAcento.nombre.slice(0, 10))).filas.some(f => f.producto_id === conAcento.id));
  } else console.log("  (sin productos con acento en esta sucursal: se omite la prueba de acentos)");
  const [w1, w2] = [p.nombre.split(/\s+/)[0], p.nombre.split(/\s+/).slice(-1)[0]];
  prueba("varias palabras: deben aparecer todas", (await buscar("m@g.com", sede.id, `${w2} ${w1}`)).filas.some(f => f.producto_id === p.id));
  prueba("palabra inexistente = 0 resultados", (await buscar("m@g.com", sede.id, `${w1} zzqxjk`)).total === 0);

  console.log("Explorar (caja vacía, 488)");
  const ex = await buscar("m@g.com", sede.id, "", 20, true);
  const [{ n: nTodos }] = await q("select count(*)::int n from piefirme.inventario_sede i join piefirme.productos p on p.id = i.producto_id where i.sede_id = $1 and i.existencia > 0 and p.estado <> 'pausado'", [sede.id]);
  prueba("explorar con texto vacío lista artículos con existencia", ex.filas.length > 0 && ex.filas.length <= 20, JSON.stringify(ex).slice(0, 80));
  prueba("explorar: el total es todo lo disponible en la sucursal", ex.total === nTodos, `${ex.total} vs ${nTodos}`);
  prueba("explorar: todos con existencia > 0 y con precio y unidad", ex.filas.every(f => f.existencia > 0 && f.unidad && "precio" in f));
  prueba("explorar con 1 carácter también explora", (await buscar("m@g.com", sede.id, "a", 20, true)).total === nTodos);
  prueba("sin explorar, vacío sigue sin devolver nada", (await buscar("m@g.com", sede.id, "", 20, false)).total === 0);
  prueba("explorar con texto de 2+ letras filtra igual que buscar", (await buscar("m@g.com", sede.id, mitad, 20, true)).total === r1.total);

  console.log("Paginación (recorrer todo)");
  { const vistos = []; let total = 0;
    for (let d = 0; d < 1000; d += 50) { const pg = await buscar("m@g.com", sede.id, "", 50, true, d); total = pg.total; vistos.push(...pg.filas.map(f => f.producto_id)); if (!pg.filas.length) break; }
    prueba("recorrer en páginas de 50 trae todo el catálogo disponible", vistos.length === nTodos && total === nTodos, `${vistos.length} vs ${nTodos}`);
    prueba("sin repetidos ni saltos entre páginas", new Set(vistos).size === vistos.length);
    prueba("tope por llamada de 100", (await buscar("m@g.com", sede.id, "", 500, true)).filas.length <= 100);
    prueba("desplazamiento mayor al total: sin filas, total real", (await buscar("m@g.com", sede.id, "", 50, true, nTodos + 10)).filas.length === 0);
  }

  console.log("Existencia de la sucursal");
  const rs = await buscar("m@g.com", sede.id, sin.nombre.slice(0, 12));
  prueba("un artículo sin existencia en el origen NO aparece", !rs.filas.some(f => f.producto_id === sin.id));
  prueba("existencia mostrada = la de la sucursal", r1.filas.find(f => f.producto_id === p.id)?.existencia === p.e);
  const todas = await buscar("m@g.com", sede.id, "e", 50);
  prueba("«e» (1 carácter) no devuelve nada", todas.total === 0);
  const amplia = await buscar("m@g.com", sede.id, "  ");
  prueba("espacios solos no devuelven nada", amplia.total === 0);
  const muchos = await buscar("m@g.com", sede.id, "pi", 20);
  prueba("máximo 20 filas y el total es el real", muchos.filas.length <= 20 && muchos.total >= muchos.filas.length, `total ${muchos.total}, filas ${muchos.filas.length}`);
  const [{ n }] = await q("select count(*)::int n from piefirme.inventario_sede i join piefirme.productos p on p.id = i.producto_id where i.sede_id = $1 and i.existencia > 0 and p.estado <> 'pausado' and piefirme.norm_busqueda(concat_ws(' ', p.sku, p.codigo_barras, p.clave_alterna, p.modelo, p.nombre)) like '%pi%'", [sede.id]);
  prueba("el total coincide con el conteo directo", muchos.total === n, `${muchos.total} vs ${n}`);
  prueba("todas las filas con existencia > 0", muchos.filas.every(f => f.existencia > 0));

  console.log("Precio de la sucursal");
  const [{ lista }] = await q("select piefirme.precio_vigente('producto', $1, null) lista", [p.id]);
  prueba("sin precio propio de sede = precio de lista", Number(r1.filas.find(f => f.producto_id === p.id)?.precio ?? null) === Number(lista ?? null));
  await c.query("select set_config('app.ignorar_cierre', 'on', true)").catch(() => {});
  await q(`insert into piefirme.precios (organizacion_id, item_tipo, producto_id, sede_id, vigente_desde, precio, motivo) values ($1, 'producto', $2, $3, current_date - 1, 1600, 'Prueba buscador')`, [sede.organizacion_id, p.id, sede.id]);
  const r4 = await buscar("m@g.com", sede.id, p.sku);
  prueba("precio propio de la sucursal = $1,600", Number(r4.filas.find(f => f.producto_id === p.id)?.precio) === 1600, JSON.stringify(r4.filas[0]));
  if (sede2) {
    const r5 = await buscar("m@g.com", sede2.id, p.sku);
    const f5 = r5.filas.find(f => f.producto_id === p.id);
    prueba("en otra sucursal NO se aplica ese precio", !f5 || Number(f5.precio) !== 1600);
  }

  console.log("Comodines y permisos");
  prueba("«%%» y «__» se buscan literales (no devuelven todo)", (await buscar("m@g.com", sede.id, "%%")).total < 5 && (await buscar("m@g.com", sede.id, "__")).total < 5);
  const ajena = (await q("select id from piefirme.sedes where organizacion_id <> $1 limit 1", [sede.organizacion_id]))[0];
  if (ajena) prueba("sede de otra organización: nada", (await buscar("m@g.com", ajena.id, "pi")).total === 0);
  const anon = await q("select has_function_privilege('anon', 'piefirme.traspaso_buscar_articulos(uuid,text,int,boolean,int)', 'execute') x");
  prueba("anon no puede ejecutarla", anon[0].x === false);
} catch (e) { mal++; console.log("  ✗ ERROR", e.message); }
await c.query("rollback"); await c.end();
console.log(`\n${ok} bien · ${mal} mal`);
process.exit(mal ? 1 : 0);
