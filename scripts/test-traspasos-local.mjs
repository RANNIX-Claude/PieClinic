// Prueba de comportamiento (PGlite) de la migración 364: traspasos entre tiendas (solicitar → atender → enviar → recibir partida por partida → resolver diferencias).
//   node scripts/test-traspasos-local.mjs
// Recorre: visibilidad por rol, palomeo obligatorio, diferencia formal, resolución (llegó después / regresa al origen / pérdida) y monitoreo del supervisor.
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { ROOT } from "./lib/env.mjs";

const dir = path.join(ROOT, "migraciones");
const archivos = fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort().filter((f) => [parseInt(f, 10)].some((n) => n <= 337 || (n >= 342 && n <= 344) || (n >= 350 && n <= 357) || n === 362 || n === 363 || n === 364));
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
const A = "aaaaaaaa-0000-0000-0000-00000000000a", B = "bbbbbbbb-0000-0000-0000-00000000000b", C = "cccccccc-0000-0000-0000-00000000000c";
const U = { admin: "00000000-0000-0000-0000-0000000000a1", encA: "00000000-0000-0000-0000-0000000000e1", encB: "00000000-0000-0000-0000-0000000000e2", encC: "00000000-0000-0000-0000-0000000000e3",
  opB: "00000000-0000-0000-0000-0000000000c2", sup: "00000000-0000-0000-0000-0000000000d1" };
const P1 = "99999999-0000-0000-0000-000000000001", P2 = "99999999-0000-0000-0000-000000000002";
await db.exec(`
  insert into auth.users (id, email) values ('${U.admin}', 'a@x'), ('${U.encA}', 'ea@x'), ('${U.encB}', 'eb@x'), ('${U.encC}', 'ec@x'), ('${U.opB}', 'ob@x'), ('${U.sup}', 's@x');
  insert into piefirme.organizaciones (id, nombre, estado) values ('${ORG}', 'Org', 'activa');
  insert into piefirme.sedes (id, organizacion_id, clave, nombre) values ('${A}', '${ORG}', 'A', 'Centenario'), ('${B}', '${ORG}', 'B', 'Sede B'), ('${C}', '${ORG}', 'C', 'Sede C');
  insert into piefirme.perfiles (id, organizacion_id, rol, nombre, sedes) values
    ('${U.admin}', '${ORG}', 'administrador', 'Dueño', '{}'),
    ('${U.encA}', '${ORG}', 'encargado', 'Encargada A', array['${A}']::uuid[]), ('${U.encB}', '${ORG}', 'encargado', 'Encargada B', array['${B}']::uuid[]),
    ('${U.encC}', '${ORG}', 'encargado', 'Encargada C', array['${C}']::uuid[]), ('${U.opB}', '${ORG}', 'operario', 'Operario B', array['${B}']::uuid[]),
    ('${U.sup}', '${ORG}', 'supervisor', 'Supervisora', array['${B}']::uuid[]);
  insert into piefirme.productos (id, organizacion_id, sku, codigo_barras, nombre, categoria, tipo, iva_tipo, estado) values
    ('${P1}', '${ORG}', 'SKU-1', '7501', 'Bastón', 'Ortopedia', 'venta', 'exento', 'activo'), ('${P2}', '${ORG}', 'SKU-2', '7502', 'Plantilla', 'Ortopedia', 'venta', 'exento', 'activo');
  insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, costo_unitario) values
    ('${ORG}', '${A}', '${P1}', 'compra', 50, 10), ('${ORG}', '${A}', '${P2}', 'compra', 30, 20);
`);

let fallos = 0;
const como = async (uid, sql) => { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ""}', false); ${uid ? "set role authenticated;" : ""}`); return db.query(sql); };
const ok = (c, m) => { console.log(`  ${c ? "✓" : "✗"} ${m}`); if (!c) fallos++; };
const falla = async (uid, sql, frag, m) => { try { await como(uid, sql); ok(false, `${m} (no falló)`); } catch (e) { ok(!frag || e.message.includes(frag), `${m} → ${e.message.slice(0, 90)}`); } };
const existencia = async (sede, prod) => Number((await como(U.admin, `select coalesce((select existencia from piefirme.inventario_sede where sede_id = '${sede}' and producto_id = '${prod}'), 0) as e`)).rows[0].e);

console.log("Solicitud");
await falla(U.opB, `select piefirme.traspaso_solicitar('${A}', '${B}', current_date, '[{"producto_id":"${P1}","cantidad":21}]'::jsonb)`, "sin permiso", "el operario no solicita traspasos");
const idT = (await como(U.encB, `select piefirme.traspaso_solicitar('${A}', '${B}', current_date, '[{"producto_id":"${P1}","cantidad":21},{"producto_id":"${P2}","cantidad":5}]'::jsonb, 'para el sábado') as id`)).rows[0].id;
ok(!!idT, "la encargada de B solicita a Centenario (A)");
await falla(U.encC, `select piefirme.traspaso_solicitar('${A}', '${B}', current_date, '[{"producto_id":"${P1}","cantidad":1}]'::jsonb)`, "tu sucursal", "otra encargada no solicita para una sucursal ajena");

