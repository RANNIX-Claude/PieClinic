// Prueba (PGlite) de las migraciones 610 (lote y vencimiento en compras) y 611 (conceptos de gasto, gastos fijos y nómina → gasto).
//   node scripts/test-compras-lotes-gastos-local.mjs
import fs from "fs";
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
const correr = async (f) => db.exec(fs.readFileSync(path.join(dir, f), "utf8").replace(/create extension[^;]*;/gi, ""));
let omitidas = 0;
const NUEVAS = ["610_compras_lotes_vencimiento.sql", "611_gastos_conceptos_nomina.sql"];
for (const f of archivos.filter((x) => !NUEVAS.includes(x))) { try { await correr(f); } catch { await db.exec("rollback").catch(() => {}); omitidas++; } }
if (omitidas) console.log(`(${omitidas} migraciones de otros módulos no aplican en PGlite y se omiten)`);

const ORG = "11111111-1111-1111-1111-111111111111", OTRA = "22222222-2222-2222-2222-222222222222";
const CEN = "aaaaaaaa-0000-0000-0000-00000000000a", PAB = "aaaaaaaa-0000-0000-0000-00000000000b";
const ADM = "00000000-0000-0000-0000-0000000000a1", ENC = "00000000-0000-0000-0000-0000000000a2", AJENO = "00000000-0000-0000-0000-0000000000a3";
const PROV = "77777777-0000-0000-0000-000000000001", p = (n) => `99999999-0000-0000-0000-00000000000${n}`, e = (n) => `88888888-0000-0000-0000-00000000000${n}`;
await db.exec(`
  insert into auth.users (id, email) values ('${ADM}', 'a@x'), ('${ENC}', 'e@x'), ('${AJENO}', 'o@x');
  insert into piefirme.organizaciones (id, nombre, estado) values ('${ORG}', 'Org', 'activa'), ('${OTRA}', 'Otra', 'activa');
  insert into piefirme.sedes (id, organizacion_id, clave, nombre) values ('${CEN}', '${ORG}', 'A', 'Centenario'), ('${PAB}', '${ORG}', 'B', 'Pabellón');
  insert into piefirme.perfiles (id, organizacion_id, rol, nombre, sedes) values ('${ADM}', '${ORG}', 'administrador', 'Admin', '{}'), ('${ENC}', '${ORG}', 'encargado', 'Encargada', array['${CEN}']::uuid[]), ('${AJENO}', '${OTRA}', 'administrador', 'Ajeno', '{}');
  insert into piefirme.proveedores (id, organizacion_id, clave, nombre) values ('${PROV}', '${ORG}', 'LAB', 'Laboratorio');
  insert into piefirme.productos (id, organizacion_id, sku, nombre, categoria, tipo, iva_tipo, estado, maneja_lote, maneja_caducidad) values
    ('${p(1)}', '${ORG}', 'A-1', 'Crema', 'Farmacia', 'venta', 'exento', 'activo', false, false), ('${p(2)}', '${ORG}', 'A-2', 'Antibiótico', 'Farmacia', 'venta', 'exento', 'activo', true, true);`);
for (const f of NUEVAS) await correr(f);
for (const f of NUEVAS) await correr(f);   // idempotentes

