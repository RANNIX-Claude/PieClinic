// Prueba de comportamiento (PGlite, sin tocar Supabase) de las migraciones 360-361: monedero del cliente y devoluciones desde el ticket.
//   node scripts/test-monedero-local.mjs
// Recorre: devolver al monedero (kardex + reembolso contable) → autorización por clave → efectivo (sale de caja) → tarjeta (pendiente) → pagar con monedero
// (parcial, sin pasar del saldo) → corte → devolver un ticket pagado con monedero → cancelar un ticket pagado con monedero → libro inmutable.
import fs from "fs";
import crypto from "crypto";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { ROOT } from "./lib/env.mjs";

const dir = path.join(ROOT, "migraciones");
const archivos = fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), instance_id uuid, aud text, role text, email text, encrypted_password text, email_confirmed_at timestamptz, confirmation_token text, recovery_token text, email_change_token_new text, email_change text, raw_app_meta_data jsonb, raw_user_meta_data jsonb, created_at timestamptz, updated_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon') $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean default false);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
  grant usage on schema public, auth, storage to anon, authenticated;
  create schema if not exists extensions;
  create function extensions.digest(text,text) returns bytea language sql as $$ select decode(md5($1),'hex') $$;
  create function extensions.digest(bytea,text) returns bytea language sql as $$ select decode(md5($1),'hex') $$;
`);
for (const f of archivos) { try { await db.exec(fs.readFileSync(path.join(dir, f), "utf8").replace(/create extension[^;]*;/gi, "")); } catch (e) { console.error("✗ migración", f, e.message); process.exit(1); } }

const ORG = "11111111-1111-1111-1111-111111111111", A = "aaaaaaaa-0000-0000-0000-00000000000a", B = "bbbbbbbb-0000-0000-0000-00000000000b";
const U = { admin: "00000000-0000-0000-0000-0000000000a1", op: "00000000-0000-0000-0000-0000000000c1", sup: "00000000-0000-0000-0000-0000000000d1", op2: "00000000-0000-0000-0000-0000000000c2" };
const C = "cccccccc-0000-0000-0000-00000000000c", PROD = "99999999-0000-0000-0000-000000000001";
await db.exec(`
  insert into auth.users (id, email) values ('${U.admin}', 'a@x'), ('${U.op}', 'o@x'), ('${U.sup}', 's@x'), ('${U.op2}', 'o2@x');
  insert into piefirme.organizaciones (id, nombre, estado) values ('${ORG}', 'Org', 'activa');
  insert into piefirme.sedes (id, organizacion_id, clave, nombre) values ('${A}', '${ORG}', 'A', 'Sede A'), ('${B}', '${ORG}', 'B', 'Sede B');
  insert into piefirme.perfiles (id, organizacion_id, rol, nombre, sedes) values ('${U.admin}', '${ORG}', 'administrador', 'Dueño', '{}'), ('${U.op}', '${ORG}', 'operario', 'Operario', '{}'),
    ('${U.sup}', '${ORG}', 'supervisor', 'Supervisor', '{}'), ('${U.op2}', '${ORG}', 'encargado', 'Encargado', '{}');
  insert into piefirme.pacientes (id, organizacion_id, sede_registro_id, nombre, tipo_registro, alta_rapida) values ('${C}', '${ORG}', '${A}', 'Cliente Prueba', 'cliente', true);
  insert into piefirme.productos (id, organizacion_id, sku, codigo_barras, nombre, categoria, tipo, iva_tipo, estado) values ('${PROD}', '${ORG}', 'SKU-1', '7501', 'Plantilla', 'Ortopedia', 'venta', 'exento', 'activo');
  insert into piefirme.precios (organizacion_id, item_tipo, producto_id, vigente_desde, precio, tipo_precio) values ('${ORG}', 'producto', '${PROD}', current_date - 30, 100, 'fijo');
  insert into piefirme.pins_personales (perfil_id, organizacion_id, pin_hash) values ('${U.admin}', '${ORG}', piefirme_app.hash_pin('${U.admin}', '1234')), ('${U.sup}', '${ORG}', piefirme_app.hash_pin('${U.sup}', '4321'));
