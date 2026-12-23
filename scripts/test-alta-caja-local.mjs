// Prueba (PGlite) de las migraciones 561 y 562: «Agregar artículo» de Caja con listas, sin duplicados y dando existencia a lo que ya está en el catálogo.
//   node scripts/test-alta-caja-local.mjs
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
for (const f of archivos.filter((x) => !/^56[12]_/.test(x))) { try { await correr(f); } catch { await db.exec("rollback").catch(() => {}); omitidas++; } }
if (omitidas) console.log(`(${omitidas} migraciones de otros módulos no aplican en PGlite y se omiten)`);

const ORG = "11111111-1111-1111-1111-111111111111", OTRA = "22222222-2222-2222-2222-222222222222";
const CEN = "aaaaaaaa-0000-0000-0000-00000000000a", PAB = "aaaaaaaa-0000-0000-0000-00000000000b";
const ENC = "00000000-0000-0000-0000-0000000000a1", POD = "00000000-0000-0000-0000-0000000000a2", TIPO = "77777777-0000-0000-0000-000000000001", AJENO = "77777777-0000-0000-0000-000000000002";
const p = (n) => `99999999-0000-0000-0000-00000000000${n}`;
await db.exec(`
  insert into auth.users (id, email) values ('${ENC}', 'e@x'), ('${POD}', 'p@x');
  insert into piefirme.organizaciones (id, nombre, estado) values ('${ORG}', 'Org', 'activa'), ('${OTRA}', 'Otra', 'activa');
  insert into piefirme.sedes (id, organizacion_id, clave, nombre) values ('${CEN}', '${ORG}', 'A', 'Centenario'), ('${PAB}', '${ORG}', 'B', 'Pabellón');
  insert into piefirme.perfiles (id, organizacion_id, rol, nombre, sedes) values ('${ENC}', '${ORG}', 'encargado', 'Encargada', array['${CEN}']::uuid[]), ('${POD}', '${ORG}', 'podologo', 'Pod', array['${CEN}']::uuid[]);
  insert into piefirme.tipos_producto (id, organizacion_id, nombre) values ('${TIPO}', '${ORG}', 'Tipo de prueba'), ('${AJENO}', '${OTRA}', 'De otra');
  insert into piefirme.catalogos_clinica (organizacion_id, catalogo, clave, nombre, orden, editable) values ('${ORG}', 'talla_producto', 'md', 'MD', 1, true), ('${ORG}', 'color_producto', 'negro', 'Negro', 1, true) on conflict do nothing;
  insert into piefirme.productos (id, organizacion_id, sku, nombre, categoria, marca, tipo, iva_tipo, estado) values
    ('${p(1)}', '${ORG}', 'A-1', 'Andadera plegable', 'Movilidad', 'Medipar', 'venta', '16', 'activo'),
    ('${p(2)}', '${ORG}', 'A-2', 'Silla con negativo', 'Movilidad', 'Medipar', 'venta', '16', 'activo'),
    ('${p(3)}', '${ORG}', 'A-3', 'Con piezas', 'Movilidad', 'Medipar', 'venta', '16', 'activo'),
    ('${p(4)}', '${ORG}', 'A-4', 'Pausado', 'Movilidad', 'Medipar', 'venta', '16', 'pausado'),
    ('${p(5)}', '${ORG}', 'A-5', 'Sin precio', 'Movilidad', 'Medipar', 'venta', '16', 'activo');
  insert into piefirme.precios (organizacion_id, item_tipo, producto_id, vigente_desde, precio, tipo_precio) select '${ORG}', 'producto', id, current_date - 5, 900, 'fijo' from piefirme.productos where organizacion_id = '${ORG}' and sku <> 'A-5';
  insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, referencia_tipo, nota, fecha) values ('${ORG}', '${CEN}', '${p(2)}', 'ajuste', -1, 'prueba', 'x', now()), ('${ORG}', '${CEN}', '${p(3)}', 'ajuste', 4, 'prueba', 'x', now());
`);
await correr("561_alta_caja_listas_y_existentes.sql");
await correr("561_alta_caja_listas_y_existentes.sql");   // idempotente
await correr("562_foto_producto_desde_caja.sql");
await correr("562_foto_producto_desde_caja.sql");