let fallos = 0;
const ok = (c, m, extra = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${m}${c ? "" : ` ${extra}`}`); if (!c) fallos++; };
const como = async (uid, fn) => {
  await db.exec(`select set_config('request.jwt.claim.sub', '${uid}', false); select set_config('request.jwt.claim.role', 'authenticated', false); set role authenticated;`);
  try { return await fn(); } finally { await db.exec("reset role"); }
};
const q = async (uid, sql, v = []) => como(uid, async () => (await db.query(sql, v)).rows);
const falla = async (uid, sql, v = []) => { try { await q(uid, sql, v); return null; } catch (x) { return x.message; } };
const dia = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const compra = (lineas, extra = {}) => [JSON.stringify({ sede_id: CEN, proveedor_id: PROV, fecha: dia(0), folio: `F${Math.random()}`.slice(0, 8), subtotal: 100, total: 100, fuente: "manual", ...extra }), JSON.stringify(lineas)];
const REG = "select piefirme.compra_registrar($1::jsonb, $2::jsonb) r";

console.log("610 · lotes y vencimiento");
let r = (await q(ADM, REG, compra([{ producto_id: p(1), cantidad: 10, costo_unitario: 5, numero_lote: "l-77", caducidad: dia(20) }])))[0].r;
let rg = await q(ADM, "select * from piefirme.prp_compras_renglones where documento_id = $1", [r.documento_id]);
ok(rg.length === 1 && rg[0].lotes_texto === "L-77" && Number(rg[0].piezas_con_lote) === 10, "la compra guarda su lote y vencimiento", JSON.stringify(rg));
ok(!!r.cuenta_pagar_id, "sigue abriendo su cuenta por pagar (400)");
let v = await q(ADM, "select * from piefirme.prp_vencimientos");
ok(v.length === 1 && v[0].situacion === "30" && Number(v[0].piezas) === 10, "aparece entre lo que vence en 30 días", JSON.stringify(v));
r = (await q(ADM, REG, compra([{ producto_id: p(1), cantidad: 3, costo_unitario: 5 }])))[0].r;
ok(!!r.documento_id, "sin lote también se registra si el producto no lo exige");
const reng2 = (await q(ADM, "select id from piefirme.compras_renglones where documento_id = $1", [r.documento_id]))[0].id;
ok(/exige número de lote/.test(await falla(ADM, REG, compra([{ producto_id: p(2), cantidad: 1, costo_unitario: 1, caducidad: dia(9) }]))), "producto que maneja lote: lo exige");
ok(/vencimiento/.test(await falla(ADM, REG, compra([{ producto_id: p(2), cantidad: 1, costo_unitario: 1, numero_lote: "X" }]))), "producto que maneja caducidad: la exige");
const FIJ = "select piefirme.compra_renglon_lotes_fijar($1, $2::jsonb) n";
ok((await q(ADM, FIJ, [reng2, JSON.stringify([{ numero_lote: "A", caducidad: dia(-2), cantidad: 1 }, { numero_lote: "B", caducidad: dia(400), cantidad: 2 }])]))[0].n === 2, "un renglón con dos lotes, capturados después");
ok(/solo se compraron/.test(await falla(ADM, FIJ, [reng2, JSON.stringify([{ numero_lote: "A", cantidad: 4 }])])), "los lotes no pueden sumar más de lo comprado");
v = await q(ADM, "select numero_lote, situacion from piefirme.prp_vencimientos order by caducidad");
ok(v.map((x) => x.situacion).join() === "vencido,30,vigente", "situación: vencido, 30 días, vigente", JSON.stringify(v));
const venc = (await q(ADM, "select id from piefirme.prp_vencimientos where situacion = 'vencido'"))[0].id;
await q(ADM, "select piefirme.compra_lote_atender($1, 'Se retiró del anaquel')", [venc]);
ok((await q(ADM, "select atendido_nota from piefirme.prp_vencimientos where id = $1", [venc]))[0].atendido_nota === "Se retiró del anaquel", "se marca como atendido con nota");
await q(ADM, FIJ, [reng2, JSON.stringify([{ numero_lote: "A", caducidad: dia(-2), cantidad: 1 }])]);
ok((await q(ADM, "select atendido_nota from piefirme.prp_vencimientos where id = $1", [venc]))[0]?.atendido_nota, "corregir los lotes conserva lo atendido");
ok((await q(ENC, "select * from piefirme.compras_lotes")).length === 0 && (await q(ENC, "select * from piefirme.prp_vencimientos")).length === 0, "la encargada no ve lotes de compra (traen costos)");
ok(/administración/.test(await falla(ENC, FIJ, [reng2, "[]"])), "la encargada no los captura");
ok((await q(AJENO, "select * from piefirme.prp_vencimientos")).length === 0 && /inexistente/.test(await falla(AJENO, FIJ, [reng2, "[]"])), "otra clínica no los ve ni los cambia");
ok(!!(await falla(ADM, "insert into piefirme.compras_lotes (organizacion_id, renglon_id, producto_id, numero_lote, cantidad) values ($1,$2,$3,'Z',1)", [ORG, reng2, p(1)])), "nadie escribe la tabla directo");
ok(Number((await db.query(`select existencia from piefirme.inventario_sede where producto_id = '${p(1)}'`)).rows[0].existencia) === 13 && (await db.query("select count(*)::int n from piefirme.lotes_producto")).rows[0].n === 0, "la existencia entra igual que antes y no se crean lotes en el kardex");

console.log("611 · conceptos, gastos fijos y nómina");
const con = async (c) => (await db.query(`select id, grupo_id from piefirme.conceptos_gasto where organizacion_id = '${ORG}' and clave = $1`, [c])).rows[0];
const luz = await con("luz"), renta = await con("renta_local");
ok(luz && renta, "los conceptos quedan sembrados");
const nueva = "33333333-3333-3333-3333-333333333333";
await db.exec(`insert into piefirme.organizaciones (id, nombre, estado) values ('${nueva}', 'Nueva', 'activa')`);
ok((await db.query(`select count(*)::int n from piefirme.conceptos_gasto where organizacion_id = '${nueva}'`)).rows[0].n > 30, "una clínica nueva nace con sus conceptos");
const GAS = `insert into piefirme.gastos (sede_id, fecha, grupo_id, concepto_id, recurrente_id, metodo_pago, subtotal, iva, total, organizacion_id, proveedor_texto) values ('${CEN}', $1, $2, $3, $4, 'transferencia', 500, 0, 500, '${ORG}', 'CFE') returning id`;
ok((await q(ADM, GAS, [dia(0), luz.grupo_id, luz.id, null])).length === 1, "gasto de luz con su concepto");
ok(/no pertenece al grupo/.test(await falla(ADM, GAS, [dia(0), renta.grupo_id, luz.id, null])), "el concepto debe ser del grupo");
const rec = (await q(ADM, `insert into piefirme.gastos_recurrentes (concepto, grupo_id, concepto_id, monto, frecuencia, dia_del_mes, proxima_fecha, sede_id) values ('Renta', $1, $2, 500, 'mensual', 31, '2026-01-31', '${CEN}') returning id`, [renta.grupo_id, renta.id]))[0].id;
await q(ADM, GAS, ["2026-01-31", renta.grupo_id, renta.id, rec]);
const fmt = async () => (await db.query("select to_char(proxima_fecha,'YYYY-MM-DD') f from piefirme.gastos_recurrentes where id = $1", [rec])).rows[0].f;
ok(await fmt() === "2026-02-28", "gasto fijo mensual del día 31: febrero cae en 28", await fmt());
await q(ADM, GAS, ["2026-02-28", renta.grupo_id, renta.id, rec]);
ok(await fmt() === "2026-03-31", "y en marzo vuelve al 31", await fmt());
await db.exec(`
  insert into piefirme.empleados (id, organizacion_id, sede_id, numero_empleado, nombre, puesto, esquema_contratacion, estado, fecha_ingreso) values
    ('${e(1)}', '${ORG}', '${CEN}', 'E1', 'Uno', 'podologo', 'nomina', 'activo', '2025-01-01'), ('${e(2)}', '${ORG}', '${PAB}', 'E2', 'Dos', 'recepcion', 'nomina', 'activo', '2025-01-01');`);
const PER = "66666666-0000-0000-0000-000000000001";
await db.exec(`
  insert into piefirme.periodos_nomina (id, organizacion_id, desde, hasta, fecha_pago, estado) values ('${PER}', '${ORG}', '2026-12-01', '2026-12-15', '2026-12-15', 'calculada');
  insert into piefirme.prenomina (organizacion_id, periodo_id, empleado_id, sede_id, esquema_contratacion, salario_periodo, comision, desc_incidencias, imss, isr) values
    ('${ORG}', '${PER}', '${e(1)}', '${CEN}', 'nomina', 5000, 1000, 200, 100, 300), ('${ORG}', '${PER}', '${e(2)}', '${PAB}', 'nomina', 4000, 0, 0, 0, 0);`);
await q(ADM, `select piefirme.nomina_autorizar_periodo('${PER}')`);
ok(/pagada/.test(await falla(ADM, `select piefirme.nomina_registrar_gasto('${PER}')`)), "una nómina sin pagar no se registra como gasto");
await q(ADM, `select piefirme.nomina_marcar_pagada('${PER}')`);
let g = await q(ADM, `select sede_nombre, concepto_nombre, total::float8 total, renglon_nombre from piefirme.prp_gastos where periodo_nomina_id = '${PER}' order by total desc`);
ok(g.length === 3 && g.map((x) => x.total).join() === "5400,4000,400", "al pagarla deja el gasto por sucursal: neto y retenciones", JSON.stringify(g));
ok(g.every((x) => x.renglon_nombre === "Sueldos y comisiones"), "cae en «Sueldos y comisiones» del estado de resultados");
ok((await q(ADM, `select piefirme.nomina_registrar_gasto('${PER}') n`))[0].n === 0, "no se duplica");
await q(ADM, "select piefirme.edr_recalcular(p_anio => 2026, p_mes => 12)");
const edr = await q(ADM, "select sum(real_importe)::float8 t from piefirme.prp_edr where anio = 2026 and mes = 12 and renglon_clave = 'sueldos_comisiones'");
ok(edr[0].t === 9800, "el estado de resultados ya trae los sueldos", JSON.stringify(edr));
ok(!!(await falla(ENC, `select piefirme.nomina_registrar_gasto('${PER}')`)), "la encargada no puede");
console.log(fallos ? `\n${fallos} falla(s)` : "\nTodo bien");
process.exit(fallos ? 1 : 0);