`);

let fallos = 0;
const como = async (uid, sql) => { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ""}', false); ${uid ? "set role authenticated;" : ""}`); return db.query(sql); };
const ok = (c, m) => { console.log(`  ${c ? "✓" : "✗"} ${m}`); if (!c) fallos++; };
const falla = async (uid, sql, frag, m) => { try { await como(uid, sql); ok(false, `${m} (no falló)`); } catch (e) { ok(!frag || e.message.includes(frag), `${m} → ${e.message.slice(0, 90)}`); } };
const uno = async (sql) => { await db.exec("reset role;"); return (await db.query(sql)).rows[0]; };
const num = (x) => Number(x);
const dev = async (uid, venta, lineas, destino, motivo = "Producto defectuoso", aut = null, pin = null) =>
  (await como(uid, `select piefirme.devolver_ticket('${venta}', '${JSON.stringify(lineas)}'::jsonb, '${destino}', '${motivo}', ${aut ? `'${aut}'` : "null"}, ${pin ? `'${pin}'` : "null"}) as r`)).rows[0].r;

// un servicio de catálogo por cada precio distinto (el cajero no cambia precios de catálogo)
const servicios = {};
async function servicio(precio) {
  if (!servicios[precio]) {
    const id = crypto.randomUUID();
    await db.exec(`reset role; insert into piefirme.servicios (id, organizacion_id, codigo, nombre, tipo_precio, iva_tipo) values ('${id}', '${ORG}', 'S${precio}', 'Servicio ${precio}', 'fijo', 'exento');
      insert into piefirme.precios (organizacion_id, item_tipo, servicio_id, vigente_desde, precio, tipo_precio) values ('${ORG}', 'servicio', '${id}', current_date - 30, ${precio}, 'fijo');`);
    servicios[precio] = id;
  }
  return servicios[precio];
}
// ticket: líneas [{prod|serv, cant, precio}] y pagos [{metodo, monto}]; lo crea y cobra COMO `uid`
async function ticket(uid, sede, lineas, pagos, paciente = C) {
  const v = (await como(uid, `insert into piefirme.ventas (organizacion_id, sede_id, origen, paciente_id) values ('${ORG}', '${sede}', 'mostrador', ${paciente ? `'${paciente}'` : "null"}) returning id`)).rows[0].id;
  for (const l of lineas) {
    if (l.serv) l.servId = await servicio(l.precio);
    await como(uid, `insert into piefirme.venta_lineas (organizacion_id, sede_id, venta_id, tipo, producto_id, servicio_id, cantidad, precio_unitario) values ('${ORG}', '${sede}', '${v}', '${l.prod ? "producto" : "servicio"}', ${l.prod ? `'${PROD}'` : "null"}, ${l.serv ? `'${l.servId}'` : "null"}, ${l.cant}, 0)`);
  }
  for (const p of pagos) await como(uid, `insert into piefirme.pagos (organizacion_id, sede_id, venta_id, metodo, monto) values ('${ORG}', '${sede}', '${v}', '${p.metodo}', ${p.monto})`);
  return v;
}
const saldo = async () => num((await uno(`select piefirme.monedero_saldo('${C}') as s`)).s ?? 0);
const saldoTabla = async () => num((await uno(`select coalesce((select saldo from piefirme.monedero_saldos where paciente_id = '${C}'), 0) as s`)).s);

console.log("Preparación");
await como(U.admin, `insert into piefirme.turnos_caja (organizacion_id, sede_id, caja, cajero_id, fondo_inicial) values ('${ORG}', '${A}', 'Caja 1', '${U.admin}', 0)`);
const V1 = await ticket(U.admin, A, [{ prod: 1, cant: 3, precio: 100 }, { serv: 1, cant: 1, precio: 200 }], [{ metodo: "efectivo", monto: 500 }]);
await como(U.admin, `select piefirme.cobrar_venta('${V1}')`);
ok((await uno(`select estado from piefirme.ventas where id = '${V1}'`)).estado === "cobrada", "ticket de $500 cobrado en efectivo");
const L = (await db.query(`select id, tipo from piefirme.venta_lineas where venta_id = '${V1}'`)).rows;
const Lp = L.find((x) => x.tipo === "producto").id, Ls = L.find((x) => x.tipo === "servicio").id;

