// Prueba (PGlite) de la migración 612 (precio de compra de referencia y productos que compramos).
//   node scripts/test-precio-compra-local.mjs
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
const NUEVAS = ["612_precio_compra_referencia.sql", "613_productos_compra_una_llamada.sql"];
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

console.log("612 · precio de compra de referencia");
const X = (n) => `99999999-0000-0000-0000-0000000001${n}`;
await db.exec(`insert into piefirme.productos (id, organizacion_id, sku, nombre, categoria, tipo, iva_tipo, estado) values
  ('${X(10)}', '${ORG}', 'E43 AMB M', 'Tablilla factura', 'Orto', 'venta', 'exento', 'activo'), ('${X(11)}', '${ORG}', 'E43-AMB-M', 'Tablilla lista', 'Orto', 'venta', 'exento', 'activo'),
  ('${X(12)}', '${ORG}', 'LIS-1', 'Solo costo cargado', 'Orto', 'venta', 'exento', 'activo'), ('${X(13)}', '${ORG}', '001', 'Clave corta', 'Orto', 'venta', 'exento', 'activo'), ('${X(14)}', '${ORG}', '0-01', 'Otra clave corta', 'Orto', 'venta', 'exento', 'activo');
  insert into piefirme.proveedor_productos (organizacion_id, proveedor_id, producto_id, ultimo_costo) values ('${ORG}', '${PROV}', '${X(12)}', 55);`);
const L = (id, c) => ({ producto_id: id, cantidad: 2, costo_unitario: c });
await q(ADM, REG, compra([L(X(10), 100), L(X(13), 30)], { fecha: dia(-20) }));
await q(ADM, REG, compra([L(X(10), 120)], { fecha: dia(-10) }));
await q(ADM, REG, compra([L(X(10), 0)], { fecha: dia(-1) }));
await q(ADM, REG, compra([L(X(10), 90)], { fecha: dia(-15) }));   // se captura al último pero es más vieja
const de = async (id, u = ADM) => (await q(u, "select * from piefirme.prp_productos_compra where id = $1", [id]))[0];
let r = await de(X(10));
ok(Number(r.precio_compra) === 120 && r.precio_origen === "compra", "manda la factura más reciente con precio, no la de $0 ni la última capturada", JSON.stringify(r));
ok(r.compras === 4 && Number(r.piezas_compradas) === 8 && r.proveedor_nombre === "Laboratorio", "suma compras y piezas y dice el proveedor");
r = await de(X(11));
ok(Number(r.precio_compra) === 120 && r.precio_origen === "compra_equivalente" && r.comprado && !r.comprado_directo, "la otra alta del mismo artículo toma el precio y lo dice");
r = await de(X(12)); ok(Number(r.precio_compra) === 55 && r.precio_origen === "lista" && !r.comprado, "costo cargado sin factura = lista, no comprado");
r = await de(X(14)); ok(r.precio_compra === null && !r.comprado, "las claves de menos de 4 caracteres no se juntan");
r = await de(p(1)); ok(r.precio_compra === null && r.precio_origen === null, "sin compra ni costo: sin precio");
const pv = await q(ADM, "select * from piefirme.prp_proveedor_productos_compra where proveedor_id = $1", [PROV]);
ok(pv.length === 3 && pv.filter((x) => x.comprado).length === 2, "por proveedor: 3 en su catálogo, 2 comprados", JSON.stringify(pv.map((x) => [x.articulo, x.comprado])));
ok(new Set(pv.map((x) => x.id)).size === pv.length, "un renglón por proveedor y producto");
ok(!(await de(X(10), ENC)) && !(await q(ENC, "select 1 from piefirme.prp_proveedor_productos_compra")).length, "la encargada no ve costos");
ok(!(await de(X(10), AJENO)), "otra organización no ve nada");
const rpc = async (u, solo = false) => (await q(u, "select piefirme.compras_productos($1) r", [solo]))[0].r;
const todo = await rpc(ADM), min = await rpc(ADM, true);
ok(todo.productos.length === (await q(ADM, "select 1 from piefirme.prp_productos_compra")).length && todo.pares.length === (await q(ADM, "select 1 from piefirme.prp_proveedor_productos_compra")).length, "613: la llamada única trae lo mismo que las vistas");
ok(Number(min.productos.find((x) => x.id === X(11))?.precio_compra) === 120 && !min.pares, "613: versión corta con el precio de referencia");
ok(!!(await falla(ENC, "select piefirme.compras_productos()")), "613: la encargada no puede");
const aj = await q(AJENO, "select piefirme.compras_productos() r").catch(() => null);
ok(!aj || !aj[0].r.productos.some((x) => x.id === X(10)), "613: otra organización no ve estos productos");
console.log(fallos ? `\n${fallos} falla(s)` : "\nTodo bien");
process.exit(fallos ? 1 : 0);
