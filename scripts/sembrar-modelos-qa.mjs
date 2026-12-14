// Siembra de MODELOS DE EJEMPLO (gran producto con variantes color × talla) SOLO EN QA, para probar y grabar los videos.
//   node scripts/sembrar-modelos-qa.mjs            # crea los que falten (idempotente)
//   node scripts/sembrar-modelos-qa.mjs --quitar   # PAUSA los modelos de ejemplo (el kardex es inmutable: no se borran)
// Nunca va en migraciones ni se corre contra otro ambiente: usa el ambiente "qa" a la fuerza. Los modelos quedan marcados datos_prueba = true y se ven con la
// etiqueta «Prueba». Se actúa como la cuenta m@g.com (administrador) para que corran las mismas RPC y reglas que en la app.
import { ambiente, conectar, arg } from "./lib/env.mjs";

const cfg = ambiente("qa");
const c = await conectar(cfg);
const CENTENARIO = "5e000000-0000-0000-0000-000000000002";
const CHALCO = "5e000000-0000-0000-0000-000000000001";
const NOTA = "Modelo de EJEMPLO sembrado en QA para pruebas y videos (datos de prueba).";

const MODELOS = [
  { codigo: "CONFORT-100", nombre: "Zapato ortopédico Confort", marca: "Pie Firme Calzado", categoria: "Calzado ortopédico", precio_base: 1450, eje_color: true, eje_talla: true,
    colores: ["Negro", "Café", "Beige"], tallas: ["24", "25", "26", "27", "28"], propio: { "Negro|26": 1550 },
    stock: { "Negro|26": { [CENTENARIO]: 3, [CHALCO]: 7 }, "Negro|25": { [CENTENARIO]: 2, [CHALCO]: 4 }, "Negro|27": { [CENTENARIO]: 5 }, "Café|26": { [CHALCO]: 6 }, "Café|25": { [CENTENARIO]: 1, [CHALCO]: 2 }, "Beige|24": { [CENTENARIO]: 4 }, "Beige|27": { [CENTENARIO]: 2, [CHALCO]: 3 } } },
  { codigo: "PLANT-CONF", nombre: "Plantilla ortopédica de confort", marca: "Pie Firme", categoria: "Plantillas", precio_base: 380, eje_color: false, eje_talla: true,
    colores: [], tallas: ["23", "24", "25", "26", "27", "28", "29"],
    stock: { "|24": { [CENTENARIO]: 6, [CHALCO]: 4 }, "|25": { [CENTENARIO]: 8, [CHALCO]: 5 }, "|26": { [CENTENARIO]: 10, [CHALCO]: 6 }, "|27": { [CENTENARIO]: 4, [CHALCO]: 9 }, "|28": { [CHALCO]: 3 } } },
  { codigo: "MEDIA-COMP", nombre: "Media de compresión media", marca: "Pie Firme", categoria: "Medias de compresión", precio_base: 520, eje_color: true, eje_talla: true,
    colores: ["Beige", "Negro"], tallas: ["CH", "M", "G", "XG"],
    stock: { "Beige|M": { [CENTENARIO]: 6, [CHALCO]: 3 }, "Beige|G": { [CENTENARIO]: 4 }, "Negro|M": { [CENTENARIO]: 2, [CHALCO]: 5 }, "Negro|CH": { [CHALCO]: 4 }, "Negro|XG": { [CENTENARIO]: 1 } } },
];

const J = JSON.stringify;
const q = async (sql, p) => (await c.query(sql, p)).rows;
const adm = (await q("select id from auth.users where email = 'm@g.com'"))[0]?.id;
if (!adm) { console.error("Falta la cuenta m@g.com en QA (scripts/qa-usuarios-prueba.mjs)."); process.exit(1); }
const como = async () => { await c.query("select set_config('request.jwt.claims', $1, true)", [J({ sub: adm, role: "authenticated", email: "m@g.com" })]); await c.query("set local role authenticated"); };
const owner = async () => { await c.query("reset role"); await c.query("select set_config('request.jwt.claims', '', true)"); };

await c.query("begin");
try {
  if (arg("--quitar")) {   // el kardex es inmutable: los modelos de ejemplo no se borran, se PAUSAN (y con ellos sus variantes)
    await como();
    for (const m of await (async () => { await owner(); return q("select id, codigo from piefirme.producto_modelos where datos_prueba and estado = 'activo'"); })()) {
      await como(); await c.query("select piefirme.modelo_actualizar($1::uuid, '{\"estado\":\"pausado\"}'::jsonb)", [m.id]); console.log("- pausado", m.codigo);
    }
    await owner(); await c.query("commit"); await c.end(); process.exit(0);
  }
  for (const m of MODELOS) {
    await owner();
    if ((await q("select 1 from piefirme.producto_modelos where lower(codigo) = lower($1)", [m.codigo])).length) { console.log(`= ${m.codigo} ya existe`); continue; }
    await como();
    const combos = (m.eje_color ? m.colores : [null]).flatMap((color) => (m.eje_talla ? m.tallas : [null]).map((talla) => ({ color, talla, ...(m.propio?.[`${color ?? ""}|${talla ?? ""}`] ? { precio: m.propio[`${color ?? ""}|${talla ?? ""}`] } : {}) })));
    const r = (await c.query("select piefirme.modelo_crear($1::jsonb, $2::jsonb, 'interno') as r", [J({ codigo: m.codigo, nombre: m.nombre, marca: m.marca, categoria: m.categoria, descripcion: NOTA, precio_base: m.precio_base, eje_color: m.eje_color, eje_talla: m.eje_talla, datos_prueba: true }), J(combos)])).rows[0].r;
    await owner();
    const vars = await q("select id, color, talla from piefirme.productos where modelo_id = $1", [r.modelo_id]);
    const lineas = [];
    for (const v of vars) for (const sede of [CENTENARIO, CHALCO]) {
      const e = m.stock[`${v.color ?? ""}|${v.talla ?? ""}`]?.[sede];
      if (e != null) lineas.push({ producto_id: v.id, sede_id: sede, existencia: e, minimo: 2, maximo: 10, ubicacion: "Estante A-1" });
      else if (sede === CENTENARIO || sede === CHALCO) lineas.push({ producto_id: v.id, sede_id: sede, minimo: 1, maximo: 8 });
    }
    await como();
    const i = (await c.query("select piefirme.inventario_variantes_guardar($1::uuid, $2::jsonb) as r", [r.modelo_id, J(lineas)])).rows[0].r;
    console.log(`+ ${m.codigo}: ${r.variantes} variantes, ${i.renglones} renglones de inventario, ${i.movimientos} entradas de existencia`);
  }
  await owner(); await c.query("commit");
} catch (e) { await c.query("rollback").catch(() => {}); console.error("ERROR:", e.message); process.exitCode = 1; }
await c.end();
