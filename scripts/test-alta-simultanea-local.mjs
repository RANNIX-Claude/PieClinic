// Prueba (PGlite) de la migración 456: con varias sucursales capturando a la vez, el ALTA vuelve a revisar al grabar por descripción, talla
// y monto (lo que otra sucursal dio de alta entre que se buscó y se grabó), y la búsqueda por nombre encuentra palabras sueltas.
//   node scripts/test-alta-simultanea-local.mjs        (SIN_456=1 corre contra la 455: debe fallar)
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { ROOT } from "./lib/env.mjs";

const dir = path.join(ROOT, "migraciones");
const archivos = fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort().filter((f) => parseInt(f, 10) <= (process.env.SIN_456 ? 455 : 457));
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
for (const f of archivos) { try { await db.exec(fs.readFileSync(path.join(dir, f), "utf8").replace(/create extension[^;]*;/gi, "")); } catch (e) { omitidas.push(`${f}: ${e.message.slice(0, 80)}`); if (f.startsWith("456_") || f.startsWith("455_") || f.startsWith("435_") || f.startsWith("430_") || f.startsWith("395_")) { console.error("✗ una migración necesaria no aplica:", e.message); process.exit(1); } } }
// PGlite no corre algunas migraciones de otros módulos (stubs incompletos); la 456 solo necesita productos, capturas e inventario móvil.
if (omitidas.length) console.log(`(${omitidas.length} migraciones de otros módulos no aplican en PGlite y se omiten)`);



const ORG = "11111111-1111-1111-1111-111111111111", A = "aaaaaaaa-0000-0000-0000-00000000000a", B = "bbbbbbbb-0000-0000-0000-00000000000b";
const U = { admin: "00000000-0000-0000-0000-0000000000a1", inv: "00000000-0000-0000-0000-0000000000b1", rec: "00000000-0000-0000-0000-0000000000c1" };
const P = { ferula: "99999999-0000-0000-0000-000000000001", banco: "99999999-0000-0000-0000-000000000002", rodillera: "99999999-0000-0000-0000-000000000003" };
await db.exec(`
  insert into auth.users (id, email) values ('${U.admin}', 'a@x'), ('${U.inv}', 'i@x'), ('${U.rec}', 'r@x');
  insert into piefirme.organizaciones (id, nombre, estado) values ('${ORG}', 'Org', 'activa');
  insert into piefirme.sedes (id, organizacion_id, clave, nombre) values ('${A}', '${ORG}', 'A', 'Pabellón'), ('${B}', '${ORG}', 'B', 'Centenario');
  insert into piefirme.perfiles (id, organizacion_id, rol, nombre, sedes) values ('${U.admin}', '${ORG}', 'administrador', 'Dueño', '{}'), ('${U.rec}', '${ORG}', 'operario', 'Operario', '{}');
  insert into piefirme.productos (id, organizacion_id, sku, codigo_barras, nombre, categoria, tipo, iva_tipo, estado, marca, talla) values
    ('${P.ferula}', '${ORG}', 'FS-CH', '7502276685712', 'FERULA STACK CON VELCRO, CAJA CON 5 PIEZAS CH', 'Ortopedia', 'venta', 'exento', 'activo', 'Super Confort', 'CH'),
    ('${P.banco}', '${ORG}', 'SC-404B', '7502276688799', 'BANCO PARA DUCHA DE TRANSFERENCIA', 'Ortopedia', 'venta', 'exento', 'activo', 'Super Confort', null),
    ('${P.rodillera}', '${ORG}', 'ROD-M', null, 'RODILLERA ELÁSTICA', 'Ortopedia', 'venta', 'exento', 'activo', 'Medipar', 'MED');
`);
let fallos = 0;
const como = async (uid, sql) => { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ""}', false); ${uid ? "set role authenticated;" : ""}`); return db.query(sql); };
const ok = (c, m) => { console.log(`  ${c ? "✓" : "✗"} ${m}`); if (!c) fallos++; };
const falla = async (uid, sql, frag, m) => { try { await como(uid, sql); ok(false, `${m} (no falló)`); } catch (e) { ok(!frag || e.message.includes(frag), `${m} → ${e.message.slice(0, 90)}`); } };
const uno = async (uid, sql) => { try { return (await como(uid, sql)).rows[0].r; } catch (e) { return { error: e.message }; } };

