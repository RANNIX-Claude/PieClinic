// Pruebas del ANTICIPO EN EL TICKET (migración 490) contra QA.   node --test scripts/test-anticipo-ticket-qa.mjs
// Todo corre en UNA transacción que SIEMPRE se deshace. NO correr en paralelo con otras suites.
import nodeTest, { before, after } from "node:test";
import assert from "node:assert/strict";
import { ambiente, conectar } from "./lib/env.mjs";

const cfg = ambiente("qa");
const ORG = "00000000-0000-0000-0000-00000000c0de";
const CHA = "5e000000-0000-0000-0000-000000000001";
const c = await conectar(cfg);
const ids = {}; let n = 0, venta, pac, srv;
const owner = async () => { await c.query("reset role"); await c.query("select set_config('request.jwt.claims', '', true)"); };
async function como(correo) { await owner(); await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: ids[correo], role: "authenticated", email: correo })]); await c.query("set local role authenticated"); }
async function intentar(sql, params = []) { const sp = `sp_${++n}`; await c.query(`savepoint ${sp}`); try { const r = await c.query(sql, params); await c.query(`release savepoint ${sp}`); return { ok: true, rows: r.rows }; } catch (e) { await c.query(`rollback to savepoint ${sp}`); return { ok: false, message: e.message }; } }
const anticipo = (correo, m, metodo = "efectivo", fecha = "2099-01-15") => como(correo).then(() => intentar("select piefirme.anticipo_dejar_en_ticket($1,$2,$3,$4::date,null,null) as r", [venta, m, metodo, fecha]));

before(async () => {
  await c.query("begin"); await c.query("set local lock_timeout = '10s'"); await c.query("set local statement_timeout = '30s'");
  for (const r of (await c.query("select email, id from piefirme.perfiles where email = any($1)", [["r@g.com", "p@g.com"]])).rows) ids[r.email] = r.id;
  pac = (await c.query("select id from piefirme.pacientes where organizacion_id = $1 limit 1", [ORG])).rows[0].id;
  srv = (await c.query("select id from piefirme.servicios where organizacion_id = $1 and estado = 'activo' limit 1", [ORG])).rows[0]?.id;
  await owner();
  await c.query("set local app.ignorar_cierre = 'on'").catch(() => {});
  venta = (await c.query("insert into piefirme.ventas (organizacion_id, sede_id, origen, estado, paciente_id, cajero_id) values ($1,$2,'mostrador','por_cobrar',$3,$4) returning id", [ORG, CHA, pac, ids["r@g.com"]])).rows[0].id;
  await c.query("insert into piefirme.venta_lineas (organizacion_id, sede_id, venta_id, orden, tipo, servicio_id, descripcion, cantidad, precio_unitario, tipo_precio, iva_tipo) values ($1,$2,$3,0,'servicio',$4,'Plantillas a medida',1,2000,'fijo','exento')", [ORG, CHA, venta, srv]).catch(async e => { throw e; });
  await c.query("update piefirme.ventas set estado = 'cuenta_abierta' where id = $1", [venta]);
  const t = await c.query("select id from piefirme.turnos_caja where sede_id = $1 and cajero_id = $2 and estado = 'abierto'", [CHA, ids["r@g.com"]]);
  if (!t.rowCount) await c.query("insert into piefirme.turnos_caja (organizacion_id, sede_id, cajero_id, caja, fondo_inicial) values ($1,$2,$3,'Caja T',0)", [ORG, CHA, ids["r@g.com"]]);
});
after(async () => { await owner(); await c.query("rollback"); await c.end(); });

nodeTest("el podólogo no cobra anticipos", async () => { const x = await anticipo("p@g.com", 1000); assert.equal(x.ok, false); });
nodeTest("anticipo de $1,000 sobre $2,000 deja $1,000 pendientes", async () => {
  const x = await anticipo("r@g.com", 1000); assert.ok(x.ok, x.message);
  const r = x.rows[0].r; assert.equal(Number(r.total), 2000); assert.equal(Number(r.abonado), 1000); assert.equal(Number(r.pendiente), 1000);
});
nodeTest("el anticipo queda en la vista de por cobrar y no se aplica a otras ventas", async () => {
  await owner();
  const v = (await c.query("select saldo, abonado, fecha_saldo::text as f from piefirme.prp_por_cobrar where venta_id = $1", [venta])).rows[0];
  assert.equal(Number(v.saldo), 1000); assert.equal(v.f, "2099-01-15");
  const a = (await c.query("select aplicable_en_caja from piefirme.prp_anticipos where venta_cuenta_id = $1", [venta])).rows[0];
  assert.equal(a.aplicable_en_caja, false);
});
nodeTest("el efectivo entra al corte como depósito", async () => {
  await owner(); const m = (await c.query("select sum(monto) s from piefirme.movimientos_caja where tipo = 'deposito' and concepto like 'Anticipo del ticket%'")).rows[0];
  assert.ok(Number(m.s) >= 1000);
});
nodeTest("no se acepta un anticipo que cubre todo, ni fecha pasada", async () => {
  assert.equal((await anticipo("r@g.com", 1000)).ok, false);
  assert.equal((await anticipo("r@g.com", 100, "efectivo", "2000-01-01")).ok, false);
});
