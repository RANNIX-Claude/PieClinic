// Prueba de la galería de imágenes del producto (migración 340) contra QA, SIEMPRE con ROLLBACK:
// administración agrega principal y adicionales, cambia la principal, productos.imagen_path la sigue, borrar la principal pasa a la siguiente;
// recepción ve la galería pero no puede agregar ni cambiar.
//   node scripts/test-producto-imagenes-qa.mjs
import { ambiente, conectar } from "./lib/env.mjs";
const ORG = "00000000-0000-0000-0000-00000000c0de";
const c = await conectar(ambiente("qa"));
let fallas = 0;
const ok = (cond, msg) => { console.log(`${cond ? "✓" : "✗"} ${msg}`); if (!cond) fallas++; };
const como = async (rol) => c.query(`set local role postgres; select set_config('request.jwt.claims', json_build_object('sub', (select id::text from piefirme.perfiles where rol = '${rol}' and activo and organizacion_id = '${ORG}' order by created_at limit 1), 'role', 'authenticated')::text, true); set local role authenticated;`);
try {
  await c.query("begin");
  await como("administrador");
  const { rows: [p] } = await c.query(`select id from piefirme.productos where organizacion_id = '${ORG}' and not exists (select 1 from piefirme.producto_imagenes i where i.producto_id = productos.id) limit 1`);
  const ins = async (path, orden, principal) => (await c.query(`insert into piefirme.producto_imagenes (organizacion_id, producto_id, path, orden, principal) values ($1,$2,$3,$4,$5) returning id`, [ORG, p.id, path, orden, principal])).rows[0].id;
  const imagenPath = async () => (await c.query("select imagen_path from piefirme.productos where id = $1", [p.id])).rows[0].imagen_path;
  const a = await ins(`${ORG}/productos/${p.id}/a.jpg`, 0, true);
  const b = await ins(`${ORG}/productos/${p.id}/b.jpg`, 1, false);
  await ins(`${ORG}/productos/${p.id}/c.jpg`, 2, false);
  ok((await imagenPath()).endsWith("/a.jpg"), "la principal queda en productos.imagen_path");
  await c.query("select piefirme.producto_imagen_principal($1)", [b]);
  const { rows: pr } = await c.query("select path from piefirme.producto_imagenes where producto_id = $1 and principal", [p.id]);
  ok(pr.length === 1 && pr[0].path.endsWith("/b.jpg"), "cambiar la principal deja una sola principal");
  ok((await imagenPath()).endsWith("/b.jpg"), "imagen_path sigue a la nueva principal");
  await c.query("delete from piefirme.producto_imagenes where id = $1", [b]);
  ok((await imagenPath()).endsWith("/a.jpg"), "al borrar la principal, imagen_path pasa a la primera en orden");
  await c.query("savepoint s1");
  try { await ins(`${ORG}/productos/${p.id}/a.jpg`, 5, false); ok(false, "no permite la misma imagen dos veces"); } catch { ok(true, "no permite la misma imagen dos veces"); await c.query("rollback to savepoint s1"); }
  await c.query("reset role");
  await como("recepcion");
  const { rows: vis } = await c.query("select count(*)::int n from piefirme.producto_imagenes where producto_id = $1", [p.id]);
  ok(vis[0].n === 2, "recepción ve la galería");
  await c.query("savepoint s2");
  try { await ins(`${ORG}/productos/${p.id}/x.jpg`, 9, false); ok(false, "recepción no puede agregar imágenes"); } catch { ok(true, "recepción no puede agregar imágenes"); await c.query("rollback to savepoint s2"); }
  await c.query("savepoint s3");
  try { await c.query("select piefirme.producto_imagen_principal($1)", [a]); ok(false, "recepción no puede cambiar la principal"); } catch { ok(true, "recepción no puede cambiar la principal"); await c.query("rollback to savepoint s3"); }
  const { rows: [bf] } = await c.query(`select count(*)::int n from piefirme.productos p where p.imagen_path is not null and not exists (select 1 from piefirme.producto_imagenes i where i.producto_id = p.id and i.path = p.imagen_path)`);
  ok(bf.n === 0, "toda foto que ya tenía el catálogo está en la galería");
} finally {
  await c.query("rollback").catch(() => {});
  await c.end();
}
console.log(fallas ? `${fallas} falla(s)` : "Todo bien (sin cambios en QA: ROLLBACK)");
process.exit(fallas ? 1 : 0);