let fallos = 0;
const ok = (c, m, extra = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${m}${c ? "" : ` ${extra}`}`); if (!c) fallos++; };
const como = (u) => db.exec(`select set_config('request.jwt.claim.sub', '${u}', false), set_config('request.jwt.claim.role', 'authenticated', false)`);
const alta = async (o) => {
  const k = Object.keys(o);
  try { return (await db.query(`select piefirme.producto_alta_en_caja(${k.map((x, i) => `${x} => $${i + 1}`).join(", ")}) r`, Object.values(o))).rows[0].r; } catch (e) { return { error: e.message }; }
};
const exist = async (id, sede = CEN) => Number((await db.query("select existencia e from piefirme.inventario_sede where producto_id = $1 and sede_id = $2", [id, sede])).rows[0]?.e ?? 0);
const cuantos = async () => Number((await db.query("select count(*) n from piefirme.productos")).rows[0].n);
const falla = async (o, re, m) => { const n = await cuantos(), r = await alta(o); ok(re.test(r.error ?? "") && (await cuantos()) === n, m, JSON.stringify(r)); };
await como(ENC);
const nuevo = { p_sede: CEN, p_nombre: "Bastón de cuatro puntas", p_categoria: "Movilidad", p_precio: 350, p_cantidad: 2, p_marca: "Medipar", p_talla: "MD", p_color: "Negro", p_tipo_producto: TIPO };

let r = await alta({ p_sede: CEN, p_producto: p(1), p_cantidad: 3 });
ok(!r.error && r.nuevo === false && Number(r.precio) === 900 && (await exist(p(1))) === 3, "ya en catálogo con cero: entran 3 y conserva su precio", JSON.stringify(r));
ok((await exist(p(1), PAB)) === 0, "la otra sucursal no se mueve");
r = await alta({ p_sede: CEN, p_producto: p(2), p_cantidad: 1 }); ok(!r.error && (await exist(p(2))) === 1, "con −1 registrado y 1 contada queda en 1", JSON.stringify(r) + (await exist(p(2))));
await falla({ p_sede: CEN, p_producto: p(1), p_cantidad: 3 }, /ya tiene 3 pieza/, "dos clics no suman doble"); ok((await exist(p(1))) === 3, "sigue en 3");
await falla({ p_sede: CEN, p_producto: p(3), p_cantidad: 1 }, /ya tiene 4/, "con piezas no se vuelve a dar de alta");
await falla({ p_sede: CEN, p_producto: p(4), p_cantidad: 1 }, /no está a la venta/, "pausado no entra");
await falla({ p_sede: CEN, p_producto: p(5), p_cantidad: 1 }, /no tiene precio/, "sin precio no entra");
await falla({ p_sede: PAB, p_producto: p(1), p_cantidad: 1 }, /sucursal no permitida/, "no mete piezas en una sucursal ajena");
await falla({ p_sede: CEN, p_producto: p(1), p_cantidad: 0 }, /cuántas piezas/, "pide piezas enteras");
await falla({ ...nuevo, p_categoria: "Loquesea" }, /línea de la lista/, "línea inventada, no");
await falla({ ...nuevo, p_marca: "Marcainventada" }, /marca de la lista/, "marca inventada, no");
await falla({ ...nuevo, p_talla: "medianita" }, /talla de la lista/, "talla inventada, no");
await falla({ ...nuevo, p_color: "negrito" }, /color de la lista/, "color inventado, no");
await falla({ ...nuevo, p_tipo_producto: AJENO }, /tipo de producto de la lista/, "tipo de otra clínica, no");
r = await alta(nuevo);
const g = r.id && (await db.query("select tipo_producto_id t, talla, color, marca from piefirme.productos where id = $1", [r.id])).rows[0];
ok(!r.error && r.nuevo === true && g.t === TIPO && g.talla === "MD" && Number(r.precio) === 350 && (await exist(r.id)) === 2, "nuevo: queda con tipo, precio y 2 piezas", JSON.stringify(r));
await falla({ ...nuevo, p_nombre: "BASTON de cuatro puntas " }, /ya está en el catálogo/, "el mismo producto no se crea dos veces");
const { p_tipo_producto, ...viejo } = { ...nuevo, p_nombre: "Desde la pantalla anterior" };
r = await alta(viejo); ok(!r.error, "la pantalla anterior sigue funcionando", JSON.stringify(r));
const b = (await db.query("select usuario_id u, detalle d from piefirme.bitacora where entidad = 'inventario_sede' and entidad_id = $1", [p(2)])).rows[0];
ok(b?.u === ENC && b.d.antes === -1 && b.d.despues === 1, "la bitácora dice quién, cuántas había y cuántas quedaron", JSON.stringify(b));
const foto = async (prod, ruta, sede = CEN) => { try { return (await db.query("select piefirme.producto_foto_caja($1, $2, $3) r", [sede, prod, ruta])).rows[0].r; } catch (e) { return { error: e.message }; } };
const F1 = `${ORG}/${CEN}/caja/a1.jpg`, F2 = `${ORG}/${CEN}/caja/a2.jpg`;
await db.exec("set session_replication_role = replica"); await db.query("insert into storage.objects (bucket_id, name) values ('pf-inventario-movil', $1), ('pf-inventario-movil', $2)", [F1, F2]); await db.exec("set session_replication_role = origin");
r = await foto(p(1), F1); ok(!r.error && (await db.query("select foto_inventario_path f from piefirme.productos where id = $1", [p(1)])).rows[0].f === F1, "la foto queda ligada al producto", JSON.stringify(r));
r = await foto(p(1), F2); ok(/ya tiene foto/.test(r.error ?? ""), "no reemplaza una foto que ya existe", JSON.stringify(r));
r = await foto(p(2), `${ORG}/${CEN}/caja/noexiste.jpg`); ok(/no se subió bien/.test(r.error ?? ""), "sin archivo subido no se liga", JSON.stringify(r));
r = await foto(p(2), `${OTRA}/${CEN}/caja/a1.jpg`); ok(/no se subió bien/.test(r.error ?? ""), "ruta de otra clínica, no", JSON.stringify(r));
r = await foto(p(2), F2, PAB); ok(/sucursal no permitida/.test(r.error ?? ""), "sucursal ajena, no", JSON.stringify(r));
await como(POD); r = await foto(p(2), F2); ok(/solo Administración/.test(r.error ?? ""), "un podólogo no pone fotos", JSON.stringify(r));
await falla({ p_sede: CEN, p_producto: p(1), p_cantidad: 1 }, /solo Administración/, "un podólogo no agrega artículos");
console.log(fallos ? `\n${fallos} fallo(s)` : "\nTodo bien"); process.exit(fallos ? 1 : 0);
