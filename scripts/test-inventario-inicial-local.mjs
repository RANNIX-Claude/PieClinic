// Prueba (PGlite) de la migración 365: inventario inicial consolidado (vista, aplicar) y alta de producto sin código (código interno).
//   node scripts/test-inventario-inicial-local.mjs
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { ROOT } from "./lib/env.mjs";

const dir = path.join(ROOT, "migraciones");
const archivos = fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort().filter((f) => [parseInt(f, 10)].some((n) => n <= 337 || (n >= 342 && n <= 344) || (n >= 350 && n <= 357) || n === 362 || n === 363 || n === 364 || n === 365 || n === 366));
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

console.log("Consolidado");
{
  const r = (await como(U.admin, `select sede_nombre, sku, piezas::numeric, precio_aplicar::numeric, importe::numeric, importe_costo::numeric from piefirme.prp_inventario_inicial order by sede_nombre, sku`)).rows;
  ok(r.length === 4, `el administrador ve las 4 líneas capturadas por las 2 sucursales (${r.length})`);
  const a1 = r.find((x) => x.sede_nombre === "Centenario" && x.sku === "SKU-1");
  ok(Number(a1.piezas) === 10 && Number(a1.precio_aplicar) === 120 && Number(a1.importe) === 1200, "Centenario · bastón: 10 pzas × precio propuesto 120 = 1,200");
  ok(Number(a1.importe_costo) === 600, "el costo (10 × 60) lo ve el administrador");
  const a2 = r.find((x) => x.sede_nombre === "Centenario" && x.sku === "SKU-2");
  ok(Number(a2.importe) === 250, "sin precio propuesto se valúa al precio vigente (5 × 50 = 250)");
}
ok((await como(U.sup, `select count(*)::int n from piefirme.prp_inventario_inicial`)).rows[0].n === 2, "la supervisora lo ve solo de su sucursal (solo lectura)");
ok((await como(U.enc, `select count(*)::int n from piefirme.prp_inventario_inicial`)).rows[0].n === 0, "la encargada NO ve el consolidado (lleva costos)");
await falla(U.enc, `select piefirme.inventario_inicial_aplicar()`, "solo Administración", "la encargada no aplica");
await falla(U.sup, `select piefirme.inventario_inicial_aplicar()`, "solo Administración", "la supervisora no aplica");

console.log("Aplicar");
const ap = (await como(U.admin, `select piefirme.inventario_inicial_aplicar() as r`)).rows[0].r;
const sA = ap.sedes.find((x) => x.sede === "Centenario"), sB = ap.sedes.find((x) => x.sede === "Sede B");
ok(sA?.estado === "aplicada", `Centenario se aplica (${JSON.stringify(sA)})`);
ok(sB?.estado === "bloqueada" && sB.provisionales === 1, "Sede B queda bloqueada: tiene 1 producto provisional sin completar");
ok((await existencia(A, P1)) === 10 && (await existencia(A, P2)) === 5, "la existencia de Centenario entró a inventario_sede (10 y 5)");
ok((await existencia(B, P1)) === 0, "Sede B no se tocó");
{
  const p = (await como(U.admin, `select precio::numeric from piefirme.precios where producto_id = '${P1}' and item_tipo = 'producto' order by vigente_desde desc limit 1`)).rows[0].precio;
  ok(Number(p) === 120, "el precio del catálogo se actualizó a 120 con el precio propuesto");
  const e = (await como(U.admin, `select count(*)::int n from piefirme.inv_precios_observados where estado = 'aprobado'`)).rows[0].n;
  ok(e >= 1, "la propuesta de precio quedó aprobada");
}
{ const r = (await como(U.admin, `select estado from piefirme.conteos_fisicos where id = 'c0000000-0000-0000-0000-00000000000a'`)).rows[0]; ok(r.estado === "autorizado", "el conteo de Centenario quedó autorizado"); }
const ap2 = (await como(U.admin, `select piefirme.inventario_inicial_aplicar() as r`)).rows[0].r;
ok(ap2.sedes.length === 1 && ap2.sedes[0].estado === "bloqueada", "al repetir, Centenario ya no se vuelve a aplicar (solo queda la bloqueada)");
ok((await existencia(A, P1)) === 10, "la existencia no se duplicó");

console.log("Alta de producto sin código de barras");
const alta = (await como(U.admin, `select piefirme.producto_alta_interno('Calcetín artesanal', 'Cuidado en casa', 85, 'Artesanías Oaxaca', 'C-12', 'Azul', 'M', 40, '16', 'Tejido a mano') as r`)).rows[0].r;
ok(/^2\d{12}$/.test(alta.codigo_barras), `código interno de 13 dígitos que empieza con 2 (${alta.codigo_barras})`);
{
  const d = alta.codigo_barras, c = [...d.slice(0, 12)].reduce((s, x, i) => s + Number(x) * (i % 2 ? 3 : 1), 0);
  ok((10 - (c % 10)) % 10 === Number(d[12]), "dígito verificador EAN-13 correcto");
  const p = (await como(U.admin, `select estado, sku, modelo, color, talla, costo_promedio::numeric c from piefirme.productos where id = '${alta.id}'`)).rows[0];
  ok(p.estado === "activo" && p.sku === `INT-${d}` && p.modelo === "C-12" && p.talla === "M" && Number(p.c) === 40, "queda activo con SKU INT-, modelo, talla y costo");
  const pr = (await como(U.admin, `select precio::numeric p from piefirme.precios where producto_id = '${alta.id}'`)).rows[0];
  ok(Number(pr.p) === 85, "queda con precio de venta 85");
  const pc = (await como(U.admin, `select (piefirme.producto_por_codigo('${d}')) as r`)).rows[0].r;
  ok(pc && pc.nombre === "Calcetín artesanal", "producto_por_codigo lo encuentra (Caja, traspasos y etiquetas lo leen)");
}
const alta2 = (await como(U.admin, `select piefirme.producto_alta_interno('Calcetín 2', 'Cuidado en casa', 90) as r`)).rows[0].r;
ok(alta2.codigo_barras !== alta.codigo_barras, "cada alta genera un código distinto");
const enc1 = (await como(U.enc, `select piefirme.producto_alta_interno('Pomada nueva', 'Ortopedia', 120, p_codigo => '7501234567890') as r`)).rows[0].r;
ok(enc1.codigo_barras === '7501234567890' && enc1.sku === 'INT-7501234567890', "la encargada da de alta desde Caja conservando el código escaneado");
await falla(U.enc, `select piefirme.producto_alta_interno('Otra', 'Ortopedia', 5, p_codigo => '7501234567890')`, "ya existe", "no se duplica un código existente");
await falla(U.sup, `select piefirme.producto_alta_interno('X', 'Ortopedia', 10)`, "solo Administración", "la supervisora no da de alta productos");
await falla(U.admin, `select piefirme.producto_alta_interno('X', 'Ortopedia', 0)`, "precio", "exige precio mayor que cero");
await falla(U.admin, `select piefirme.producto_alta_interno('X', 'Por clasificar', 10)`, "línea", "exige una línea real");

console.log(fallos ? `\n✗ ${fallos} falla(s)` : "\nTodo en verde");
process.exit(fallos ? 1 : 0);

