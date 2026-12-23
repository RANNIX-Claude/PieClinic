// Prueba (PGlite) de la migración 563: Editar producto › Piezas por sucursal (permisos, motivo, kardex, bitácora, todo o nada).
//   node scripts/test-piezas-sucursal-local.mjs
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { ROOT } from "./lib/env.mjs";

const dir = path.join(ROOT, "migraciones");
const archivos = fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort().filter((f) => [parseInt(f, 10)].some((n) => n <= 337 || (n >= 342 && n <= 344) || (n >= 350 && n <= 357) || n === 362 || n === 363 || n === 364 || n === 365 || n === 366 || n === 492 || n === 563));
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

const fijar = (cambios, motivo = "Conteo físico", prod = P1) => `select piefirme.producto_piezas_fijar('${prod}', '${JSON.stringify(cambios)}'::jsonb, ${motivo == null ? "null" : `'${motivo}'`}) as r`;
const c = (sede_id, antes, piezas) => ({ sede_id, antes, piezas });
const ver = async () => (await como(U.admin, `select piefirme.producto_piezas('${P1}') as r`)).rows[0].r;

console.log("Con el inventario inicial abierto");
ok((await ver()).every((f) => /inventario inicial/.test(f.bloqueo)), "las sucursales salen bloqueadas con su porqué");
await falla(U.admin, fijar([c(A, 0, 3)]), "inventario inicial", "y la base lo rechaza");
await db.exec(`reset role; update piefirme.conteos_fisicos set estado = 'cancelado' where sede_id = '${A}'`);

console.log("Permisos");
for (const [u, n] of [[U.enc, "la encargada"], [U.sup, "la supervisora"], [null, "sin sesión"]]) {
  await falla(u, fijar([c(A, 0, 3)]), u ? "solo Administración" : null, `${n} no puede cambiar piezas`);
  await falla(u, `select piefirme.producto_piezas('${P1}')`, u ? "solo Administración" : null, `${n} no puede leerlas por aquí`);
}

console.log("Datos obligatorios");
await falla(U.admin, fijar([c(A, 0, 3)], "  "), "motivo", "sin motivo");
await falla(U.admin, fijar([c(A, 0, 3)], null), "motivo", "motivo nulo");
await falla(U.admin, fijar([]), "no hay cambios", "lista vacía");
for (const v of [-1, 1.5, null, 100000]) await falla(U.admin, fijar([c(A, 0, v)]), "número entero", `piezas = ${v}`);
await falla(U.admin, fijar([c(A, null, 3)]), "número entero", "sin decir cuántas veía");
await falla(U.admin, fijar([c(A, 0, 3), c(A, 0, 4)]), "repetida", "sucursal repetida");
await falla(U.admin, fijar([c(ORG, 0, 3)]), "sucursal no permitida", "sucursal de otra clínica o inexistente");
await falla(U.admin, fijar([c(A, 0, 3)], "Conteo físico", PV), "provisional", "producto provisional");

console.log("Todo o nada");
await falla(U.admin, fijar([c(A, 0, 3), c(B, 0, 2)]), "Sede B", "una sucursal bloqueada detiene el guardado completo");
ok((await existencia(A, P1)) === 0, "la otra no cambió");
await db.exec(`reset role; update piefirme.conteos_fisicos set estado = 'cancelado' where sede_id = '${B}'`);

console.log("Guardar");
const r = (await como(U.admin, fijar([c(A, 0, 3), c(B, 0, 8)]))).rows[0].r;
ok(r.cambiadas === 2 && (await existencia(A, P1)) === 3 && (await existencia(B, P1)) === 8, "cada sucursal queda con sus piezas");
ok(r.filas.length === 2 && r.filas.find((f) => f.sede_id === B).existencia === 8 && r.filas.every((f) => !f.bloqueo), "devuelve las piezas ya actualizadas");
await como(U.admin, fijar([c(B, 8, 5)], "Pieza dañada o perdida"));
ok((await existencia(B, P1)) === 5, "bajar de 8 a 5");
{
  const m = (await como(U.admin, `select tipo, cantidad::float8 q, nota, usuario_id from piefirme.movimientos_inventario where producto_id = '${P1}' and sede_id = '${B}' order by created_at, cantidad desc`)).rows;
  ok(m.length === 2 && m[0].q === 8 && m[1].q === -3 && m.every((x) => x.tipo === "ajuste" && x.usuario_id === U.admin) && m[1].nota.endsWith("Pieza dañada o perdida"), "el kardex guarda la diferencia, el motivo y quién");
  const b = (await como(U.admin, `select detalle from piefirme.bitacora where entidad = 'inventario_sede' and entidad_id = '${P1}' and sede_id = '${B}'`)).rows;
  ok(b.length === 2 && b.some((x) => Number(x.detalle.antes) === 8 && Number(x.detalle.despues) === 5), "la bitácora guarda antes y después");
}
const igual = (await como(U.admin, fijar([c(B, 5, 5)]))).rows[0].r;
ok(igual.cambiadas === 0, "sin diferencia no crea movimiento");
await falla(U.admin, fijar([c(B, 8, 9)]), "ahora hay 5", "si alguien movió piezas mientras tanto, no las pisa");
ok((await existencia(B, P1)) === 5, "y se quedan como estaban");
await db.exec(`reset role; insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, nota) values ('${ORG}', '${A}', '${P2}', 'ajuste', -2, 'prueba')`);
await como(U.admin, fijar([c(A, -2, 0)], "Corrección de captura", P2));
ok((await existencia(A, P2)) === 0, "una existencia negativa se puede llevar a cero");
const LOTE = "eeeeeeee-0000-0000-0000-000000000001";
await db.exec(`reset role; insert into piefirme.lotes_producto (id, organizacion_id, sede_id, producto_id, numero_lote) values ('${LOTE}', '${ORG}', '${A}', '${P2}', 'L1');
  insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, lote_id, tipo, cantidad, nota) values ('${ORG}', '${A}', '${P2}', '${LOTE}', 'ajuste', 2, 'prueba')`);
await falla(U.admin, fijar([c(A, 0, 4)], "Conteo físico", P2), "por lote", "con piezas por lote se manda a Mermas y conteos");
console.log(fallos ? `\n✗ ${fallos} fallo(s)` : "\n✓ todo bien");
process.exit(fallos ? 1 : 0);