console.log("Monedero: el saldo no se toca por la API");
await falla(U.admin, `update piefirme.monedero_saldos set saldo = 999`, null, "UPDATE directo del saldo (administrador)");
await falla(U.admin, `insert into piefirme.monedero_saldos (organizacion_id, paciente_id, saldo) values ('${ORG}', '${C}', 500)`, null, "INSERT directo del saldo (administrador)");
await falla(U.admin, `select piefirme_app.monedero_mover('${ORG}', '${C}', '${A}', 'abono_devolucion', 50, null, null, null, null, 'x')`, null, "monedero_mover no es ejecutable desde la API");
await falla(U.op, `insert into piefirme.devoluciones_ticket (organizacion_id, sede_id, venta_id, destino, monto_total, monto_monedero, motivo) values ('${ORG}', '${A}', '${V1}', 'monedero', 10, 10, 'x')`, null, "INSERT directo de una devolución");

console.log("Devolver al monedero");
let r = await dev(U.admin, V1, [{ linea_id: Lp, cantidad: 1, reingresa: true }], "monedero");
ok(r.ok && num(r.monto_total) === 100 && num(r.monto_monedero) === 100 && num(r.saldo_monedero) === 100, "Administración devuelve 1 pieza ($100) al monedero");
ok((await saldo()) === 100 && (await saldoTabla()) === 100, "saldo del cliente = $100");
const mv = await uno(`select tipo, monto, saldo_despues, venta_id, autorizado_por, sede_id, created_by from piefirme.monedero_movimientos where paciente_id = '${C}'`);
ok(mv.tipo === "abono_devolucion" && num(mv.monto) === 100 && mv.venta_id === V1 && mv.autorizado_por === U.admin && mv.sede_id === A && mv.created_by === U.admin, "libro: abono, ticket de origen, autorizó, sucursal y usuario");
ok(num((await uno(`select count(*)::int n from piefirme.movimientos_inventario where tipo = 'devolucion_cliente' and referencia_tipo = 'devolucion_venta' and sede_id = '${A}' and cantidad = 1`)).n) === 1, "la pieza reingresó al inventario de la sucursal (kardex)");
ok((await uno(`select count(*)::int n from piefirme.ingresos where venta_id = '${V1}' and es_reembolso and forma_pago = 'monedero' and importe = 100`)).n === 1, "reembolso contable por $100 con forma de pago «monedero»");
ok((await uno(`select count(*)::int n from piefirme.movimientos_caja where tipo = 'devolucion'`)).n === 0, "al monedero NO sale dinero de caja");