// inventarista de Pabellón con su conteo abierto (mismo camino que test-invm-local)
const liga = (await como(U.admin, `select piefirme.invm_liga_crear('${A}', 7) as r`)).rows[0].r;
await db.exec("reset role");
await db.query(`select piefirme.invm_liga_consumir('${liga.token}', '${U.inv}', 'Luis', '5512345678', 'i@x')`);
await como(U.admin, `select piefirme.invm_usuario_resolver('${U.inv}', true)`);
await como(U.admin, `select piefirme.invm_arrancar(false)`);
const ctx = await uno(U.inv, `select piefirme.invm_contexto() as r`);
ok(ctx?.sede === A, "el inventarista de Pabellón tiene su conteo abierto");
const capturasAntes = ((await db.exec("reset role"), await db.query(`select count(*)::int n from piefirme.conteo_capturas`))).rows[0].n;

// segundo inventarista, en Centenario (las dos sucursales capturan a la vez)
const U2 = "00000000-0000-0000-0000-0000000000b2";
await db.exec(`reset role; insert into auth.users (id, email) values ('${U2}', 'i2@x');`);
const liga2 = (await como(U.admin, `select piefirme.invm_liga_crear('${B}', 7) as r`)).rows[0].r;
await db.exec("reset role");
await db.query(`select piefirme.invm_liga_consumir('${liga2.token}', '${U2}', 'María', '5512345679', 'i2@x')`);
await como(U.admin, `select piefirme.invm_usuario_resolver('${U2}', true)`);
await como(U.admin, `select piefirme.invm_arrancar(false)`);
const ctx2 = await uno(U2, `select piefirme.invm_contexto() as r`);
ok(ctx2?.sede === B, "la inventarista de Centenario también tiene su conteo abierto");

console.log("Dos sucursales dan de alta el mismo producto casi al mismo tiempo");
const alta = (uid, cod, nombre, talla, precio, extra = "") => `select piefirme.invm_producto_nuevo(p_codigo => '${cod}', p_nombre => '${nombre}', p_cantidad => 3, p_talla => '${talla}', p_precio => ${precio}, p_categoria => 'Ortopedia'${extra}) as r`;
// 1) Centenario busca parecidos: todavía no hay nada
const antes = await uno(U2, `select piefirme.invm_parecidos('INT-C1', 'Faja sacro lumbar modelo 601', 'M', null, 450) as r`);
ok(Array.isArray(antes) && antes.length === 0, "Centenario busca: aún no hay parecidos");
// 2) mientras tanto Pabellón lo da de alta (sin código de barras, con su código interno)
const deA = await uno(U.inv, alta(U.inv, "INT-P1", "Faja Sacro Lumbar Mod 601", "MED", 450));
ok(deA?.estado === "provisional", "Pabellón da de alta la faja (talla MED, $450)");
// 3) Centenario graba SIN haber visto la de Pabellón: el servidor la detiene por descripción y monto
await falla(U2, alta(U2, "INT-C1", "Faja sacro lumbar modelo 601", "M", 450), "se parece al de", "Centenario graba la misma faja (M = MED, mismo precio) → se detiene y dice a cuál se parece");
const ahora = await uno(U2, `select piefirme.invm_parecidos('INT-C1', 'Faja sacro lumbar modelo 601', 'M', null, 450) as r`);
ok(ahora?.[0]?.id === deA.id && ahora[0].mismo_precio === true && ahora[0].precio_propuesto == 450 && ahora[0].capturado_en === "Pabellón", "al volver a buscar le aparece la de Pabellón: mismo precio, precio propuesto $450, capturada en Pabellón");
// otra talla u otro precio muy distinto = otro producto: no se detiene
const otraTalla = await uno(U2, alta(U2, "INT-C2", "Faja sacro lumbar modelo 601", "XG", 450));
ok(otraTalla?.estado === "provisional", "la misma faja en talla XG → es otro producto, se da de alta sin preguntar");
const otroPrecio = await uno(U2, alta(U2, "INT-C3", "Faja sacro lumbar modelo 601", "CH", 1200));
ok(otroPrecio?.estado === "provisional", "nombre igual pero sin otra en CH → se da de alta");
await falla(U2, alta(U2, "INT-C4", "Faja Sacro Lumbar 601", "MD", 460), "se parece al de", "precio cercano ($460 vs $450) → también se detiene");
const precioDistinto = await uno(U2, alta(U2, "INT-C5", "Faja Sacro Lumbar 601 reforzada", "M", 900));
ok(precioDistinto?.estado === "provisional", "misma talla pero el doble de precio → el monto dice que es otro, se da de alta");
// si la persona confirma que es otro, se da de alta
const confirmado = await uno(U2, alta(U2, "INT-C6", "Faja sacro lumbar modelo 601", "M", 450, ", p_confirmo_nuevo => true"));
ok(confirmado?.estado === "provisional", "si confirma «No, es otro producto» → se da de alta");
// el candado: las altas de la clínica van una tras otra
const fuente = (await db.exec("reset role"), await db.query(`select prosrc from pg_proc where proname = 'invm_producto_nuevo' and pronamespace = 'piefirme'::regnamespace`)).rows;
ok(fuente.length === 1 && /pg_advisory_xact_lock/.test(fuente[0].prosrc) && fuente[0].prosrc.indexOf("pg_advisory_xact_lock") < fuente[0].prosrc.indexOf("ya existe en el catálogo"), "una sola versión y toma el candado antes de revisar duplicados");

