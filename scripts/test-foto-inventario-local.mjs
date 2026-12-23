// Prueba (PGlite) de la migración 560: fotos del inventario inicial en productos y matriz de existencias por sucursal.
//   node scripts/test-foto-inventario-local.mjs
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
for (const f of archivos.filter((x) => !x.startsWith("560_"))) { try { await correr(f); } catch { await db.exec("rollback").catch(() => {}); omitidas++; } }
if (omitidas) console.log(`(${omitidas} migraciones de otros módulos no aplican en PGlite y se omiten)`);

const ORG = "11111111-1111-1111-1111-111111111111", OTRA = "22222222-2222-2222-2222-222222222222";
const CEN = "aaaaaaaa-0000-0000-0000-00000000000a", PAB = "aaaaaaaa-0000-0000-0000-00000000000b", AJENA = "aaaaaaaa-0000-0000-0000-00000000000c";
const ENC = "00000000-0000-0000-0000-0000000000a1", INV = "00000000-0000-0000-0000-0000000000a2";
const p = (n) => `99999999-0000-0000-0000-00000000000${n}`;
await db.exec(`
  insert into auth.users (id, email) values ('${ENC}', 'e@x'), ('${INV}', 'i@x');
  insert into piefirme.organizaciones (id, nombre, estado) values ('${ORG}', 'Org', 'activa'), ('${OTRA}', 'Otra', 'activa');
  insert into piefirme.sedes (id, organizacion_id, clave, nombre) values ('${CEN}', '${ORG}', 'A', 'Centenario (matriz)'), ('${PAB}', '${ORG}', 'B', 'Pabellón'), ('${AJENA}', '${OTRA}', 'C', 'Ajena');
  insert into piefirme.perfiles (id, organizacion_id, rol, nombre, sedes) values ('${ENC}', '${ORG}', 'encargado', 'Encargada', array['${CEN}']::uuid[]), ('${INV}', '${ORG}', 'inventarista', 'Inv', array['${CEN}']::uuid[]);
  insert into piefirme.productos (id, organizacion_id, sku, codigo_barras, nombre, categoria, tipo, iva_tipo, estado) values
    ('${p(1)}', '${ORG}', 'A-1', '7502276688799', 'Con código', 'Ortopedia', 'venta', 'exento', 'activo'),
    ('${p(2)}', '${ORG}', 'A-2', null, 'Sin código', 'Ortopedia', 'venta', 'exento', 'activo'),
    ('${p(3)}', '${ORG}', 'A-3', null, 'Solo Pabellón', 'Ortopedia', 'venta', 'exento', 'activo'),
    ('${p(4)}', '${ORG}', 'A-4', null, 'Sin foto', 'Ortopedia', 'venta', 'exento', 'activo'),
    ('${p(5)}', '${OTRA}', 'B-1', null, 'De otra clínica', 'Ortopedia', 'venta', 'exento', 'activo');
  alter table piefirme.conteo_capturas disable trigger user;
  alter table piefirme.inventario_sede disable trigger user;
  set session_replication_role = replica;
`);
const captura = (prod, sede, foto, atras, hora) => db.query(`insert into piefirme.conteo_capturas (organizacion_id, sede_id, conteo_id, zona_id, producto_id, cantidad, metodo, foto_path, foto_atras_path, actualizado_en)
  values ($1,$2,gen_random_uuid(),gen_random_uuid(),$3,1,'escaner',$4,$5,$6)`, [ORG, sede, prod, foto, atras, hora]);
await captura(p(1), CEN, "cen1", "cen1r", "2026-12-01"); await captura(p(1), PAB, "pab1", "pab1r", "2026-12-10");
await captura(p(2), CEN, "cen2", "cen2r", "2026-12-01"); await captura(p(3), PAB, "pab3", "pab3r", "2026-12-01"); await captura(p(4), CEN, null, null, "2026-12-01");
await db.exec(`
  insert into piefirme.inventario_sede (organizacion_id, sede_id, producto_id, existencia) values ('${ORG}','${CEN}','${p(1)}',2), ('${ORG}','${PAB}','${p(1)}',8), ('${ORG}','${CEN}','${p(2)}',0), ('${OTRA}','${AJENA}','${p(5)}',99);
  set session_replication_role = origin;`);
await correr("560_foto_inventario_en_producto.sql");
await correr("560_foto_inventario_en_producto.sql");   // idempotente

let fallos = 0;
const ok = (c, m, extra = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${m}${c ? "" : ` ${extra}`}`); if (!c) fallos++; };
const ver = async (id) => (await db.query(`select foto_inventario_path f, foto_inventario_atras_path a, foto_inventario_sede_id s from piefirme.productos where id = $1`, [id])).rows[0];
let r = await ver(p(1));
ok(r.f === "cen1" && r.s === CEN, "con foto en varias sucursales manda la de Centenario aunque sea más vieja", JSON.stringify(r));
ok(r.a === null, "con código de fábrica válido no se guarda el reverso");
r = await ver(p(2)); ok(r.f === "cen2" && r.a === "cen2r", "sin código de fábrica se guardan las dos fotos", JSON.stringify(r));
r = await ver(p(3)); ok(r.f === "pab3" && r.s === PAB, "si no hay en Centenario, la de otra sucursal", JSON.stringify(r));
r = await ver(p(4)); ok(r.f === null, "sin foto en el inventario queda vacío");

await db.exec(`set session_replication_role = replica`); await db.exec(`alter table piefirme.conteo_capturas enable always trigger t_foto_producto`);
await captura(p(4), PAB, "pab4", null, "2026-12-20");
r = await ver(p(4)); ok(r.f === "pab4", "una captura nueva con foto llega sola al producto", JSON.stringify(r));
await captura(p(3), CEN, "cen3", "cen3r", "2026-12-02");
r = await ver(p(3)); ok(r.f === "cen3" && r.s === CEN, "cuando Centenario ya tiene foto, reemplaza a la de otra sucursal", JSON.stringify(r));
await db.query(`delete from piefirme.conteo_capturas where producto_id = $1`, [p(4)]);
r = await ver(p(4)); ok(r.f === "pab4", "borrar la captura no quita la referencia");
await db.exec(`set session_replication_role = origin`);

const como = async (uid) => { await db.exec(`select set_config('request.jwt.claim.sub', '${uid}', false), set_config('request.jwt.claim.role', 'authenticated', false)`); await db.exec("set role authenticated"); };
await como(ENC);
const m = (await db.query(`select piefirme.inv_matriz_existencias() j`)).rows[0].j;
ok(m.sedes.length === 2 && m.filas.length === 2, "la encargada ve las sucursales de su clínica, sin ceros ni otra clínica", JSON.stringify(m));
ok(m.filas.reduce((t, x) => t + Number(x.existencia), 0) === 10, "2 + 8 = 10 piezas");
await db.exec("reset role"); await como(INV);
let neg = null; try { await db.query(`select piefirme.inv_matriz_existencias()`); } catch (e) { neg = e.message; }
ok(/sin permiso/.test(neg ?? ""), "el inventarista no la puede consultar", neg);
await db.exec("reset role");
const g = (await db.query(`select has_function_privilege('anon','piefirme.inv_matriz_existencias()','execute') a, has_function_privilege('authenticated','piefirme_app.producto_foto_inventario(uuid)','execute') b`)).rows[0];
ok(!g.a && !g.b, "sin sesión no se ejecuta y el auxiliar no queda expuesto");
console.log(fallos ? `\n${fallos} fallo(s)` : "\nTodo bien"); process.exit(fallos ? 1 : 0);
