// Prueba (PGlite) de la migración 454: producto_fusionar ya no mueve precios ni proveedor_productos por el barrido genérico,
// y hereda la variante (modelo/color/talla) sin chocar con productos_variante_unica.
//   node scripts/test-fusion-local.mjs
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { ROOT } from "./lib/env.mjs";

const dir = path.join(ROOT, "migraciones");
const archivos = fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort().filter((f) => parseInt(f, 10) <= (process.env.SIN_454 ? 453 : 454));  // SIN_454=1 corre contra la versión anterior (debe fallar)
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
const omitidas = [];
for (const f of archivos) { try { await db.exec(fs.readFileSync(path.join(dir, f), "utf8").replace(/create extension[^;]*;/gi, "")); } catch (e) { omitidas.push(`${f}: ${e.message.slice(0, 80)}`); if (f.startsWith("454_") || f.startsWith("430_")) { console.error("✗ la 454 no aplica:", e.message); process.exit(1); } } }
// PGlite no corre algunas migraciones de otros módulos (stubs incompletos); la 454 solo necesita productos, precios, proveedores, capturas e inventario.
if (omitidas.length) console.log(`(${omitidas.length} migraciones de otros módulos no aplican en PGlite y se omiten)`);


const ORG = "11111111-1111-1111-1111-111111111111", SEDE = "aaaaaaaa-0000-0000-0000-00000000000a";
const ADM = "00000000-0000-0000-0000-0000000000a1", PROV = "77777777-0000-0000-0000-000000000001";
const id = (n) => `99999999-0000-0000-0000-00000000000${n}`;
await db.exec(`
  insert into auth.users (id, email) values ('${ADM}', 'a@x');
  insert into piefirme.organizaciones (id, nombre, estado) values ('${ORG}', 'Org', 'activa');
  insert into piefirme.sedes (id, organizacion_id, clave, nombre) values ('${SEDE}', '${ORG}', 'A', 'Centenario');
  insert into piefirme.perfiles (id, organizacion_id, rol, nombre, sedes) values ('${ADM}', '${ORG}', 'administrador', 'Dueño', '{}');
  insert into piefirme.proveedores (id, organizacion_id, clave, nombre) values ('${PROV}', '${ORG}', 'SC', 'Super Confort');
  -- par 1: los dos ligados al mismo proveedor y el absorbido con un precio propio
  insert into piefirme.productos (id, organizacion_id, sku, codigo_barras, nombre, categoria, tipo, iva_tipo, estado) values
    ('${id(1)}', '${ORG}', 'SC-1', '7502276688799', 'Banco para ducha', 'Ortopedia', 'venta', 'exento', 'activo'),
    ('${id(2)}', '${ORG}', 'PROV-1', ']C17502276688799', 'Silla ducha', 'Por clasificar', 'venta', 'exento', 'provisional');
  insert into piefirme.proveedor_productos (organizacion_id, proveedor_id, producto_id) values ('${ORG}', '${PROV}', '${id(1)}'), ('${ORG}', '${PROV}', '${id(2)}');
  insert into piefirme.precios (organizacion_id, item_tipo, producto_id, vigente_desde, precio, tipo_precio, motivo) values
    ('${ORG}', 'producto', '${id(1)}', current_date - 5, 1000, 'fijo', 'seed'), ('${ORG}', 'producto', '${id(2)}', current_date - 1, 1500, 'fijo', 'seed');
  -- par 2: el que se conserva sin modelo; el absorbido con modelo y talla (antes chocaba con productos_variante_unica)
  insert into piefirme.productos (id, organizacion_id, sku, codigo_barras, nombre, categoria, tipo, iva_tipo, estado, modelo, talla) values
    ('${id(3)}', '${ORG}', 'SC-3', '7502276682162', 'Muñequera GD', 'Ortopedia', 'venta', 'exento', 'activo', null, null),
    ('${id(4)}', '${ORG}', 'PROV-4', '502276682162', 'Muñequera', 'Por clasificar', 'venta', 'exento', 'provisional', 'SC-404B', 'Única');
  -- par 3: la variante que heredaría ya es de un tercer producto → el que se conserva se queda con la suya
  insert into piefirme.productos (id, organizacion_id, sku, codigo_barras, nombre, categoria, tipo, iva_tipo, estado, modelo, talla) values
    ('${id(5)}', '${ORG}', 'SC-5', '7500000000005', 'Faja', 'Ortopedia', 'venta', 'exento', 'activo', null, 'M'),
    ('${id(6)}', '${ORG}', 'PROV-6', '500000000005', 'Faja prov', 'Por clasificar', 'venta', 'exento', 'provisional', 'F-1', 'CH'),
    ('${id(7)}', '${ORG}', 'SC-7', '7500000000007', 'Faja M', 'Ortopedia', 'venta', 'exento', 'activo', 'F-1', 'M');
`);
let fallos = 0;
const ok = (c, m) => { console.log(`  ${c ? "✓" : "✗"} ${m}`); if (!c) fallos++; };
const como = async (sql) => { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${ADM}', false); set role authenticated;`); return db.query(sql); };
const q1 = async (sql) => { await db.exec("reset role"); return (await db.query(sql)).rows[0]; };

console.log("Par 1 · proveedor compartido y precio propio del absorbido");
try { const r = await como(`select piefirme.producto_fusionar('${id(1)}', '${id(2)}') r`); ok(r.rows[0].r.ok === true, "fusiona sin chocar en proveedor_productos"); }
catch (e) { ok(false, "fusiona sin chocar en proveedor_productos → " + e.message); }
ok((await q1(`select count(*)::int n from piefirme.proveedor_productos where producto_id = '${id(1)}'`)).n === 1, "el que se conserva queda con un solo vínculo al proveedor");
ok((await q1(`select count(*)::int n from piefirme.precios where producto_id = '${id(2)}'`)).n === 1, "el precio del absorbido NO se mueve");
ok((await q1(`select count(*)::int n from piefirme.precios where producto_id = '${id(1)}'`)).n === 1, "el que se conserva mantiene solo su precio");
const p1 = await q1(`select estado, clave_alterna from piefirme.productos where id = '${id(2)}'`);
ok(p1.estado === "pausado", "el absorbido queda en pausa");
ok((await q1(`select clave_alterna c from piefirme.productos where id = '${id(1)}'`)).c === "]C17502276688799", "el código del absorbido queda como clave alterna");

console.log("Par 2 · hereda modelo y talla sin chocar con la variante del absorbido");
try { await como(`select piefirme.producto_fusionar('${id(3)}', '${id(4)}')`); ok(true, "fusiona sin chocar con productos_variante_unica"); }
catch (e) { ok(false, "fusiona sin chocar con productos_variante_unica → " + e.message); }
const c2 = await q1(`select modelo, talla from piefirme.productos where id = '${id(3)}'`);
ok(c2.modelo === "SC-404B" && c2.talla === "Única", "el que se conserva toma modelo SC-404B y talla Única");
const b2 = await q1(`select modelo, estado from piefirme.productos where id = '${id(4)}'`);
ok(b2.modelo === null && b2.estado === "pausado", "el absorbido suelta el modelo y queda en pausa");
const bit = await q1(`select detalle->'absorbido'->>'modelo' m from piefirme.bitacora where accion = 'fusionar' and entidad_id = '${id(3)}'`);
ok(bit && bit.m === "SC-404B", "la bitácora guarda la ficha original del absorbido (modelo SC-404B)");

console.log("Par 3 · la variante que heredaría ya es de un tercero");
try { await como(`select piefirme.producto_fusionar('${id(5)}', '${id(6)}')`); ok(true, "fusiona sin chocar"); }
catch (e) { ok(false, "fusiona sin chocar → " + e.message); }
const c3 = await q1(`select modelo, talla from piefirme.productos where id = '${id(5)}'`);
ok(c3.modelo === null && c3.talla === "M", "el que se conserva se queda con su propia variante");

console.log("Permisos");
try { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false)`); await db.exec("set role authenticated"); await db.query(`select piefirme.producto_fusionar('${id(5)}', '${id(7)}')`); ok(false, "sin sesión de administrador no fusiona"); }
catch (e) { ok(/Administración/.test(e.message), "sin sesión de administrador no fusiona → " + e.message.slice(0, 60)); }

console.log(fallos ? `\n✗ ${fallos} falla(s)` : "\nTodo en verde");
process.exit(fallos ? 1 : 0);
