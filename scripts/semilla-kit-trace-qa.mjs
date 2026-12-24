// Semilla de KIT TRACE para QA (migraciones 600–603). IDEMPOTENTE: si el tipo de kit «EXT» ya existe no hace nada.
//   node scripts/semilla-kit-trace-qa.mjs [--ambiente=qa]       (solo QA; desarrollo y producción se rechazan)
// Deja listo para probar en el navegador: insumos clínicos de ejemplo con existencia en Centenario, la receta (consumo esperado) de «Extracción de uña» y «Quiropodia»,
// y dos tipos de kit (EXT, QRP). Las recetas, costos y precios son VALORES DE EJEMPLO: «decidido por defecto, revisable» (REGLAS_NEGOCIO.md · Kit Trace).
// Los tipos y recetas pasan por las RPC reales (como m@g.com, clave 123456 de scripts/qa-usuarios-prueba.mjs); la existencia entra como compra en el kardex.
import { ambiente, conectar } from "./lib/env.mjs";

const amb = (process.argv.find((a) => a.startsWith("--ambiente=")) ?? "--ambiente=qa").split("=")[1];
if (amb !== "qa") { console.error("La semilla de Kit Trace solo corre en QA."); process.exit(3); }
const ORG = "00000000-0000-0000-0000-00000000c0de";
const c = await conectar(ambiente("qa"));
const owner = async () => { await c.query("reset role"); await c.query("select set_config('request.jwt.claims', '', true)"); };
let admin;
async function comoAdmin() {
  await owner();
  await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: admin, role: "authenticated", email: "m@g.com" })]);
  await c.query("set local role authenticated");
}
const rpc = async (fn, args) => { await comoAdmin(); return (await c.query(`select piefirme.${fn}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as r`, args)).rows[0].r; };

try {
  await c.query("begin");
  admin = (await c.query("select id from piefirme.perfiles where email = 'm@g.com'")).rows[0]?.id;
  if (!admin) throw new Error("falta la cuenta m@g.com: corre scripts/qa-usuarios-prueba.mjs qa");
  if ((await c.query("select 1 from piefirme.kit_tipo where organizacion_id = $1 and codigo = 'EXT'", [ORG])).rowCount) { console.log("La semilla de Kit Trace ya existe (tipo EXT): nada que hacer."); await c.query("rollback"); process.exit(0); }
  const cen = (await c.query("select id from piefirme.sedes where organizacion_id = $1 and (nombre ilike '%centenario%' or clave = '07') order by nombre limit 1", [ORG])).rows[0]?.id;
  if (!cen) throw new Error("no encuentro la sucursal Centenario en QA");
  const serv = async (nombre) => { const r = (await c.query("select id from piefirme.servicios where organizacion_id = $1 and nombre ilike $2 order by nombre limit 1", [ORG, nombre])).rows[0]; if (!r) throw new Error(`falta el servicio «${nombre}»`); return r.id; };
  const ext = await serv("Extracción de uña%"), qrp = await serv("Quiropodia%");
  const insumos = [["KT-GASA", "Gasa estéril (pieza)", 6, 400], ["KT-HOJA", "Hoja de bisturí", 8, 100], ["KT-CAMPO", "Campo desechable", 12, 100], ["KT-GUANTE", "Guantes de nitrilo (par)", 10, 100]];
  const p = {};
  await owner();
  for (const [sku, nombre, costo, existencia] of insumos) {
    p[sku] = (await c.query("insert into piefirme.productos (organizacion_id, sku, nombre, tipo) values ($1, $2, $3, 'insumo_clinico') on conflict do nothing returning id", [ORG, sku, nombre])).rows[0]?.id
      ?? (await c.query("select id from piefirme.productos where organizacion_id = $1 and sku = $2", [ORG, sku])).rows[0].id;
    await c.query("insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, costo_unitario, nota) values ($1, $2, $3, 'compra', $4, $5, 'Semilla Kit Trace (QA)')", [ORG, cen, p[sku], existencia, costo]);
  }
  const receta = async (servicio, lineas) => { for (const [sku, q] of lineas) { const r = await rpc("ctl_consumo_esperado_guardar", [servicio, p[sku], q, true]); if (r?.ok === false) throw new Error(JSON.stringify(r)); } };
  await receta(ext, [["KT-GASA", 4], ["KT-HOJA", 1], ["KT-CAMPO", 1], ["KT-GUANTE", 1]]);
  await receta(qrp, [["KT-GASA", 2], ["KT-HOJA", 1], ["KT-GUANTE", 1]]);
  await rpc("kit_tipo_guardar", [null, "EXT", "Kit extracción de uña", ext, 0, true, "Ejemplo — decidido por defecto, revisable"]);
  await rpc("kit_tipo_guardar", [null, "QRP", "Kit quiropodia", qrp, 0, true, "Ejemplo — decidido por defecto, revisable"]);
  await owner(); await c.query("commit");
  console.log("Semilla de Kit Trace lista en QA: insumos con existencia en Centenario, recetas de Extracción de uña y Quiropodia, tipos de kit EXT y QRP.");
} catch (e) { await c.query("rollback").catch(() => {}); console.error("Error:", e.message); process.exitCode = 1; }
finally { await c.end(); }