console.log("Quién lo ve");
ok((await como(U.encB, `select count(*)::int n from piefirme.prp_traspasos`)).rows[0].n === 1, "la encargada de B lo ve");
ok((await como(U.encA, `select count(*)::int n from piefirme.prp_traspasos`)).rows[0].n === 1, "la encargada de A (que surte) lo ve");
ok((await como(U.encC, `select count(*)::int n from piefirme.prp_traspasos`)).rows[0].n === 0, "la encargada de C NO lo ve");
ok((await como(U.opB, `select count(*)::int n from piefirme.prp_traspasos`)).rows[0].n === 0, "el operario de B NO lo ve");
ok((await como(U.sup, `select count(*)::int n from piefirme.prp_traspasos`)).rows[0].n === 1, "la supervisora (sede B) lo monitorea");
ok((await como(U.admin, `select count(*)::int n from piefirme.prp_traspasos`)).rows[0].n === 1, "el propietario lo ve");
{ const r = await como(U.sup, `update piefirme.traspasos set comentarios = 'x' where id = '${idT}' returning id`); ok(r.rows.length === 0, "el UPDATE de la supervisora no toca ninguna fila"); }

console.log("Atender y enviar (Centenario)");
await falla(U.encB, `select piefirme.traspaso_atender('${idT}')`, "sucursal que surte", "la que pide no atiende su propia solicitud");
const lin = (await como(U.encA, `select id, producto_id from piefirme.prp_traspaso_lineas where traspaso_id = '${idT}'`)).rows;
const l1 = lin.find((x) => x.producto_id === P1).id, l2 = lin.find((x) => x.producto_id === P2).id;
await como(U.encA, `select piefirme.traspaso_atender('${idT}', '[{"linea_id":"${l1}","cantidad":20}]'::jsonb)`);
ok((await como(U.encA, `select unidades::int u, estado from piefirme.prp_traspasos where id = '${idT}'`)).rows[0].u === 25, "surtió 20 de los 21 solicitados (25 unidades en total)");
await falla(U.opB, `select piefirme.traspaso_enviar('${idT}')`, null, "el operario no envía");
await como(U.encA, `select piefirme.traspaso_enviar('${idT}')`);
ok((await existencia(A, P1)) === 30 && (await existencia(A, P2)) === 25, "al enviar se descarga Centenario");
ok((await existencia(B, P1)) === 0, "la sucursal B todavía no recibe nada");

console.log("Recepción partida por partida");
await falla(U.encB, `select piefirme.traspaso_recibir('${idT}')`, "palomea", "sin lista de partidas no se recibe");
await falla(U.encB, `select piefirme.traspaso_recibir('${idT}', '[{"linea_id":"${l1}","cantidad_recibida":20}]'::jsonb)`, "faltan partidas", "falta palomear una partida");
await falla(U.encB, `select piefirme.traspaso_recibir('${idT}', '[{"linea_id":"${l1}","cantidad_recibida":18},{"linea_id":"${l2}","cantidad_recibida":5}]'::jsonb)`, "motivo", "lo que llega de menos exige motivo");
await falla(U.encB, `select piefirme.traspaso_recibir('${idT}', '[{"linea_id":"${l1}","cantidad_recibida":25},{"linea_id":"${l2}","cantidad_recibida":5}]'::jsonb)`, "entre 0 y lo enviado", "no se recibe más de lo enviado");
await falla(U.encC, `select piefirme.traspaso_recibir('${idT}', '[]'::jsonb)`, null, "otra sucursal no recibe");
await falla(U.encA, `select piefirme.traspaso_recibir('${idT}', '[{"linea_id":"${l1}","cantidad_recibida":18,"motivo":"x"},{"linea_id":"${l2}","cantidad_recibida":5}]'::jsonb)`, "encargada de la sucursal que recibe", "quien envía no recibe");
const est = (await como(U.encB, `select piefirme.traspaso_recibir('${idT}', '[{"linea_id":"${l1}","cantidad_recibida":18,"motivo":"caja abierta, faltaron 2"},{"linea_id":"${l2}","cantidad_recibida":5}]'::jsonb) as r`)).rows[0].r;
ok(est === "recibido_con_diferencias", "recibido con diferencias (llegaron 18 de 20)");
ok((await existencia(B, P1)) === 18 && (await existencia(B, P2)) === 5, "se carga a la sucursal que recibe solo lo recibido");
{ const r = (await como(U.admin, `select diferencias_abiertas::int d, partidas_con_diferencia::int p from piefirme.prp_traspasos where id = '${idT}'`)).rows[0]; ok(r.d === 1 && r.p === 1, "queda 1 diferencia abierta"); }

