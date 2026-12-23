// Prueba (PGlite) de las migraciones 520–521: captura complementaria del inventario inicial.
//   node scripts/test-captura-complementaria-local.mjs
// Lo contado SE SUMA, lo no contado no se pone en cero, aplicar dos veces no duplica y el conteo normal sigue igual.
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { ROOT } from "./lib/env.mjs";

const dir = path.join(ROOT, "migraciones");
// Todo el esquema, menos las que dependen de 331–333 (modelos y variantes), que aún no están en main.
const SIN = [371, 372, 398, 441];
const archivos = fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f) && !SIN.includes(parseInt(f, 10))).sort();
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

const ORG = "11111111-1111-1111-1111-111111111111";
const A = "aaaaaaaa-0000-0000-0000-00000000000a", B = "bbbbbbbb-0000-0000-0000-00000000000b";
const U = { admin: "00000000-0000-0000-0000-0000000000a1", enc: "00000000-0000-0000-0000-0000000000e1", sup: "00000000-0000-0000-0000-0000000000d1" };
const P1 = "99999999-0000-0000-0000-000000000001", P2 = "99999999-0000-0000-0000-000000000002", PV = "99999999-0000-0000-0000-000000000003";
await db.exec(`
  insert into auth.users (id, email) values ('${U.admin}', 'a@x'), ('${U.enc}', 'e@x'), ('${U.sup}', 's@x');
  insert into piefirme.organizaciones (id, nombre, estado) values ('${ORG}', 'Org', 'activa');
  insert into piefirme.sedes (id, organizacion_id, clave, nombre) values ('${A}', '${ORG}', 'A', 'Centenario'), ('${B}', '${ORG}', 'B', 'Sede B');
  insert into piefirme.perfiles (id, organizacion_id, rol, nombre, sedes) values
    ('${U.admin}', '${ORG}', 'administrador', 'Dueño', '{}'), ('${U.enc}', '${ORG}', 'encargado', 'Encargada', array['${A}']::uuid[]), ('${U.sup}', '${ORG}', 'supervisor', 'Supervisora', array['${A}']::uuid[]);
  insert into piefirme.productos (id, organizacion_id, sku, codigo_barras, nombre, categoria, tipo, iva_tipo, estado, costo_promedio) values
    ('${P1}', '${ORG}', 'SKU-1', '7501', 'Bastón', 'Ortopedia', 'venta', 'exento', 'activo', 60), ('${P2}', '${ORG}', 'SKU-2', '7502', 'Plantilla', 'Ortopedia', 'venta', 'exento', 'activo', 30);
  insert into piefirme.productos (id, organizacion_id, sku, codigo_barras, nombre, categoria, tipo, iva_tipo, estado) values ('${PV}', '${ORG}', 'PROV-9', '9', 'Caja rara', 'Por clasificar', 'venta', 'exento', 'provisional');
  insert into piefirme.precios (organizacion_id, item_tipo, producto_id, vigente_desde, precio, tipo_precio, motivo) values
    ('${ORG}', 'producto', '${P1}', current_date - 10, 100, 'fijo', 'seed'), ('${ORG}', 'producto', '${P2}', current_date - 10, 50, 'fijo', 'seed');
  insert into piefirme.conteos_fisicos (id, organizacion_id, sede_id, tipo, estado) values
    ('c0000000-0000-0000-0000-00000000000a', '${ORG}', '${A}', 'inicial', 'borrador'), ('c0000000-0000-0000-0000-00000000000b', '${ORG}', '${B}', 'inicial', 'borrador');
  insert into piefirme.conteo_zonas (id, organizacion_id, sede_id, conteo_id, nombre) values
    ('d0000000-0000-0000-0000-00000000000a', '${ORG}', '${A}', 'c0000000-0000-0000-0000-00000000000a', 'Móvil · Ana'), ('d0000000-0000-0000-0000-00000000000b', '${ORG}', '${B}', 'c0000000-0000-0000-0000-00000000000b', 'Móvil · Beto');
  insert into piefirme.conteo_capturas (organizacion_id, sede_id, conteo_id, zona_id, producto_id, cantidad, metodo, precio_observado) values
    ('${ORG}', '${A}', 'c0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000a', '${P1}', 10, 'camara', 120),
    ('${ORG}', '${A}', 'c0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000a', '${P2}', 5, 'camara', null),
    ('${ORG}', '${B}', 'c0000000-0000-0000-0000-00000000000b', 'd0000000-0000-0000-0000-00000000000b', '${P1}', 4, 'camara', 120),
    ('${ORG}', '${B}', 'c0000000-0000-0000-0000-00000000000b', 'd0000000-0000-0000-0000-00000000000b', '${PV}', 2, 'manual', null);
  insert into piefirme.inv_precios_observados (organizacion_id, sede_id, conteo_id, producto_id, precio, precio_vigente, propuesto_por) values
    ('${ORG}', '${A}', 'c0000000-0000-0000-0000-00000000000a', '${P1}', 120, 100, '${U.enc}'), ('${ORG}', '${B}', 'c0000000-0000-0000-0000-00000000000b', '${P1}', 120, 100, '${U.enc}');
`);