console.log("Reglas de la devolución");
r = await dev(U.admin, V1, [{ linea_id: Lp, cantidad: 3, reingresa: false }], "monedero");
ok(r.ok === false && r.error === "excede", "no se devuelve más de lo vendido");
await falla(U.admin, `select piefirme.devolver_ticket('${V1}', '[{"linea_id":"${Lp}","cantidad":1}]'::jsonb, 'monedero', '  ', null, null)`, "motivo", "el motivo es obligatorio");
r = await dev(U.op, V1, [{ linea_id: Lp, cantidad: 1, reingresa: false }], "monedero");
ok(r.ok === false && r.error === "requiere_clave", "el operario sin clave no devuelve");
r = await dev(U.op, V1, [{ linea_id: Lp, cantidad: 1, reingresa: false }], "monedero", "x", U.admin, "9999");
ok(r.ok === false && r.error === "clave_incorrecta", "clave incorrecta no autoriza");
r = await dev(U.op, V1, [{ linea_id: Lp, cantidad: 1, reingresa: false }], "monedero", "Cliente se arrepintió", U.admin, "1234");
ok(r.ok === true && (await saldo()) === 200, "con la clave del dueño el operario devuelve ($200 de saldo)");
ok((await uno(`select autorizado_por, created_by from piefirme.monedero_movimientos where paciente_id = '${C}' order by created_at desc, id limit 1`)).autorizado_por === U.admin, "queda registrado quién autorizó");
r = await dev(U.op, V1, [{ linea_id: Ls, cantidad: 1, reingresa: false }], "efectivo", "Servicio no realizado", U.admin, "1234");
ok(r.ok === false && r.error === "sin_turno", "devolver en efectivo exige turno de caja abierto del que devuelve");
await como(U.op, `insert into piefirme.turnos_caja (organizacion_id, sede_id, caja, cajero_id, fondo_inicial) values ('${ORG}', '${A}', 'Caja 2', '${U.op}', 0)`);
r = await dev(U.sup, V1, [{ linea_id: Ls, cantidad: 1, reingresa: false }], "efectivo", "Servicio no realizado");
ok(r.ok === false && r.error === "requiere_clave", "supervisor sin tope fijado por los dueños necesita clave");
await db.exec(`reset role; update piefirme.organizaciones set parametros = coalesce(parametros, '{}'::jsonb) || '{"supervisor_devolucion_max": 250}'::jsonb where id = '${ORG}'`);
r = await dev(U.op, V1, [{ linea_id: Ls, cantidad: 1, reingresa: false }], "efectivo", "Servicio no realizado", U.sup, "4321");
ok(r.ok === true && num(r.monto_reembolso) === 200 && r.movimiento_caja_id, "efectivo: con la clave del supervisor (dentro de su tope) sale de caja");
const mc = await uno(`select tipo, monto, turno_id from piefirme.movimientos_caja where venta_id = '${V1}'`);
ok(mc?.tipo === "devolucion" && num(mc.monto) === 200, "movimiento de caja tipo «devolucion» por $200 en el turno del operario");
ok((await saldo()) === 200, "efectivo no toca el monedero");

console.log("Devolver a tarjeta (pendiente)");
r = await dev(U.admin, V1, [{ linea_id: Lp, cantidad: 2, reingresa: false }], "tarjeta", "Cobro duplicado");
ok(r.ok === false && r.error === "excede", "ya se devolvieron 2 de 3 piezas: pedir 2 más excede (control de cantidades por línea)");
const V2 = await ticket(U.admin, A, [{ prod: 1, cant: 2, precio: 100 }], [{ metodo: "tarjeta", monto: 200 }]);
await como(U.admin, `select piefirme.cobrar_venta('${V2}')`);
const L2 = (await db.query(`select id from piefirme.venta_lineas where venta_id = '${V2}'`)).rows[0].id;
r = await dev(U.admin, V2, [{ linea_id: L2, cantidad: 1, reingresa: false }], "tarjeta", "Cobro duplicado");
ok(r.ok && r.pendiente_tarjeta === true && !r.movimiento_caja_id, "tarjeta: queda pendiente de reembolso y no sale de caja");
await falla(U.op, `select piefirme.devolucion_marcar_reembolsada('${r.id}', 'AUT-1')`, "Administración", "el operario no confirma el reembolso a tarjeta");
await como(U.admin, `select piefirme.devolucion_marcar_reembolsada('${r.id}', 'AUT-778')`);
ok((await uno(`select estado_reembolso, referencia_reembolso from piefirme.devoluciones_ticket where id = '${r.id}'`)).estado_reembolso === "reembolsado", "Administración lo marca como reembolsado con su referencia");
await falla(U.admin, `select piefirme.devolucion_marcar_reembolsada('${r.id}', 'x')`, "pendiente", "no se reembolsa dos veces");
await falla(U.admin, `update piefirme.devoluciones_ticket set monto_total = 1`, null, "la devolución no se edita");
ok((await db.query(`select 1 from piefirme.prp_devoluciones_ticket where venta_id = '${V2}'`)).rows.length === 1, "vista prp_devoluciones_ticket");
r = await dev(U.admin, V1, [{ linea_id: Ls, cantidad: 1, reingresa: false }], "monedero");
ok(r.ok === false, "una línea ya devuelta completa no se devuelve otra vez");
const sinCli = await ticket(U.admin, A, [{ serv: 1, cant: 1, precio: 100 }], [{ metodo: "efectivo", monto: 100 }], null);
await como(U.admin, `select piefirme.cobrar_venta('${sinCli}')`);
const Lsc = (await db.query(`select id from piefirme.venta_lineas where venta_id = '${sinCli}'`)).rows[0].id;
r = await dev(U.admin, sinCli, [{ linea_id: Lsc, cantidad: 1, reingresa: false }], "monedero");
ok(r.ok === false && r.error === "sin_cliente", "sin cliente no hay monedero");