console.log("Formalizar la diferencia (faltaron 2)");
await falla(U.encB, `select piefirme.traspaso_resolver_diferencia('${l1}', 'perdida', 1, 'se perdió')`, "solo Administración", "la encargada no asume pérdidas");
await falla(U.encC, `select piefirme.traspaso_resolver_diferencia('${l1}', 'llego_despues', 1, 'llegó')`, "sin permiso", "otra sucursal no resuelve");
await falla(U.sup, `select piefirme.traspaso_resolver_diferencia('${l1}', 'llego_despues', 1, 'llegó')`, "sin permiso", "la supervisora solo monitorea");
await falla(U.encB, `select piefirme.traspaso_resolver_diferencia('${l1}', 'llego_despues', 1, '')`, "nota", "la nota es obligatoria");
await falla(U.encB, `select piefirme.traspaso_resolver_diferencia('${l1}', 'llego_despues', 3, 'llegó')`, "pendiente", "no se resuelve más de lo pendiente");
await como(U.encB, `select piefirme.traspaso_resolver_diferencia('${l1}', 'llego_despues', 1, 'llegó 1 con el siguiente paquete')`);
ok((await existencia(B, P1)) === 19, "«llegó después»: entra 1 a la sucursal que recibe");
{ const r = (await como(U.admin, `select pendiente_diferencia::int p, cantidad_resuelta::int r from piefirme.prp_traspaso_lineas where id = '${l1}'`)).rows[0]; ok(r.p === 1 && r.r === 1, "queda 1 pendiente y 1 resuelto"); }
ok((await como(U.admin, `select diferencias_cerradas_en is null as ab from piefirme.prp_traspasos where id = '${idT}'`)).rows[0].ab, "el traspaso sigue con diferencia abierta");
await como(U.encA, `select piefirme.traspaso_resolver_diferencia('${l1}', 'regresa_origen', 1, 'Centenario la encontró en la bodega')`);
ok((await existencia(A, P1)) === 31, "«regresa al origen»: vuelve 1 a Centenario");
{ const r = (await como(U.admin, `select diferencias_abiertas::int d, diferencias_cerradas_en is not null as c from piefirme.prp_traspasos where id = '${idT}'`)).rows[0]; ok(r.d === 0 && r.c, "sin diferencias abiertas: se cierra"); }
ok((await como(U.admin, `select count(*)::int n from piefirme.mermas where traspaso_id = '${idT}' and estado = 'autorizada'`)).rows[0].n === 1, "la reclamación quedó atendida");
await falla(U.admin, `select piefirme.traspaso_resolver_diferencia('${l1}', 'perdida', 1, 'otra')`, null, "ya no queda nada por resolver");
await falla(null, `update piefirme.traspaso_resoluciones set nota = 'x'`, null, "las resoluciones no se editan (ni con acceso total)");
{ const r = (await como(U.encC, `select count(*)::int n from piefirme.traspaso_resoluciones`)).rows[0].n; ok(r === 0, "la encargada de C no ve las resoluciones"); }

console.log("Pérdida asumida por Administración");
const id2 = (await como(U.encB, `select piefirme.traspaso_solicitar('${A}', '${B}', current_date, '[{"producto_id":"${P2}","cantidad":10}]'::jsonb) as id`)).rows[0].id;
await como(U.encA, `select piefirme.traspaso_atender('${id2}')`); await como(U.encA, `select piefirme.traspaso_enviar('${id2}')`);
const l3 = (await como(U.encB, `select id from piefirme.prp_traspaso_lineas where traspaso_id = '${id2}'`)).rows[0].id;
await como(U.encB, `select piefirme.traspaso_recibir('${id2}', '[{"linea_id":"${l3}","cantidad_recibida":7,"motivo":"se dañaron 3"}]'::jsonb)`);
const antes = [await existencia(A, P2), await existencia(B, P2)];
await como(U.admin, `select piefirme.traspaso_resolver_diferencia('${l3}', 'perdida', 3, 'dañado en el traslado')`);
ok((await existencia(A, P2)) === antes[0] && (await existencia(B, P2)) === antes[1], "la pérdida no mueve inventario (ya había salido del origen)");
ok((await como(U.admin, `select diferencias_cerradas_en is not null as c from piefirme.prp_traspasos where id = '${id2}'`)).rows[0].c, "la pérdida cierra la diferencia");

console.log("Respaldos");
ok((await como(U.sup, `select count(*)::int n from piefirme.traspaso_respaldos`)).rows[0].n === 0, "la supervisora puede consultar respaldos (aún sin ninguno)");
await falla(U.opB, `insert into piefirme.traspaso_respaldos (traspaso_id, momento, archivo_path) values ('${idT}', 'envio', 'x')`, null, "el operario no sube respaldos");

console.log(fallos ? `\n✗ ${fallos} falla(s)` : "\nTodo en verde");
process.exit(fallos ? 1 : 0);