console.log("Clasificación obligatoria al dar de alta (457)");
const sinCat = (cod, cat) => `select piefirme.invm_producto_nuevo(p_codigo => '${cod}', p_nombre => 'Cojin lumbar especial', p_cantidad => 1, p_talla => 'Sin talla'${cat === undefined ? "" : `, p_categoria => ${cat}`}) as r`;
await falla(U2, sinCat("INT-K1"), "elige la categoría", "sin categoría → no se da de alta");
await falla(U2, sinCat("INT-K2", "''"), "elige la categoría", "categoría vacía → no se da de alta");
await falla(U2, sinCat("INT-K3", "'Por clasificar'"), "elige la categoría", "«Por clasificar» no vale como categoría");
await falla(U2, sinCat("INT-K4", "'Categoria Inventada'"), "no existe en el catálogo", "una categoría inventada (error de dedo) se rechaza");
const conCat = await uno(U2, sinCat("INT-K5", "'  ortopedia '"));
const filaK = (await db.exec("reset role"), await db.query(`select categoria from piefirme.productos where codigo_barras = 'INT-K5'`)).rows[0];
ok(conCat?.estado === "provisional" && filaK?.categoria === "Ortopedia", "con categoría se da de alta y queda con la escritura del catálogo («Ortopedia», no «  ortopedia »)");
const cats = await uno(U2, `select piefirme.invm_categorias() as r`);
ok(Array.isArray(cats) && cats.includes("Ortopedia") && !cats.includes("Por clasificar"), "la lista de categorías sale del catálogo y nunca incluye «Por clasificar»");
const unaVersion = (await db.query(`select count(*)::int n from pg_proc where proname = 'invm_producto_nuevo' and pronamespace = 'piefirme'::regnamespace`)).rows[0].n;
ok(unaVersion === 1, "queda una sola versión de invm_producto_nuevo (la de 17 argumentos)");

console.log("Búsqueda por nombre (cuando el código no está)");
const bn = async t => uno(U.inv, `select piefirme.invm_buscar_nombre('${t}') as r`);
const b1 = await bn("faja lumbar");
ok(Array.isArray(b1) && b1.some(x => x.id === deA.id), "«faja lumbar» encuentra «Faja Sacro Lumbar Mod 601» (palabras sueltas, en otro orden)");
const b2 = await bn("rodillera elastica medipar");
ok(b2?.[0]?.id === P.rodillera, "sin acentos y con la marca → la rodillera elástica");
const b3 = await bn("ferula stak velcro");
ok(b3?.[0]?.id === P.ferula, "una palabra mal leída de la etiqueta («stak») → igual encuentra la férula");
const b4 = await bn("crema pies");
ok(Array.isArray(b4) && b4.length === 0, "nada parecido → lista vacía");
ok(b1.find(x => x.id === deA.id)?.capturado_en === "Pabellón", "dice en qué sucursal ya se capturó");

console.log(fallos ? `\n✗ ${fallos} falla(s)` : "\nTodo en verde");
process.exit(fallos ? 1 : 0);
