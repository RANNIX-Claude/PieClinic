// Prueba (PGlite) de la migración 522: «¿No está? Darlo de alta» en Traspasos (producto nuevo o del catálogo sin existencia, motivo, permisos).
//   node scripts/test-traspaso-alta-local.mjs
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { ROOT } from "./lib/env.mjs";

const dir = path.join(ROOT, "migraciones");
const archivos = fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort().filter((f) => [parseInt(f, 10)].some((n) => n <= 337 || (n >= 342 && n <= 344) || (n >= 350 && n <= 357) || n === 362 || n === 363 || n === 364 || n === 365 || n === 366 || n === 492 || n === 522));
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

const alta = (args) => `select piefirme.traspaso_alta_producto(${args}) as r`;
const NUEVO = (extra = "") => `p_sede => '${A}', p_cantidad => 6, p_motivo => 'Producto omitido en el inventario inicial', p_nombre => 'Faja lumbar', p_categoria => 'Ortopedia', p_precio => 250${extra}`;

console.log("Con el inventario inicial abierto");
await falla(U.admin, alta(NUEVO()), "inventario inicial", "se rechaza: al aprobarlo, lo no contado quedaría en cero");
ok((await como(U.admin, `select count(*)::int n from piefirme.productos where nombre = 'Faja lumbar'`)).rows[0].n === 0, "no queda un producto a medias");
await db.exec(`reset role; update piefirme.conteos_fisicos set estado = 'cancelado' where sede_id = '${A}'`);

console.log("Permisos y datos obligatorios");
await falla(U.enc, alta(NUEVO()), "solo Administración", "la encargada no puede");
await falla(U.sup, alta(NUEVO()), "solo Administración", "la supervisora no puede");
await falla(U.admin, alta(NUEVO().replace("=> 6", "=> 0")), "cuántas piezas", "cero piezas");
await falla(U.admin, alta(NUEVO().replace("=> 6", "=> 1.5")), "cuántas piezas", "piezas con decimales");
await falla(U.admin, alta(NUEVO().replace("Producto omitido en el inventario inicial", "  ")), "motivo", "sin motivo");
await falla(U.admin, alta(NUEVO().replace("=> 250", "=> null")), "precio", "sin precio");
await falla(U.admin, alta(NUEVO(", p_codigo => '7501'")), "ya existe", "código que ya es de otro producto");

console.log("Producto nuevo");
const n = (await como(U.admin, alta(NUEVO(", p_codigo => '7509'")))).rows[0].r;
ok(n.nuevo === true && n.existencia === 6 && Number(n.precio) === 250 && n.codigo_barras === "7509", `devuelve el artículo listo para el paquete (${JSON.stringify(n)})`);
ok((await existencia(A, n.producto_id)) === 6, "6 piezas en el origen");
ok((await existencia(B, n.producto_id)) === 0, "nada en la otra sucursal");
{
  const m = (await como(U.admin, `select tipo, cantidad::numeric, nota from piefirme.movimientos_inventario where producto_id = '${n.producto_id}'`)).rows;
  ok(m.length === 1 && m[0].tipo === "ajuste" && m[0].nota === "Alta desde Traspasos: Producto omitido en el inventario inicial", `el motivo queda en el kardex («${m[0]?.nota}»)`);
  const b = (await como(U.admin, `select detalle from piefirme.bitacora where entidad = 'inventario_sede' and entidad_id = '${n.producto_id}'`)).rows;
  ok(b.length === 1 && b[0].detalle.motivo.startsWith("Producto omitido"), "y en la bitácora");
}

console.log("Producto que ya está en el catálogo");
const ex = (id, c = 3) => alta(`p_sede => '${A}', p_cantidad => ${c}, p_motivo => 'Producto omitido', p_producto => '${id}'`);
const c1 = (await como(U.admin, ex(P1))).rows[0].r;
ok(c1.nuevo === false && c1.producto_id === P1 && (await existencia(A, P1)) === 3, "solo le da existencia, no lo duplica");
await falla(U.admin, ex(P1), "ya tiene 3 pieza", "repetirlo no suma doble");
await falla(U.admin, ex(PV), "provisional", "un provisional sin completar no pasa");
await db.exec(`reset role; insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, nota) values ('${ORG}', '${A}', '${P2}', 'ajuste', -2, 'prueba')`);
await como(U.admin, ex(P2, 5));
ok((await existencia(A, P2)) === 5, "con existencia negativa (−2) queda en las 5 piezas que hay");

console.log("Se puede traspasar");
{
  const t = (await como(U.admin, `insert into piefirme.traspasos (organizacion_id, sede_origen_id, sede_destino_id) values ('${ORG}', '${A}', '${B}') returning id`)).rows[0].id;
  await como(U.admin, `insert into piefirme.traspaso_lineas (organizacion_id, traspaso_id, producto_id, cantidad_enviada) values ('${ORG}', '${t}', '${n.producto_id}', 2)`);
  await como(U.admin, `select piefirme.traspaso_enviar('${t}')`);
  ok((await existencia(A, n.producto_id)) === 4, "al enviar 2 quedan 4 en el origen");
}
console.log(fallos ? `\n✗ ${fallos} fallo(s)` : "\n✓ todo bien");
process.exit(fallos ? 1 : 0);
