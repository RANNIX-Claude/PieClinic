// Prueba del registro de jornada (migraciones 345 y 356) contra QA, SIEMPRE con ROLLBACK:
// el personal registra su entrada y salida con sus reglas; los dueños consultan y no registran; nadie ve ni escribe lo de otro.
//   node scripts/test-jornada-qa.mjs
import { ambiente, conectar } from "./lib/env.mjs";
const c = await conectar(ambiente("qa"));
let fallas = 0;
const ok = (cond, msg) => { console.log(`${cond ? "✓" : "✗"} ${msg}`); if (!cond) fallas++; };
const como = async (email) => { await c.query("reset role"); await c.query(`select set_config('request.jwt.claims', json_build_object('sub', (select id::text from piefirme.perfiles where email = '${email}'), 'role', 'authenticated')::text, true); set local role authenticated;`); };
const anon = async () => { await c.query("reset role"); await c.query(`select set_config('request.jwt.claims', '{"role":"anon"}', true); set local role anon;`); };
let n = 0;
const falla = async (sql, args, msg, patron) => {
  const sp = `s${++n}`; await c.query(`savepoint ${sp}`);
  try { await c.query(sql, args); ok(false, `${msg} (no falló)`); }
  catch (e) { ok(!patron || patron.test(e.message), `${msg} → «${e.message.slice(0, 70)}»`); await c.query(`rollback to savepoint ${sp}`); }
};
const jornada = async () => (await c.query("select piefirme.mi_jornada() j")).rows[0].j;
const registrar = async (op) => (await c.query("select piefirme.mi_jornada_registrar($1) j", [op])).rows[0].j;
try {
  await c.query("begin");
  // punto de partida limpio: sin marcajes de hoy para las cuentas de prueba (se revierte al final)
  await c.query(`delete from piefirme.checadas where fecha = (now() at time zone 'America/Mexico_City')::date and empleado_id in (select e.id from piefirme.empleados e join piefirme.perfiles p on p.id = e.perfil_id where p.email in ('r@g.com','p@g.com','r1@g.com'))`);

  for (const [email, rol] of [["r@g.com", "operario"], ["p@g.com", "podólogo"]]) {
    await como(email);
    let j = await jornada();
    ok(j.empleado === true && j.estado === "sin_entrada" && j.sede, `${rol}: empieza el día sin entrada, con su sucursal (${j.sede})`);
    await falla("select piefirme.mi_jornada_registrar('salida')", [], `${rol}: no hay salida sin entrada`, /primero registra/);
    await falla("select piefirme.mi_jornada_registrar('comida')", [], `${rol}: operación inválida se rechaza`, /inválida/);
    j = await registrar("entrada");
    ok(j.estado === "en_turno" && j.entrada && j.marcajes.length === 1 && j.marcajes[0].origen === "app", `${rol}: registra entrada y queda en turno (origen app)`);
    await falla("select piefirme.mi_jornada_registrar('entrada')", [], `${rol}: no hay doble entrada`, /ya registraste/);
    const { rows: [a] } = await c.query("select hora_entrada, hora_salida, estado from piefirme.prp_asistencia where fecha = $1", [j.fecha]);
    ok(a && a.hora_entrada && !a.hora_salida, `${rol}: la asistencia del día se consolida sola (estado ${a?.estado})`);
    const { rows: hoy1 } = await c.query("select situacion from piefirme.prp_jornada_hoy");
    ok(hoy1.length === 1 && hoy1[0].situacion === "en_turno", `${rol}: en el tablero de hoy solo se ve a sí mismo, en turno`);
    j = await registrar("salida");
    ok(j.estado === "cerrada" && j.salida, `${rol}: registra salida y la jornada queda cerrada`);
    await falla("select piefirme.mi_jornada_registrar('entrada')", [], `${rol}: no reabre una jornada cerrada`, /ya cerraste/);
    await falla("select piefirme.mi_jornada_registrar('salida')", [], `${rol}: no hay doble salida`, /primero registra/);
    await falla(`insert into piefirme.checadas (organizacion_id, sede_id, empleado_id, operacion, fecha_hora, origen) select organizacion_id, sede_id, id, 'entrada', now() - interval '3 hours', 'manual' from piefirme.empleados where perfil_id = auth.uid()`, [], `${rol}: no puede escribir checadas directo (hora a mano)`);
    const { rows: [aj] } = await c.query("select count(*)::int n from piefirme.checadas where empleado_id <> (select id from piefirme.empleados where perfil_id = auth.uid())");
    ok(aj.n === 0, `${rol}: no ve checadas de otras personas`);
  }

  // otro operario no ve lo de r@g.com
  await como("r1@g.com");
  const { rows: [ot] } = await c.query("select count(*)::int n from piefirme.checadas where fecha = (now() at time zone 'America/Mexico_City')::date");
  ok(ot.n === 0, "otro operario no ve los marcajes de hoy de sus compañeros");

  // dueños: consultan todo, no registran
  await como("m@g.com");
  const { rows: th } = await c.query("select nombre_completo, situacion, hora_entrada, hora_salida, sede_nombre from piefirme.prp_jornada_hoy");
  ok(th.length > 2, `dueño: ve a todo el personal activo en el tablero de hoy (${th.length} personas)`);
  ok(th.filter(x => x.situacion === "cerrada" && x.hora_entrada && x.hora_salida).length >= 2, "dueño: ve entrada y salida de quienes ya terminaron");
  ok(th.some(x => x.situacion === "sin_entrada"), "dueño: ve a quienes no han registrado entrada");
  ok(th.every(x => x.sede_nombre), "dueño: cada persona aparece con su sucursal");
  const { rows: [ck] } = await c.query("select count(*)::int n from piefirme.prp_checadas where origen = 'app' and fecha = (now() at time zone 'America/Mexico_City')::date");
  ok(ck.n === 4, `dueño: ve los 4 marcajes de hoy hechos desde la app (${ck.n})`);
  await como("du@g.com");
  const jd = await jornada();
  ok(jd.empleado === false, "dueño sin ficha de empleado: «Mi jornada» responde que no está ligado");
  await falla("select piefirme.mi_jornada_registrar('entrada')", [], "dueño sin ficha de empleado: no puede registrar", /no está ligado/);

  // sin sesión
  await anon();
  await falla("select piefirme.mi_jornada()", [], "anónimo no ejecuta mi_jornada", /permission denied/);
  await falla("select piefirme.mi_jornada_registrar('entrada')", [], "anónimo no ejecuta mi_jornada_registrar", /permission denied/);
  await falla("select * from piefirme.prp_jornada_hoy", [], "anónimo no lee el tablero de hoy", /permission denied/);
} catch (e) { ok(false, `error inesperado: ${e.message}`); }
finally { await c.query("rollback").catch(() => {}); await c.end(); }
console.log(fallas ? `${fallas} falla(s)` : "Todo bien (sin cambios en QA: ROLLBACK)");
process.exit(fallas ? 1 : 0);
