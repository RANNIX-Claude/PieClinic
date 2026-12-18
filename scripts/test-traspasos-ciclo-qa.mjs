// Prueba del CICLO COMPLETO de traspasos contra QA (migraciones 364 y 380), con las sucursales «Pie Clinic …» que dejó la simulación de notas de venta.
//   node scripts/test-traspasos-ciclo-qa.mjs
// Todo corre en UNA transacción que se deshace al final (no deja datos). Para la prueba se ponen dos encargadas en sucursales de prueba
// (e@g.com en Patio, r1@g.com como encargada de Chalco) y una operaria de Chalco (r2@g.com); al deshacer vuelven a como estaban.
// Recorre: solicitar (operaria) → no se surte sin autorizar → autoriza la supervisora → la encargada que surte empaca (ajusta una partida)
// → envía con quién lo lleva → sale del inventario del origen → la que recibe palomea partida por partida (una llega incompleta, motivo obligatorio)
// → entra al destino lo recibido y queda la reclamación → se resuelve la diferencia («llegó después», «regresa al origen», «pérdida» solo propietario)
// → bitácora con cada paso. Más los permisos: quién no puede solicitar, autorizar, empacar ni recibir.
import { ambiente, conectar } from "./lib/env.mjs";

const ORG = "00000000-0000-0000-0000-00000000c0de";
const c = await conectar(ambiente("qa"));
let ok = 0, mal = 0;
const prueba = (nombre, cond, extra = "") => { if (cond) { ok++; console.log(`  ✓ ${nombre}`); } else { mal++; console.log(`  ✗ ${nombre} ${extra}`); } };
const q = async (sql, args = []) => (await c.query(sql, args)).rows;
const ids = Object.fromEntries((await q("select email, id from piefirme.perfiles where email in ('m@g.com','s@g.com','e@g.com','r1@g.com','r2@g.com','p@g.com')")).map(r => [r.email, r.id]));
const sede = Object.fromEntries((await q("select nombre, id from piefirme.sedes where organizacion_id = $1 and nombre like 'Pie Clinic %'", [ORG])).map(r => [r.nombre.replace("Pie Clinic ", ""), r.id]));

async function como(correo, fn, args) {
  await c.query("savepoint sp");
  await c.query("select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)", [JSON.stringify({ sub: ids[correo], role: "authenticated", email: correo }), ids[correo]]);
  await c.query("set local role authenticated");
  try {
    const r = (await c.query(`select piefirme.${fn}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as r`, args)).rows[0].r;
    await c.query("reset role"); await c.query("release savepoint sp");
    return { r };
  } catch (e) { await c.query("rollback to savepoint sp"); await c.query("reset role"); return { error: e.message }; }
}
const existencia = async (s, p) => Number((await q("select coalesce(sum(existencia), 0) e from piefirme.inventario_sede where sede_id = $1 and producto_id = $2", [s, p]))[0].e);