console.log("Pagar con el monedero en Caja");
const Va = await ticket(U.admin, A, [{ serv: 1, cant: 1, precio: 300 }], []);
await falla(U.admin, `insert into piefirme.pagos (organizacion_id, sede_id, venta_id, metodo, monto) values ('${ORG}', '${A}', '${Va}', 'monedero', 250)`, "no alcanza", "no se paga más que el saldo ($200)");
await como(U.admin, `insert into piefirme.pagos (organizacion_id, sede_id, venta_id, metodo, monto) values ('${ORG}', '${A}', '${Va}', 'monedero', 200)`);
await como(U.admin, `insert into piefirme.pagos (organizacion_id, sede_id, venta_id, metodo, monto) values ('${ORG}', '${A}', '${Va}', 'efectivo', 100)`);
ok((await saldo()) === 0, "pago parcial: el monedero cobra $200 y queda en $0");
const cg = await uno(`select tipo, monto, saldo_despues, pago_id from piefirme.monedero_movimientos where tipo = 'cargo_pago'`);
ok(num(cg.monto) === -200 && num(cg.saldo_despues) === 0 && cg.pago_id, "libro: cargo ligado al pago y al ticket");
await como(U.admin, `select piefirme.cobrar_venta('${Va}')`);
ok((await uno(`select count(*)::int n from piefirme.ingresos where venta_id = '${Va}' and forma_pago = 'monedero' and importe = 200 and not es_reembolso`)).n === 1, "el ingreso se registra con forma de pago «monedero»");
const Vs = await ticket(U.admin, A, [{ serv: 1, cant: 1, precio: 50 }], [], null);
await falla(U.admin, `insert into piefirme.pagos (organizacion_id, sede_id, venta_id, metodo, monto) values ('${ORG}', '${A}', '${Vs}', 'monedero', 50)`, "cliente", "ticket sin cliente no admite monedero");

console.log("Corte de caja");
const turnoAdmin = (await uno(`select id from piefirme.turnos_caja where cajero_id = '${U.admin}'`)).id;
const esp = num((await uno(`select 0 + coalesce((select sum(monto) from piefirme.pagos p join piefirme.ventas v on v.id = p.venta_id where v.turno_id = '${turnoAdmin}' and p.metodo = 'efectivo'), 0) - coalesce((select sum(monto) from piefirme.movimientos_caja where turno_id = '${turnoAdmin}'), 0) as e`)).e);
await como(U.admin, `select piefirme.cerrar_turno('${turnoAdmin}', ${esp}, null, null)`);
const corte = await uno(`select ventas_monedero, ventas_efectivo, efectivo_esperado, diferencia from piefirme.cortes_caja where turno_id = '${turnoAdmin}'`);
ok(num(corte.ventas_monedero) === 200 && num(corte.diferencia) === 0, "el corte separa «Monedero» ($200) y no lo cuenta como efectivo");

