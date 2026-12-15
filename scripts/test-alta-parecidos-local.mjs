// Prueba (PGlite) de la migración 455: antes de dar de alta un producto nuevo en el inventario móvil se buscan los parecidos del catálogo
// del grupo (invm_parecidos) y un código casi igual a uno existente no se da de alta sin confirmar que es otro producto.
//   node scripts/test-alta-parecidos-local.mjs        (SIN_455=1 corre contra la versión anterior: debe fallar)
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { ROOT } from "./lib/env.mjs";

const dir = path.join(ROOT, "migraciones");
const archivos = fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort().filter((f) => parseInt(f, 10) <= (process.env.SIN_455 ? 454 : 455));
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
for (const f of archivos) { try { await db.exec(fs.readFileSync(path.join(dir, f), "utf8").replace(/create extension[^;]*;/gi, "")); } catch (e) { omitidas.push(`${f}: ${e.message.slice(0, 80)}`); if (f.startsWith("455_") || f.startsWith("435_") || f.startsWith("430_") || f.startsWith("395_")) { console.error("✗ una migración necesaria no aplica:", e.message); process.exit(1); } } }
// PGlite no corre algunas migraciones de otros módulos (stubs incompletos); la 455 solo necesita productos, capturas e inventario móvil.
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

console.log("Código parecido");
const cp = async (a, b) => (await db.query(`select piefirme_app.codigo_parecido('${a}', '${b}') r`)).rows[0]?.r;
ok(await cp("7502276685712", "502276685712") === true, "le falta el 7 inicial → parecido");
ok(await cp("7502276688799", "]C17502276688799") === true, "prefijo del lector ]C1 → parecido");
ok(await cp("00750", "750") === true, "ceros a la izquierda → parecido");
ok(await cp("7502276685712", "7502276685729") === false, "otro código del mismo fabricante → NO parecido");
ok(await cp("INT-ABC", "INT-ABD") === false, "códigos internos distintos → NO parecido");

console.log("Parecidos del catálogo (¿Es alguno de estos?)");
const p1 = await uno(U.inv, `select piefirme.invm_parecidos('502276685712', 'Ferula para dedo stack con velcro', 'CH', null) as r`);
ok(Array.isArray(p1) && p1[0]?.id === P.ferula && p1[0]?.motivo === "Código casi igual" && p1[0]?.misma_talla === true, "código sin el 7 → la férula CH del catálogo, misma talla");
const p2 = await uno(U.inv, `select piefirme.invm_parecidos(']C17502276688799', 'Silla ducha') as r`);
ok(Array.isArray(p2) && p2[0]?.id === P.banco, "código con prefijo del lector → el banco para ducha");
const p3 = await uno(U.inv, `select piefirme.invm_parecidos('INT-XYZ', 'Rodillera elastica', 'M', 'medipar') as r`);
ok(Array.isArray(p3) && p3[0]?.id === P.rodillera && p3[0]?.motivo === "Nombre parecido" && p3[0]?.misma_talla === true, "producto sin código → la rodillera por nombre (MED = M)");
const p4 = await uno(U.inv, `select piefirme.invm_parecidos('INT-XYZ', 'Crema hidratante de pies') as r`);
ok(Array.isArray(p4) && p4.length === 0, "nada parecido → lista vacía (se da de alta directo)");
await falla(U.rec, `select piefirme.invm_parecidos('7501', 'x')`, null, "quien no captura inventario no consulta parecidos");

console.log("Alta de producto nuevo");
const nuevo = (cod, extra = "") => `select piefirme.invm_producto_nuevo(p_codigo => '${cod}', p_nombre => 'Ferula para dedo stack', p_cantidad => 1, p_talla => 'CH'${extra}) as r`;
await falla(U.inv, nuevo("502276685712"), "se parece al de", "código casi igual sin confirmar → no se da de alta y dice a cuál se parece");
await falla(U.inv, nuevo("7502276685712", ", p_confirmo_nuevo => true"), "ya existe", "código idéntico → nunca se da de alta, aunque se confirme");
const conf = await uno(U.inv, nuevo("502276685712", ", p_confirmo_nuevo => true"));
ok(conf?.estado === "provisional", "confirmado como otro producto → se da de alta");
const libre = await uno(U.inv, `select piefirme.invm_producto_nuevo(p_codigo => 'INT-NUEVO1', p_nombre => 'Crema hidratante', p_cantidad => 2, p_talla => 'Sin talla') as r`);
ok(libre?.estado === "provisional", "sin parecidos y sin el parámetro nuevo (como la cola sin señal) → se da de alta igual");
ok(((await db.exec("reset role"), await db.query(`select count(*)::int n from piefirme.conteo_capturas`))).rows[0].n === capturasAntes + 2, "solo se agregan las dos capturas nuevas; lo ya capturado no cambia");
ok((await db.exec("reset role"), await db.query(`select count(*)::int n from pg_proc where proname = 'invm_producto_nuevo' and pronamespace = 'piefirme'::regnamespace`)).rows[0].n === 1, "queda una sola versión de invm_producto_nuevo");

console.log(fallos ? `\n✗ ${fallos} falla(s)` : "\nTodo en verde");
process.exit(fallos ? 1 : 0);