let fallos = 0;
const como = async (uid, sql) => { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ""}', false); ${uid ? "set role authenticated;" : ""}`); return db.query(sql); };
const ok = (c, m) => { console.log(`  ${c ? "✓" : "✗"} ${m}`); if (!c) fallos++; };
const falla = async (uid, sql, frag, m) => { try { await como(uid, sql); ok(false, `${m} (no falló)`); } catch (e) { ok(!frag || e.message.includes(frag), `${m} → ${e.message.slice(0, 90)}`); } };
const existencia = async (sede, prod) => Number((await como(U.admin, `select coalesce((select existencia from piefirme.inventario_sede where sede_id = '${sede}' and producto_id = '${prod}'), 0) as e`)).rows[0].e);

const CA = "c0000000-0000-0000-0000-00000000000a";
const uno = async (uid, sql) => (await como(uid, sql)).rows[0];
const capturar = async (conteo, zona, prod, n) => { await db.exec(`reset role; insert into piefirme.conteo_capturas (organizacion_id, sede_id, conteo_id, zona_id, producto_id, cantidad, metodo) values ('${ORG}', '${A}', '${conteo}', '${zona}', '${prod}', ${n}, 'camara') on conflict (zona_id, producto_id) do update set cantidad = piefirme.conteo_capturas.cantidad + excluded.cantidad`); };
const cerrarZonas = (conteo) => db.exec(`reset role; update piefirme.conteo_zonas set estado = 'cerrada' where conteo_id = '${conteo}'`);
await db.exec(`reset role; update piefirme.perfiles set inv_sede_id = '${A}' where id in ('${U.enc}', '${U.admin}')`);

console.log("Conteo inicial normal (no debe cambiar)");
const n0 = (await uno(U.enc, `select piefirme.invm_contexto() as c`)).c;
ok(n0.conteo === CA && n0.complemento === false, "con el inicial abierto se captura en él, no es complementaria");
await cerrarZonas(CA);
await como(U.admin, `select piefirme.conteo_inicial_aprobar('${CA}')`);
ok(await existencia(A, P1) === 10 && await existencia(A, P2) === 5, "al aprobarlo entran 10 y 5 piezas");

console.log("Captura complementaria");
const c1 = (await uno(U.enc, `select piefirme.invm_contexto() as c`)).c;
ok(c1.complemento === true && c1.conteo !== CA && c1.sede === A, "con la sucursal ya autorizada se abre sola la complementaria (la pantalla muestra el aviso)");
const c2 = (await uno(U.enc, `select piefirme.invm_contexto() as c`)).c;
ok(c2.conteo === c1.conteo, "volver a entrar no abre otra");
ok((await uno(U.admin, `select corte_en is null as r from piefirme.conteos_fisicos where id = '${c1.conteo}'`)).r, "no detiene ventas (sin corte)");
ok((await uno(U.admin, `select piefirme.invm_sedes_trabajo() as r`)).r.sedes.find((s) => s.id === A).conteo_abierto === true, "521: la sucursal autorizada aparece con captura disponible");

await capturar(c1.conteo, c1.zona, P1, 3);
await como(U.admin, `select piefirme.inventario_inicial_aplicar_producto('${c1.conteo}', '${P1}')`);
ok(await existencia(A, P1) === 13, "aplicar por producto SUMA: 10 + 3 = 13");
await como(U.admin, `select piefirme.inventario_inicial_aplicar_producto('${c1.conteo}', '${P1}')`);
ok(await existencia(A, P1) === 13, "aplicar otra vez no duplica");
await capturar(c1.conteo, c1.zona, P1, 2);
await como(U.admin, `select piefirme.inventario_inicial_validar('${c1.conteo}', '${P1}')`);
ok(await existencia(A, P1) === 15, "si se capturan 2 más, validar suma solo esas 2 (15)");

await cerrarZonas(c1.conteo);
const ap = (await uno(U.admin, `select piefirme.conteo_inicial_aprobar('${c1.conteo}') as r`)).r;
ok(ap.puestos_en_cero === 0 && await existencia(A, P2) === 5, "aprobar NO pone en cero lo no contado (la plantilla sigue en 5)");
ok(await existencia(A, P1) === 15, "aprobar no vuelve a sumar lo ya aplicado");

console.log("Segunda complementaria");
const c3 = (await uno(U.enc, `select piefirme.invm_contexto() as c`)).c;
ok(c3.complemento === true && c3.conteo !== c1.conteo, "después de aprobar se puede abrir otra");
await capturar(c3.conteo, c3.zona, P2, 4);
await cerrarZonas(c3.conteo);
await falla(U.enc, `select piefirme.conteo_inicial_aprobar('${c3.conteo}')`, null, "la encargada no la aprueba");
await como(U.admin, `select piefirme.conteo_inicial_aprobar('${c3.conteo}')`);
ok(await existencia(A, P2) === 9 && await existencia(A, P1) === 15, "aprobar directo suma lo contado (5 + 4 = 9) y no toca lo demás");

console.log(fallos ? `\n✗ ${fallos} fallo(s)` : "\n✓ todo bien");
process.exit(fallos ? 1 : 0);
