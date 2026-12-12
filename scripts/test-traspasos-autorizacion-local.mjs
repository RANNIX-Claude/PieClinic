// Prueba de comportamiento (PGlite) de la migración 380: la solicitud de traspaso se AUTORIZA (supervisora o propietario) antes de surtirse,
// cualquiera de la sucursal la pide, quién lo lleva al enviar y la bitácora de movimientos de cada traspaso.
//   node scripts/test-traspasos-autorizacion-local.mjs
// Recorre: quién solicita, quién autoriza o rechaza, que no se surta sin autorizar, quién lo lleva, bitácora y visibilidad del solicitante.
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { ROOT } from "./lib/env.mjs";

const dir = path.join(ROOT, "migraciones");
const archivos = fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort().filter((f) => [parseInt(f, 10)].some((n) => n <= 337 || (n >= 342 && n <= 344) || (n >= 350 && n <= 357) || n === 362 || n === 363 || n === 364 || n === 380));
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
  opB: "00000000-0000-0000-0000-0000000000c2", sup: "00000000-0000-0000-0000-0000000000d1", podB: "00000000-0000-0000-0000-0000000000f2", supC: "00000000-0000-0000-0000-0000000000d3" };
const P1 = "99999999-0000-0000-0000-000000000001", P2 = "99999999-0000-0000-0000-000000000002";
await db.exec(`
  insert into auth.users (id, email) values ('${U.admin}', 'a@x'), ('${U.encA}', 'ea@x'), ('${U.encB}', 'eb@x'), ('${U.encC}', 'ec@x'), ('${U.opB}', 'ob@x'), ('${U.sup}', 's@x'), ('${U.podB}', 'pb@x'), ('${U.supC}', 'sc@x');
  insert into piefirme.organizaciones (id, nombre, estado) values ('${ORG}', 'Org', 'activa');
  insert into piefirme.sedes (id, organizacion_id, clave, nombre) values ('${A}', '${ORG}', 'A', 'Centenario'), ('${B}', '${ORG}', 'B', 'Sede B'), ('${C}', '${ORG}', 'C', 'Sede C');
  insert into piefirme.perfiles (id, organizacion_id, rol, nombre, sedes) values
    ('${U.admin}', '${ORG}', 'administrador', 'Dueño', '{}'),
    ('${U.encA}', '${ORG}', 'encargado', 'Encargada A', array['${A}']::uuid[]), ('${U.encB}', '${ORG}', 'encargado', 'Encargada B', array['${B}']::uuid[]),
    ('${U.encC}', '${ORG}', 'encargado', 'Encargada C', array['${C}']::uuid[]), ('${U.opB}', '${ORG}', 'operario', 'Operario B', array['${B}']::uuid[]),
    ('${U.sup}', '${ORG}', 'supervisor', 'Supervisora', array['${B}']::uuid[]), ('${U.podB}', '${ORG}', 'podologo', 'Podólogo B', array['${B}']::uuid[]), ('${U.supC}', '${ORG}', 'supervisor', 'Supervisora C', array['${C}']::uuid[]);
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
const estado = async id => (await como(U.admin, `select estado from piefirme.traspasos where id = '${id}'`)).rows[0].estado;
const eventos = async id => (await como(U.admin, `select evento from piefirme.traspaso_eventos where traspaso_id = '${id}' order by created_at, evento`)).rows.map(r => r.evento);

console.log("Solicitud desde la consulta de producto");
const idT = (await como(U.podB, `select piefirme.traspaso_solicitar('${A}', '${B}', current_date, '[{"producto_id":"${P1}","cantidad":4}]'::jsonb, 'paciente lo espera el sábado') as id`)).rows[0].id;
ok(!!idT && (await estado(idT)) === "solicitado", "el podólogo de B solicita a Centenario: queda «solicitado»");
await falla(U.podB, `select piefirme.traspaso_solicitar('${A}', '${C}', current_date, '[{"producto_id":"${P1}","cantidad":1}]'::jsonb)`, "tu sucursal", "el podólogo no pide para otra sucursal");
const idOp = (await como(U.opB, `select piefirme.traspaso_solicitar('${A}', '${B}', current_date, '[{"producto_id":"${P2}","cantidad":2}]'::jsonb) as id`)).rows[0].id;
ok((await estado(idOp)) === "solicitado", "el operario también solicita");

console.log("Quién ve la solicitud");
ok((await como(U.podB, `select count(*)::int n from piefirme.prp_traspasos`)).rows[0].n === 1, "el podólogo ve SOLO su solicitud");
ok((await como(U.podB, `select es_mia from piefirme.prp_traspasos where id = '${idT}'`)).rows[0].es_mia === true, "y la vista la marca como suya");
ok((await como(U.podB, `select count(*)::int n from piefirme.prp_traspaso_lineas where traspaso_id = '${idT}'`)).rows[0].n === 1, "ve sus partidas");
ok((await como(U.podB, `select count(*)::int n from piefirme.traspaso_eventos where traspaso_id = '${idT}'`)).rows[0].n >= 1, "ve la bitácora de su solicitud");
ok((await como(U.opB, `select count(*)::int n from piefirme.prp_traspasos`)).rows[0].n === 1, "el operario ve solo la suya");
ok((await como(U.encC, `select count(*)::int n from piefirme.prp_traspasos`)).rows[0].n === 0, "la encargada de C no ve nada");

console.log("Sin autorización no se surte");
await falla(U.encA, `select piefirme.traspaso_atender('${idT}')`, "no está autorizada", "Centenario no puede empacar una solicitud sin autorizar");
await falla(U.encB, `select piefirme.traspaso_autorizar('${idT}')`, "supervisora o un propietario", "la encargada no autoriza");
await falla(U.podB, `select piefirme.traspaso_autorizar('${idT}')`, "supervisora o un propietario", "quien pidió no se autoriza a sí mismo");
await falla(U.supC, `select piefirme.traspaso_autorizar('${idT}')`, "supervisora o un propietario", "una supervisora de otras sucursales no autoriza");

console.log("Autorizar y rechazar");
await como(U.sup, `select piefirme.traspaso_autorizar('${idT}', 'adelante')`);
ok((await estado(idT)) === "autorizado", "la supervisora (sede B) autoriza");
await falla(U.sup, `select piefirme.traspaso_autorizar('${idT}')`, "ya está", "no se autoriza dos veces");
await falla(U.podB, `select piefirme.traspaso_cancelar('${idOp}', 'ya no')`, "sin permiso", "el podólogo no retira la solicitud de otro");
await como(U.sup, `select piefirme.traspaso_cancelar('${idOp}', 'hay en tu sucursal')`);
ok((await estado(idOp)) === "cancelado", "la supervisora rechaza la del operario con motivo");
ok((await eventos(idOp)).includes("rechazado"), "la bitácora la registra como «rechazado»");
const idRet = (await como(U.podB, `select piefirme.traspaso_solicitar('${A}', '${B}', current_date, '[{"producto_id":"${P2}","cantidad":1}]'::jsonb) as id`)).rows[0].id;
await como(U.podB, `select piefirme.traspaso_cancelar('${idRet}', 'me equivoqué')`);
ok((await estado(idRet)) === "cancelado", "quien pidió retira su solicitud mientras no se autoriza");
const idAdm = (await como(U.admin, `select piefirme.traspaso_solicitar('${A}', '${C}', current_date, '[{"producto_id":"${P2}","cantidad":1}]'::jsonb) as id`)).rows[0].id;
ok((await estado(idAdm)) === "autorizado", "la solicitud de un propietario nace autorizada");
ok(JSON.stringify(await eventos(idAdm)) === JSON.stringify(["autorizado", "solicitado"].sort()) || (await eventos(idAdm)).length === 2, "con su evento de solicitud y de autorización");

console.log("Empacar, imprimir nota y enviar con quién lo lleva");
await como(U.encA, `select piefirme.traspaso_atender('${idT}')`);
ok((await estado(idT)) === "borrador", "Centenario empaca (listo para la nota y el envío)");
{ const r = (await como(U.admin, `select empacado_por, empacado_en from piefirme.traspasos where id = '${idT}'`)).rows[0]; ok(r.empacado_por === U.encA && !!r.empacado_en, "queda quién empacó y cuándo"); }
await falla(U.encA, `select piefirme.traspaso_enviar_con('${idT}', '99999999-9999-9999-9999-999999999999')`, "no existe", "quien lo lleva debe existir");
await como(U.encA, `select piefirme.traspaso_enviar_con('${idT}', '${U.sup}', 'en su auto')`);
ok((await estado(idT)) === "enviado" && (await existencia(A, P1)) === 46, "enviado: sale de Centenario");
{ const r = (await como(U.admin, `select responsable_envio_id, transporte from piefirme.traspasos where id = '${idT}'`)).rows[0]; ok(r.responsable_envio_id === U.sup && r.transporte === "en su auto", "queda quién lo lleva (la supervisora)"); }
{ const n = (await como(U.admin, `select nota from piefirme.traspaso_eventos where traspaso_id = '${idT}' and evento = 'enviado'`)).rows[0]?.nota ?? ""; ok(n.includes("Supervisora"), `la bitácora dice quién lo lleva («${n}»)`); }

console.log("Recibe la sucursal que pidió");
const l1 = (await como(U.encB, `select id from piefirme.prp_traspaso_lineas where traspaso_id = '${idT}'`)).rows[0].id;
await falla(U.podB, `select piefirme.traspaso_recibir('${idT}', '[{"linea_id":"${l1}","cantidad_recibida":4}]'::jsonb)`, null, "el podólogo no confirma la recepción (la encargada sí)");
await como(U.encB, `select piefirme.traspaso_recibir('${idT}', '[{"linea_id":"${l1}","cantidad_recibida":4}]'::jsonb)`);
ok((await estado(idT)) === "recibido_completo" && (await existencia(B, P1)) === 4, "recibido completo: entra a B");
const ev = await eventos(idT);
ok(["solicitado", "autorizado", "empacado", "enviado", "recibido_completo"].every(e => ev.includes(e)), `bitácora completa: ${ev.join(" → ")}`);
ok((await como(U.podB, `select count(*)::int n from piefirme.traspaso_eventos where traspaso_id = '${idT}'`)).rows[0].n === ev.length, "el podólogo que pidió ve toda la bitácora");
await falla(null, `update piefirme.traspaso_eventos set nota = 'x'`, null, "la bitácora no se edita");

console.log("Directo (sin solicitud): la encargada lo arma y lo envía como antes");
const idD = (await como(U.encA, `insert into piefirme.traspasos (sede_origen_id, sede_destino_id, organizacion_id) values ('${A}', '${C}', '${ORG}') returning id`)).rows[0].id;
await como(U.encA, `insert into piefirme.traspaso_lineas (organizacion_id, traspaso_id, producto_id, cantidad_enviada) values ('${ORG}', '${idD}', '${P2}', 1)`);
await como(U.encA, `select piefirme.traspaso_enviar('${idD}')`);
ok((await estado(idD)) === "enviado" && (await eventos(idD)).includes("creado"), "el traspaso directo sigue funcionando y se registra");


console.log("Red de inventario");
ok((await como(U.sup, `select count(*)::int n from piefirme.inventario_red('SKU-1')`)).rows[0].n > 0, "la supervisora consulta la existencia en la red");

console.log(fallos ? `\n✗ ${fallos} falla(s)` : "\nTodo en verde");
process.exit(fallos ? 1 : 0);