await c.query("begin");
try {
  // Escenario: encargadas y operaria de prueba
  await q("update piefirme.perfiles set rol = 'encargado', sedes = array[$1]::uuid[] where id = $2", [sede.Patio, ids["e@g.com"]]);
  await q("update piefirme.perfiles set rol = 'encargado', sedes = array[$1]::uuid[] where id = $2", [sede.Chalco, ids["r1@g.com"]]);
  await q("update piefirme.perfiles set rol = 'operario', sedes = array[$1]::uuid[] where id = $2", [sede.Chalco, ids["r2@g.com"]]);
  const prods = await q(`select i.producto_id id, p.nombre, i.existencia::float e from piefirme.inventario_sede i join piefirme.productos p on p.id = i.producto_id
    where i.sede_id = $1 and i.existencia >= 6 and p.tipo = 'venta' order by i.existencia desc limit 3`, [sede.Patio]);
  if (prods.length < 3) throw new Error("Patio no tiene existencia: corre antes scripts/simular-notas-venta-qa.mjs");
  const manana = (await q("select (current_date + 1)::text d"))[0].d;
  const lineas = prods.map((p, i) => ({ producto_id: p.id, cantidad: [4, 3, 2][i] }));
  const antesO = await Promise.all(prods.map(p => existencia(sede.Patio, p.id)));
  const antesD = await Promise.all(prods.map(p => existencia(sede.Chalco, p.id)));

  console.log("1. Solicitar");
  prueba("el operario no solicita para otra sucursal", !!(await como("r2@g.com", "traspaso_solicitar", [sede.Chalco, sede.Patio, manana, JSON.stringify(lineas), null])).error);
  prueba("no se pide para una fecha pasada", !!(await como("r2@g.com", "traspaso_solicitar", [sede.Patio, sede.Chalco, "2026-01-01", JSON.stringify(lineas), null])).error);
  const sol = await como("r2@g.com", "traspaso_solicitar", [sede.Patio, sede.Chalco, manana, JSON.stringify(lineas), "Resurtido: se vendió todo en la semana"]);
  prueba("la operaria de Chalco solicita a Patio", !sol.error, sol.error);
  const T = sol.r;
  prueba("nace «solicitado»", (await q("select estado from piefirme.traspasos where id = $1", [T]))[0]?.estado === "solicitado");

  console.log("2. Autorizar");
  prueba("no se empaca sin autorizar", /autorizada/.test((await como("e@g.com", "traspaso_atender", [T, null])).error ?? ""));
  prueba("la encargada no autoriza", !!(await como("r1@g.com", "traspaso_autorizar", [T, null])).error);
  const aut = await como("s@g.com", "traspaso_autorizar", [T, "Ok, Patio tiene de sobra"]);
  prueba("la supervisora autoriza", !aut.error, aut.error);

  console.log("3. Empacar (la sucursal que surte)");
  const tl = await q("select id, producto_id, cantidad_enviada::float cant from piefirme.traspaso_lineas where traspaso_id = $1 order by cantidad_enviada desc", [T]);
  prueba("la encargada de Chalco (la que recibe) no empaca", !!(await como("r1@g.com", "traspaso_atender", [T, null])).error);
  prueba("no se surte más de lo solicitado", !!(await como("e@g.com", "traspaso_atender", [T, JSON.stringify([{ linea_id: tl[0].id, cantidad: 99 }])])).error);
  const emp = await como("e@g.com", "traspaso_atender", [T, JSON.stringify([{ linea_id: tl[0].id, cantidad: 3 }])]);
  prueba("la encargada de Patio empaca (surte 3 de 4 en la primera partida)", !emp.error, emp.error);
  prueba("queda en «borrador» (empacado)", (await q("select estado from piefirme.traspasos where id = $1", [T]))[0].estado === "borrador");

  console.log("4. Enviar");
  const env = await como("e@g.com", "traspaso_enviar_con", [T, ids["s@g.com"], "Auto de la supervisora"]);
  prueba("se envía registrando quién lo lleva", !env.error, env.error);
  const t1 = (await q("select estado, responsable_envio_id from piefirme.traspasos where id = $1", [T]))[0];
  prueba("estado «enviado» y lo lleva la supervisora", t1.estado === "enviado" && t1.responsable_envio_id === ids["s@g.com"]);
  const env2 = await q("select producto_id, cantidad_enviada::float c from piefirme.traspaso_lineas where traspaso_id = $1", [T]);
  const salio = await Promise.all(prods.map(async (p, i) => antesO[i] - (await existencia(sede.Patio, p.id))));
  prueba("sale del inventario de Patio exactamente lo enviado", prods.every((p, i) => Math.abs(salio[i] - (env2.find(x => x.producto_id === p.id)?.c ?? 0)) < 1e-6), JSON.stringify(salio));

  console.log("5. Recibir partida por partida");
  const rl = await q("select id, cantidad_enviada::float c from piefirme.traspaso_lineas where traspaso_id = $1 order by cantidad_enviada desc", [T]);
  prueba("la operaria no recibe", !!(await como("r2@g.com", "traspaso_recibir", [T, JSON.stringify(rl.map(x => ({ linea_id: x.id, cantidad_recibida: x.c })))])).error);
  // 494: quien empacó o envió el traspaso no lo recibe, aunque sea administrador (con acceso a todas las sedes)
  await q("select set_config('app.c_rpc', 'on', true)");
  const enviadorOrig = (await q("select enviado_por from piefirme.traspasos where id = $1", [T]))[0].enviado_por;
  await q("update piefirme.traspasos set enviado_por = $1 where id = $2", [ids["m@g.com"], T]);
  await q("select set_config('app.c_rpc', 'off', true)");
  const propio = await como("m@g.com", "traspaso_recibir", [T, JSON.stringify(rl.map(x => ({ linea_id: x.id, cantidad_recibida: x.c })))]);
  prueba("quien envió (administrador) no recibe su propio traspaso", /no puede recibirlo/.test(propio.error ?? ""), propio.error);
  await q("select set_config('app.c_rpc', 'on', true)");
  await q("update piefirme.traspasos set enviado_por = $1 where id = $2", [enviadorOrig, T]);
  await q("select set_config('app.c_rpc', 'off', true)");
  prueba("no se recibe sin palomear todas las partidas", /faltan partidas/.test((await como("r1@g.com", "traspaso_recibir", [T, JSON.stringify([{ linea_id: rl[0].id, cantidad_recibida: rl[0].c }])])).error ?? ""));
  prueba("si llega menos, el motivo es obligatorio", /motivo/.test((await como("r1@g.com", "traspaso_recibir", [T, JSON.stringify(rl.map((x, i) => ({ linea_id: x.id, cantidad_recibida: i === 0 ? x.c - 2 : x.c })))])).error ?? ""));
  const rec = await como("r1@g.com", "traspaso_recibir", [T, JSON.stringify(rl.map((x, i) => ({ linea_id: x.id, cantidad_recibida: i === 0 ? x.c - 2 : x.c, motivo: i === 0 ? "Llegaron 2 piezas menos en la caja" : null })))]);
  prueba("la encargada de Chalco recibe con diferencia", !rec.error && rec.r === "recibido_con_diferencias", rec.error ?? rec.r);
  const entro = await Promise.all(prods.map(async (p, i) => (await existencia(sede.Chalco, p.id)) - antesD[i]));
  const totalEntro = entro.reduce((a, b) => a + b, 0), totalEnv = rl.reduce((a, x) => a + x.c, 0);
  prueba("entra a Chalco solo lo recibido (2 menos)", Math.abs(totalEntro - (totalEnv - 2)) < 1e-6, `${totalEntro} vs ${totalEnv - 2}`);
  prueba("queda la reclamación por las 2 piezas", Number((await q("select coalesce(sum(cantidad), 0) s from piefirme.mermas where traspaso_id = $1", [T]))[0].s) === 2);

  console.log("6. Resolver la diferencia");
  const L = rl[0].id;
  prueba("la encargada no puede asumir la pérdida", !!(await como("r1@g.com", "traspaso_resolver_diferencia", [L, "perdida", 1, "Se perdió"])).error);
  prueba("la nota es obligatoria", !!(await como("r1@g.com", "traspaso_resolver_diferencia", [L, "llego_despues", 1, ""])).error);
  const pDif = prods.find(p => p.id === (env2.find(x => x.c === rl[0].c)?.producto_id)) ?? prods[0];
  const dAntes = await existencia(sede.Chalco, pDif.id);
  const r1 = await como("r1@g.com", "traspaso_resolver_diferencia", [L, "llego_despues", 1, "Apareció una pieza en otra caja"]);
  prueba("«llegó después» (1 pieza) lo registra la encargada que recibe", !r1.error, r1.error);
  prueba("…y entra a Chalco", Math.abs((await existencia(sede.Chalco, pDif.id)) - dAntes - 1) < 1e-6);
  prueba("no se resuelve más de lo pendiente", !!(await como("m@g.com", "traspaso_resolver_diferencia", [L, "perdida", 5, "De más"])).error);
  const r2 = await como("m@g.com", "traspaso_resolver_diferencia", [L, "perdida", 1, "Se da por perdida"]);
  prueba("la pieza restante la da por perdida el propietario", !r2.error, r2.error);

  console.log("7. Bitácora y monitoreo");
  const pasos = (await q("select evento from piefirme.traspaso_eventos where traspaso_id = $1 order by created_at, id", [T])).map(e => e.evento);
  prueba("la bitácora tiene solicitado → autorizado → empacado → enviado → recibido → diferencia resuelta", ["solicitado", "autorizado", "empacado", "enviado", "recibido_con_diferencias", "diferencia_resuelta"].every(s => pasos.includes(s)), JSON.stringify(pasos));
  const vis = await como("p@g.com", "traspaso_autorizar", [T, null]);
  prueba("el podólogo no autoriza ni cambia el traspaso", !!vis.error);
} catch (e) {
  mal++; console.error("✗ error inesperado:", e.message);
} finally {
  await c.query("rollback");
  await c.end();
}
console.log(`\n${ok} pasaron, ${mal} fallaron (todo se deshizo)`);
process.exit(mal ? 1 : 0);