console.log("Devolver un ticket pagado con monedero");
await como(U.admin, `insert into piefirme.turnos_caja (organizacion_id, sede_id, caja, cajero_id, fondo_inicial) values ('${ORG}', '${A}', 'Caja 1', '${U.admin}', 0)`);
const Lva = (await db.query(`select id from piefirme.venta_lineas where venta_id = '${Va}'`)).rows[0].id;
r = await dev(U.admin, Va, [{ linea_id: Lva, cantidad: 1, reingresa: false }], "efectivo", "No quedó conforme");
ok(r.ok && num(r.monto_total) === 300 && num(r.monto_monedero) === 200 && num(r.monto_reembolso) === 100, "ticket de $300 pagado $200 monedero + $100 efectivo: $200 regresan al monedero y $100 al destino elegido");
ok((await saldo()) === 200, "saldo del monedero otra vez en $200");
ok(num((await uno(`select count(*)::int n from piefirme.ingresos where venta_id = '${Va}' and es_reembolso`)).n) === 2, "dos reembolsos contables (monedero y efectivo)");
const Vb = await ticket(U.admin, A, [{ serv: 1, cant: 1, precio: 120 }], [{ metodo: "monedero", monto: 120 }]);
await como(U.admin, `select piefirme.cobrar_venta('${Vb}')`);
const Lvb = (await db.query(`select id from piefirme.venta_lineas where venta_id = '${Vb}'`)).rows[0].id;
r = await dev(U.admin, Vb, [{ linea_id: Lvb, cantidad: 1, reingresa: false }], "efectivo", "Prueba");
ok(r.ok && r.destino === "monedero" && num(r.monto_monedero) === 120 && num(r.monto_reembolso) === 0, "pagado todo con monedero: todo regresa al monedero aunque se pida efectivo");
ok((await saldo()) === 200, "saldo $200 (cobró 120 y regresó 120)");

console.log("Cancelar un ticket pagado con monedero");
const Vc = await ticket(U.admin, A, [{ serv: 1, cant: 1, precio: 80 }], [{ metodo: "monedero", monto: 80 }]);
ok((await saldo()) === 120, "el pago descuenta $80");
await como(U.admin, `select piefirme.cobrar_venta('${Vc}')`);
await como(U.admin, `select piefirme.cancelar_venta('${Vc}', 'Error de captura')`);
ok((await saldo()) === 200, "al cancelar el ticket el monedero recupera los $80");
ok((await uno(`select count(*)::int n from piefirme.monedero_movimientos where tipo = 'reversa_pago' and venta_id = '${Vc}'`)).n === 1, "libro: reversa por pago");

console.log("Folio de devolución");
const fol = await db.query(`select folio from piefirme.devoluciones_ticket order by created_at`);
const folios = fol.rows.map(r => r.folio);
ok(folios.length > 1 && new Set(folios).size === folios.length, `folios únicos (${folios.length}): ${folios.join(", ")}`);
ok(folios.every(f => /^DEV-.+-\d{6}$/.test(f)), "formato DEV-{sucursal}-{NNNNNN}");
ok((await uno(`select count(*)::int n from piefirme.prp_devoluciones_ticket where folio is null`)).n === 0, "la vista trae folio");
ok((await uno(`select count(*)::int n from piefirme.prp_monedero_movimientos where devolucion_id is not null and devolucion_folio is null`)).n === 0, "el libro del monedero muestra el folio");
console.log("Libro inmutable y cuadre");
await falla(null, `update piefirme.monedero_movimientos set monto = 1`, "evidencia", "los movimientos no se editan (ni como dueño de la base)");
await falla(null, `delete from piefirme.monedero_movimientos`, "evidencia", "los movimientos no se borran");
const cuad = await uno(`select (select coalesce(sum(monto), 0) from piefirme.monedero_movimientos where paciente_id = '${C}') as libro, (select saldo from piefirme.monedero_saldos where paciente_id = '${C}') as saldo`);
ok(num(cuad.libro) === num(cuad.saldo) && num(cuad.saldo) === 200, `el saldo cuadra con la suma del libro ($${cuad.saldo})`);
ok((await como(U.op, `select count(*)::int n from piefirme.prp_monedero_movimientos where paciente_id = '${C}'`)).rows[0].n > 0, "el operario ve los movimientos del cliente");
ok((await como(U.op2, `select piefirme.monedero_saldo('${C}') s`)).rows[0].s == 200, "el encargado consulta el saldo (vale en todas las sucursales)");

console.log(fallos ? `\n✗ ${fallos} comprobación(es) fallaron` : "\n✓ todo bien");
process.exit(fallos ? 1 : 0);
