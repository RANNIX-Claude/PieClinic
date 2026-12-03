// Enriquece el catálogo con las listas del proveedor (cat_productos_00X_*.xlsx: LINEA, Modelo, Talla, Descripción, Código, PRECIO):
// liga cada producto (por código de barras; si no, por SKU) al proveedor indicado en proveedor_productos con sku_proveedor = código de barras,
// completa modelo, talla y color cuando están vacíos (color sacado de la descripción) y reporta lo que no existe en el catálogo y las diferencias de precio.
// No crea productos ni cambia precios. Una sola sentencia SQL (sirve igual por conexión directa a QA o por la API en desarrollo).
//   node scripts/enlazar-proveedor-catalogo.mjs <qa|dev> "<proveedor>" <archivo.xlsx>... [--aplicar]
import fs from "fs"; import path from "path"; import { createRequire } from "module";
import { ambiente, conectar, arg, posicionales, ROOT } from "./lib/env.mjs";
import { conectarApi } from "./lib/api-pg.mjs";
import { colorDeDescripcion } from "../src/lib/plataforma/listaCodigos.js";
const X = createRequire(import.meta.url)("xlsx");
const [amb, proveedor, ...archivos] = posicionales();
if (!["qa", "dev"].includes(amb) || !proveedor || !archivos.length) { console.error('uso: node scripts/enlazar-proveedor-catalogo.mjs <qa|dev> "<proveedor>" <archivo.xlsx>... [--aplicar]'); process.exit(2); }

const COL_CODIGO = { BEI: "Beige", NEG: "Negro", SAH: "Sahara", BLA: "Blanco", FUC: "Fucsia", AZU: "Azul" };
const t = (v) => (v == null ? "" : String(v).trim().replace(/\s+/g, " "));
const filas = new Map();   // código de barras → fila
for (const a of archivos) {
  const r = X.utils.sheet_to_json(X.readFile(a).Sheets[X.readFile(a).SheetNames[0]], { header: 1, defval: "" });
  const iEnc = r.findIndex((x) => x.some((v) => /^c[oó]digo$/i.test(t(v))));
  const enc = r[iEnc].map((v) => t(v).toLowerCase());
  const col = (re) => enc.findIndex((h) => re.test(h));
  const c = { codigo: col(/^c[oó]digo$/), modelo: col(/^modelo( tynor)?$/), talla: col(/^talla$/), desc: col(/^descripci[oó]n$/), precio: col(/^precio$/), linea: col(/^linea$/) };
  const medi = enc.includes("modelo tynor");
  for (const x of r.slice(iEnc + 1)) {
    const codigo = t(x[c.codigo]); if (!/^\d{8,14}$/.test(codigo)) continue;
    const desc = t(x[c.desc]); let modelo = t(x[c.modelo]), talla = t(x[c.talla]), color = colorDeDescripcion(desc), sku;
    if (medi) { const m = modelo.match(/^(.+?)-([A-Za-z]+)-([A-Za-z0-9]+)$/); sku = modelo; if (m) { modelo = m[1]; color = COL_CODIGO[m[2].toUpperCase()] ?? color; } }
    else sku = `${modelo.replace(/\s+/g, "")}-${talla.replace(/\s+/g, "")}`;
    if (!filas.has(codigo)) filas.set(codigo, { codigo, sku, modelo, talla, color, precio: Number(x[c.precio]) || null, archivo: path.basename(a) });
  }
}
const datos = [...filas.values()];
const json = JSON.stringify(datos).replace(/'/g, "''");
const S = "piefirme";
const sql = `with d as (select * from jsonb_to_recordset('${json}'::jsonb) as x(codigo text, sku text, modelo text, talla text, color text, precio numeric, archivo text)),
 pv as (select id, organizacion_id from ${S}.proveedores where lower(nombre) = lower('${proveedor.replace(/'/g, "''")}') limit 1),
 m as (select d.*, coalesce(p1.id, p2.id) producto_id, coalesce(p1.organizacion_id, p2.organizacion_id) org
         from d left join ${S}.productos p1 on p1.codigo_barras = d.codigo
                left join ${S}.productos p2 on p1.id is null and p2.sku = d.sku),
 upd as (update ${S}.productos p set modelo = coalesce(p.modelo, m.modelo), talla = coalesce(p.talla, m.talla), color = coalesce(p.color, m.color),
                codigo_barras = coalesce(p.codigo_barras, m.codigo)
           from m where p.id = m.producto_id and (p.modelo is null or p.talla is null or (p.color is null and m.color is not null)
                or (p.codigo_barras is null and not exists (select 1 from ${S}.productos q where q.codigo_barras = m.codigo)))
         returning p.id, (p.color is not null) con_color),
 ins as (insert into ${S}.proveedor_productos (organizacion_id, proveedor_id, producto_id, sku_proveedor)
           select m.org, pv.id, m.producto_id, m.codigo from m cross join pv where m.producto_id is not null and m.org = pv.organizacion_id
           on conflict do nothing returning id),
 pre as (select distinct on (pr.producto_id) pr.producto_id, pr.precio from ${S}.precios pr join m on m.producto_id = pr.producto_id order by pr.producto_id, pr.vigente_desde desc)
select (select count(*) from pv) proveedor_encontrado, (select count(*) from d) renglones, (select count(*) from m where producto_id is not null) en_catalogo,
       (select count(*) from ins) ligados, (select count(*) from upd) enriquecidos,
       (select coalesce(jsonb_agg(jsonb_build_object('codigo', codigo, 'sku', sku, 'archivo', archivo)), '[]') from m where producto_id is null) no_existen,
       (select coalesce(jsonb_agg(jsonb_build_object('sku', m.sku, 'lista', m.precio, 'catalogo', pre.precio)), '[]') from m join pre using (producto_id) where m.precio is not null and m.precio <> pre.precio) precio_distinto`;

const c = amb === "dev" ? await conectarApi() : await conectar(ambiente("qa"));
if (amb === "dev" && !arg("--aplicar")) { console.error("dev (API) no admite corrida en seco: use --aplicar"); process.exit(2); }
try {
  await c.query("begin");
  const { rows: [r] } = await c.query(sql);
  if (!Number(r.proveedor_encontrado)) throw new Error(`no existe el proveedor «${proveedor}»`);
  console.log(`renglones: ${r.renglones} · en catálogo: ${r.en_catalogo} · ligados a «${proveedor}»: ${r.ligados} · enriquecidos (modelo/talla/color/código): ${r.enriquecidos}`);
  const ne = typeof r.no_existen === "string" ? JSON.parse(r.no_existen) : r.no_existen, pd = typeof r.precio_distinto === "string" ? JSON.parse(r.precio_distinto) : r.precio_distinto;
  console.log(`no existen en el catálogo: ${ne.length}${ne.length ? " → " + ne.slice(0, 10).map((x) => x.sku).join(", ") : ""}`);
  console.log(`precio de la lista distinto al del catálogo: ${pd.length}${pd.length ? " → " + pd.slice(0, 10).map((x) => `${x.sku} ${x.catalogo}→${x.lista}`).join(", ") : ""}`);
  fs.writeFileSync(path.join(ROOT, "datos", "tynor", `enlace_${amb}.json`), JSON.stringify({ no_existen: ne, precio_distinto: pd }, null, 1));
  if (arg("--aplicar")) { await c.query("commit"); console.log("COMMIT"); } else { await c.query("rollback"); console.log("ROLLBACK (corrida en seco)"); }
} catch (e) { await c.query("rollback").catch(() => {}); console.error("ERROR:", e.message); process.exit(1); }
finally { await c.end(); }
