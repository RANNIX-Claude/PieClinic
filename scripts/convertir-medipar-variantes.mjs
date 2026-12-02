// Convierte los modelos MEDIPAR (origen 'catalogo_medipar') en variantes: una fila por talla, con modelo, talla y SKU modelo-talla.
//   node scripts/convertir-medipar-variantes.mjs qa [--aplicar]      (sin --aplicar: solo cuenta, con ROLLBACK)
// Se expande SOLO si la lista de tallas son tallas estándar (PE, IN, CH, CM, MED, MD, MG, GDE, GD, XG, XX) y hay 2 o más; lo demás (UNIVERSAL, INFANTIL,
// tablas con claves por talla, sin tallas) queda como una sola variante con el modelo y la talla puestos. Idempotente: no toca filas que ya tienen modelo.
import { ambiente, conectar, exigirConfirmacionProd, arg } from "./lib/env.mjs";
import { conectarApi } from "./lib/api-pg.mjs";
const amb = process.argv[2];
if (!amb) { console.error("uso: node scripts/convertir-medipar-variantes.mjs qa [--aplicar]"); process.exit(2); }
exigirConfirmacionProd(amb);
const ESTANDAR = new Set(["PE", "IN", "CH", "CM", "MED", "MD", "MG", "GDE", "GD", "XG", "XX"]);
if (amb === "dev" && !arg("--aplicar")) { console.error("dev (API) no admite corrida en seco: use --aplicar"); process.exit(2); }
const c = amb === "dev" ? await conectarApi() : await conectar(ambiente(amb));
const tallasDe = (pres) => {
  if (!pres || !/^Tallas:/i.test(pres) || /\(C:/.test(pres)) return { lista: [], tabla: /\(C:/.test(pres || "") };
  const txt = pres.replace(/^Tallas:\s*/i, "").split(" · ")[0];
  const toks = txt.split(/[,;]/).flatMap((t) => { t = t.trim().toUpperCase(); const p = t.split(/\s+/); return p.length > 1 && p.every((x) => ESTANDAR.has(x)) ? p : [t]; }).filter(Boolean);
  return { lista: [...new Set(toks)], tabla: false };
};
try {
  await c.query("begin");
  const { rows } = await c.query(`select * from piefirme.productos where origen = 'catalogo_medipar' and modelo is null order by sku`);
  let expandidos = 0, variantes = 0, simples = 0, choques = 0, pausados = 0;
  for (const p of rows) {
    const modelo = p.clave_alterna || p.sku;
    const { lista, tabla } = tallasDe(p.presentacion);
    const pres = (p.presentacion || "").split(" · ").filter((x) => !/^Tallas:/i.test(x)).join(" · ") || null;
    if (!tabla && lista.length >= 2 && lista.every((t) => ESTANDAR.has(t))) {
      const { rows: [prov] } = await c.query(`select proveedor_id from piefirme.proveedor_productos where producto_id = $1 limit 1`, [p.id]);
      for (const t of lista) {
        const sku = `${modelo}-${t}`;
        const r = await c.query(
          `insert into piefirme.productos (organizacion_id, sku, nombre, categoria, marca, presentacion, tipo, iva_tipo, estado, descripcion_web, origen, clave_alterna, imagen_path, modelo, talla)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) on conflict (organizacion_id, sku) do nothing returning id`,
          [p.organizacion_id, sku, p.nombre, p.categoria, p.marca, pres, p.tipo, p.iva_tipo, p.estado, p.descripcion_web, p.origen, modelo, p.imagen_path, modelo, t]);
        if (!r.rows[0]) { choques++; continue; }
        variantes++;
        if (prov) await c.query(`insert into piefirme.proveedor_productos (organizacion_id, proveedor_id, producto_id, sku_proveedor) values ($1,$2,$3,$4) on conflict do nothing`, [p.organizacion_id, prov.proveedor_id, r.rows[0].id, modelo]);
      }
      await c.query(`delete from piefirme.productos where id = $1`, [p.id]);   // el modelo original se sustituye por sus variantes
      expandidos++;
    } else {
      const talla0 = tabla ? null : (lista[0] || null), pres0 = tabla ? p.presentacion : pres
      await c.query("savepoint s");
      try { await c.query(`update piefirme.productos set modelo = $2, talla = $3, presentacion = $4 where id = $1`, [p.id, modelo, talla0, pres0]); simples++; }
      catch (e) {
        if (e.code !== "23505") throw e;
        await c.query("rollback to savepoint s");
        if (/pedi/i.test(p.categoria || "")) { await c.query(`update piefirme.productos set modelo = $2, talla = coalesce($3, 'INFANTIL'), presentacion = $4 where id = $1`, [p.id, modelo, talla0, pres0]); simples++; }
        else { await c.query(`update piefirme.productos set estado = 'pausado', modelo = $2, talla = $3, presentacion = $4 where id = $1`, [p.id, modelo, talla0, pres0]); pausados++; }
      }
    }
  }
  console.log(`modelos: ${rows.length} · expandidos: ${expandidos} (→ ${variantes} variantes) · quedan simples: ${simples} · choques de SKU: ${choques} · duplicados pausados: ${pausados}`);
  const [t] = (await c.query(`select count(*) total, count(*) filter (where modelo is not null) con_modelo, count(distinct modelo) modelos, count(*) filter (where talla is not null) con_talla from piefirme.productos where origen='catalogo_medipar'`)).rows;
  console.log("después:", JSON.stringify(t));
  if (arg("--aplicar")) { await c.query("commit"); console.log("COMMIT"); } else { await c.query("rollback"); console.log("ROLLBACK (corrida en seco)"); }
} catch (e) { await c.query("rollback").catch(() => {}); console.error("ERROR:", e.message, e.detail || ""); process.exit(1); }
finally { await c.end(); }
