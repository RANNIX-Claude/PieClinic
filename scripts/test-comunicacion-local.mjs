// Prueba (PGlite) de la migración 530: chat, mensajes internos y pantallas con falla (pertenencia, privacidad, canales automáticos, adjuntos).
//   node scripts/test-comunicacion-local.mjs
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { ROOT } from "./lib/env.mjs";

const dir = path.join(ROOT, "migraciones");
const archivos = fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort().filter((f) => { const n = parseInt(f, 10); return n <= 337 || (n >= 342 && n <= 344) || (n >= 350 && n <= 357) || n === 530; });
const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), instance_id uuid, aud text, role text, email text, encrypted_password text, email_confirmed_at timestamptz, confirmation_token text, recovery_token text, email_change_token_new text, email_change text, raw_app_meta_data jsonb, raw_user_meta_data jsonb, created_at timestamptz, updated_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon') $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean default false);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid default auth.uid());
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
  grant usage on schema public, auth, storage to anon, authenticated; grant select, insert, delete on storage.objects to authenticated;
  create schema if not exists extensions;
  create function extensions.digest(text,text) returns bytea language sql as $$ select decode(md5($1),'hex') $$;
  create function extensions.digest(bytea,text) returns bytea language sql as $$ select decode(md5($1),'hex') $$;
`);
for (const f of archivos) { try { await db.exec(fs.readFileSync(path.join(dir, f), "utf8").replace(/create extension[^;]*;/gi, "")); } catch (e) { console.error("✗ migración", f, e.message); process.exit(1); } }

const ORG = "11111111-1111-1111-1111-111111111111", ORG2 = "22222222-2222-2222-2222-222222222222";
const A = "aaaaaaaa-0000-0000-0000-00000000000a", B = "bbbbbbbb-0000-0000-0000-00000000000b";
const id = (n) => `00000000-0000-0000-0000-0000000000${n}`;
const U = { admin: id("a1"), enc: id("e1"), sup: id("d1"), pod: id("b1"), ope: id("c1"), inv: id("f1"), ajeno: id("99") };
await db.exec(`
  insert into auth.users (id, email) values ${Object.entries(U).map(([k, v]) => `('${v}','${k}@x')`).join(",")};
  insert into piefirme.organizaciones (id, nombre, estado) values ('${ORG}', 'Org', 'activa'), ('${ORG2}', 'Otra', 'activa');
  insert into piefirme.sedes (id, organizacion_id, clave, nombre) values ('${A}', '${ORG}', 'A', 'Centenario'), ('${B}', '${ORG}', 'B', 'Pabellón');
  insert into piefirme.perfiles (id, organizacion_id, rol, nombre, sedes, inv_sede_id) values
    ('${U.admin}', '${ORG}', 'administrador', 'Dueño', '{}', null), ('${U.enc}', '${ORG}', 'encargado', 'Encargada', array['${A}']::uuid[], null),
    ('${U.sup}', '${ORG}', 'supervisor', 'Supervisora', array['${A}']::uuid[], null), ('${U.pod}', '${ORG}', 'podologo', 'Podólogo', array['${A}']::uuid[], null),
    ('${U.ope}', '${ORG}', 'operario', 'Operaria', array['${B}']::uuid[], null), ('${U.inv}', '${ORG}', 'inventarista', 'Inventarista', array['${B}']::uuid[], '${B}'),
    ('${U.ajeno}', '${ORG2}', 'administrador', 'Ajeno', '{}', null);
`);
let fallos = 0, total = 0;
const lit = (v) => v === null || v === undefined ? "null" : Array.isArray(v) && typeof v[0] !== "object" ? `array[${v.map(lit).join(",")}]` : typeof v === "object" ? `'${JSON.stringify(v)}'::jsonb` : typeof v === "boolean" || typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`;
const como = async (uid, sql) => { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ""}', false); set role ${uid ? "authenticated" : "anon"};`); try { return await db.query(sql); } finally { await db.exec("reset role"); } };
const rpc = async (uid, fn, args = {}) => { const r = await como(uid, `select piefirme.${fn}(${Object.entries(args).map(([k, v]) => `${k} => ${v?.raw ?? lit(v)}`).join(", ")}) as r`); return r.rows[0].r; };
const uuids = (...a) => ({ raw: `array[${a.map((x) => `'${x}'`).join(",")}]::uuid[]` });
const ok = (c, m) => { total++; console.log(`  ${c ? "✓" : "✗"} ${m}`); if (!c) fallos++; };
const falla = async (p, frag, m) => { try { await p(); ok(false, `${m} (no falló)`); } catch (e) { ok(!frag || e.message.includes(frag), `${m} → ${e.message.slice(0, 90)}`); } };
const conv = async (u, h) => (await rpc(u, "com_conversaciones")).find((x) => x.id === h);
const nid = () => crypto.randomUUID();

console.log("Chat directo");
const d = await rpc(U.pod, "com_directo", { p_perfil: U.enc });
ok(d === await rpc(U.enc, "com_directo", { p_perfil: U.pod }), "una sola conversación por pareja");
const m1 = nid();
await rpc(U.pod, "com_enviar", { p_hilo: d, p_id: m1, p_texto: "  hola «qué tal»  " });
await rpc(U.pod, "com_enviar", { p_hilo: d, p_id: m1, p_texto: "hola" });
let l = await rpc(U.enc, "com_leer", { p_hilo: d });
ok(l.mensajes.length === 1 && l.mensajes[0].texto === "hola «qué tal»" && !l.mensajes[0].mio, "reintentar no duplica el mensaje");
ok((await conv(U.enc, d)).no_leidos === 1 && (await conv(U.pod, d)).no_leidos === 0, "cuenta sin leer solo para quien recibe");
ok((await rpc(U.enc, "com_pendientes")).chat === 1, "contador del encabezado");
await rpc(U.enc, "com_marcar_leido", { p_hilo: d, p_hasta: l.mensajes[0].en });
ok((await conv(U.enc, d)).no_leidos === 0, "al marcar leído (con microsegundos) queda en cero");
l = await rpc(U.pod, "com_leer", { p_hilo: d });
ok(new Date(l.miembros.find((x) => x.id === U.enc).leido_hasta) >= new Date(l.mensajes[0].en), "el autor ve que ya lo leyeron");
await falla(() => rpc(U.admin, "com_leer", { p_hilo: d }), "no perteneces", "Administración no lee un chat directo ajeno");
ok((await como(U.admin, `select 1 from piefirme.com_mensajes where hilo_id='${d}'`)).rows.length === 0, "tampoco por la tabla");
await falla(() => rpc(U.sup, "com_enviar", { p_hilo: d, p_id: nid(), p_texto: "x" }), "no perteneces", "un tercero no escribe");
await falla(() => como(U.pod, `insert into piefirme.com_hilo_miembros (organizacion_id, hilo_id, perfil_id) values ('${ORG}','${d}','${U.sup}')`), "permission denied", "no se mete a un tercero por la tabla");
await falla(() => como(U.pod, `update piefirme.com_mensajes set texto='x' where id='${m1}'`), "permission denied", "no se edita por la tabla");
await falla(() => rpc(U.pod, "com_directo", { p_perfil: U.ajeno }), "elige con quién", "no se escribe a otra clínica");
await falla(() => rpc(U.ajeno, "com_leer", { p_hilo: d }), "no perteneces", "otra clínica no lee");
await falla(() => rpc(null, "com_conversaciones"), "permission denied", "sin sesión no entra");
const m2 = nid();
await rpc(U.enc, "com_enviar", { p_hilo: d, p_id: m2, p_texto: "respuesta", p_responde_a: m1 });
ok((await rpc(U.pod, "com_leer", { p_hilo: d })).mensajes[1].responde_a.texto.startsWith("hola"), "responder citando");
await rpc(U.enc, "com_editar", { p_mensaje: m2, p_texto: "Respuésta" });
await falla(() => rpc(U.pod, "com_editar", { p_mensaje: m2, p_texto: "x" }), "tus propios", "no se edita lo ajeno");
ok((await rpc(U.pod, "com_buscar", { p_texto: "respuesta" })).length === 1 && (await rpc(U.sup, "com_buscar", { p_texto: "respuesta" })).length === 0, "buscar sin acentos y solo en lo propio");
await falla(() => rpc(U.pod, "com_eliminar", { p_mensaje: m2 }), "tus propios", "no se elimina lo ajeno en un directo");
await db.exec(`update piefirme.com_mensajes set created_at = created_at - interval '16 minutes' where id='${m2}'`);
await falla(() => rpc(U.enc, "com_editar", { p_mensaje: m2, p_texto: "x" }), "15 minutos", "después de 15 minutos ya no se edita");
await rpc(U.enc, "com_eliminar", { p_mensaje: m2 });
l = await rpc(U.pod, "com_leer", { p_hilo: d }); const el = l.mensajes.find((x) => x.id === m2);
ok(el.eliminado && el.texto === "", "eliminar borra el contenido y deja la marca");
const p1 = await rpc(U.pod, "com_leer", { p_hilo: d, p_limite: 1 });
ok(p1.hay_mas && p1.mensajes.length === 1, "trae los anteriores por páginas");
ok((await rpc(U.pod, "com_leer", { p_hilo: d, p_limite: 1, p_antes: p1.mensajes[0].en })).mensajes.length === 1, "página anterior");
await falla(() => rpc(U.pod, "com_enviar", { p_hilo: d, p_id: nid(), p_texto: " " }), "escribe un mensaje", "no se envía vacío");

console.log("Grupos y canales");
await falla(() => rpc(U.pod, "com_grupo_crear", { p_nombre: "X1", p_miembros: uuids(U.enc, U.sup) }), "los grupos los crean", "el podólogo no crea grupos");
const g = await rpc(U.enc, "com_grupo_crear", { p_nombre: "Turno tarde", p_miembros: uuids(U.pod, U.sup) });
await falla(() => rpc(U.pod, "com_grupo_editar", { p_hilo: g, p_nombre: "Otro" }), "no administras", "un miembro no edita el grupo");
await rpc(U.enc, "com_grupo_editar", { p_hilo: g, p_agregar: uuids(U.ope), p_quitar: uuids(U.sup), p_solo_avisos: true });
ok((await conv(U.ope, g)) && !(await conv(U.sup, g)), "agregar y quitar personas");
await falla(() => rpc(U.pod, "com_enviar", { p_hilo: g, p_id: nid(), p_texto: "x" }), "solo escribe", "grupo de avisos: solo quien administra");
await rpc(U.enc, "com_salir", { p_hilo: g });
ok((await rpc(U.pod, "com_leer", { p_hilo: g })).miembros.some((x) => x.admin), "si sale quien administra, queda otra persona a cargo");
await falla(() => rpc(U.enc, "com_canal_crear", { p_tipo: "todos" }), "Administración", "los canales los crea Administración");
const t = await rpc(U.admin, "com_canal_crear", { p_tipo: "todos" });
ok(t === await rpc(U.admin, "com_canal_crear", { p_tipo: "todos" }) && (await conv(U.inv, t))?.miembros === 6, "canal de toda la clínica, con todos (también inventarista)");
const s = await rpc(U.admin, "com_canal_crear", { p_tipo: "sucursal", p_sede: B });
ok((await conv(U.ope, s)) && (await conv(U.inv, s)) && !(await conv(U.pod, s)), "canal de sucursal con su personal");
await db.exec(`update piefirme.perfiles set sedes = array['${B}']::uuid[] where id='${U.pod}'`);
ok(!!(await conv(U.pod, s)), "al cambiar de sucursal entra solo al canal");
await db.exec(`update piefirme.perfiles set sedes = array['${A}']::uuid[] where id='${U.pod}'`);
ok(!(await conv(U.pod, s)), "y sale al regresar");
await falla(() => rpc(U.pod, "com_salir", { p_hilo: t }), "silenciar", "de un canal no se sale");
await rpc(U.admin, "com_enviar", { p_hilo: t, p_id: nid(), p_texto: "Aviso" });
await rpc(U.pod, "com_preferencias", { p_hilo: t, p_silenciado: true });
ok((await rpc(U.pod, "com_pendientes")).chat === 0 && (await rpc(U.inv, "com_pendientes")).chat === 1, "un canal silenciado no suma al contador");
await rpc(U.admin, "com_archivar", { p_hilo: s });
ok(!(await conv(U.ope, s)) && s !== await rpc(U.admin, "com_canal_crear", { p_tipo: "sucursal", p_sede: B }), "archivar y volver a crear");

console.log("Mensajes internos");
const c1 = nid();
await falla(() => rpc(U.pod, "correo_guardar", { p_id: nid(), p_para: ["todos"], p_cc: null, p_asunto: "a", p_cuerpo: "b" }), "solo Administración", "a toda la clínica solo Administración");
await falla(() => rpc(U.enc, "correo_guardar", { p_id: nid(), p_para: [`sede:${B}`], p_cc: null, p_asunto: "a", p_cuerpo: "b" }), "tu sucursal", "la encargada solo a su sucursal");
await rpc(U.enc, "correo_guardar", { p_id: c1, p_para: [`sede:${A}`], p_cc: [U.ope, U.pod], p_asunto: "Inventario", p_cuerpo: "Cierre a las 8" });
await rpc(U.enc, "correo_guardar", { p_id: c1, p_para: [`sede:${A}`], p_cc: null, p_asunto: "Inventario", p_cuerpo: "Cierre a las 8" });
ok((await rpc(U.pod, "correo_lista")).filas.length === 1 && (await rpc(U.ope, "com_pendientes")).mensajes === 1, "llega a la sucursal y a la copia, una vez");
ok((await rpc(U.inv, "correo_lista")).filas.length === 0, "no llega a quien no se le mandó");
await falla(() => rpc(U.inv, "correo_abrir", { p_id: c1 }), "no tienes acceso", "ni lo puede abrir");
const ab = await rpc(U.pod, "correo_abrir", { p_id: c1 });
ok(ab[0].destinatarios.every((x) => x.leido_en === null), "quien recibe no ve el acuse de los demás");
ok((await rpc(U.enc, "correo_abrir", { p_id: c1 }))[0].destinatarios.find((x) => x.id === U.pod).leido_en, "quien envió ve quién ya leyó");
const c2 = nid();
await rpc(U.pod, "correo_guardar", { p_id: c2, p_para: [U.enc], p_cc: null, p_asunto: "Re: Inventario", p_cuerpo: "Enterado", p_respuesta_a: c1 });
ok((await rpc(U.enc, "correo_abrir", { p_id: c2 })).length === 2 && (await rpc(U.ope, "correo_abrir", { p_id: c1 })).length === 1, "la conversación muestra solo lo que cada quien puede ver");
await rpc(U.pod, "correo_marcar", { p_ids: uuids(c1), p_accion: "archivar" });
ok((await rpc(U.pod, "correo_lista")).filas.length === 0 && (await rpc(U.pod, "correo_lista", { p_carpeta: "archivados" })).filas.length === 1 && (await rpc(U.ope, "correo_lista")).filas.length === 1, "archivar solo afecta mi bandeja");
const b1 = nid();
await rpc(U.pod, "correo_guardar", { p_id: b1, p_para: [U.sup], p_cc: null, p_asunto: "", p_cuerpo: "a medias", p_borrador: true });
ok((await rpc(U.sup, "correo_lista")).filas.every((x) => x.id !== b1) && (await rpc(U.pod, "correo_abrir", { p_id: b1 }))[0].borrador_para.para[0] === U.sup, "un borrador solo lo ve su autor y guarda destinatarios");
await falla(() => rpc(U.enc, "correo_guardar", { p_id: b1, p_para: [U.sup], p_cc: null, p_asunto: "x", p_cuerpo: "x" }), "no es tuyo", "nadie toca un borrador ajeno");
await rpc(U.pod, "correo_guardar", { p_id: b1, p_para: [U.sup], p_cc: null, p_asunto: "Listo", p_cuerpo: "completo" });
ok((await rpc(U.sup, "correo_lista", { p_buscar: "podologo" })).filas.length === 1, "el borrador se envía; buscar por remitente sin acento");
ok((await rpc(U.pod, "correo_marcar", { p_ids: uuids(b1), p_accion: "descartar" })) === 0, "un enviado no se descarta");

console.log("Pantallas con falla");
const f1 = nid(), cap = `${ORG}/falla/${U.ope}/a.jpg`;
await falla(() => rpc(U.ope, "falla_reportar", { p_id: nid(), p_pantalla: "Caja", p_ruta: "/caja", p_descripcion: " " }), "describe", "pide describir la falla");
const r1 = await rpc(U.ope, "falla_reportar", { p_id: f1, p_pantalla: "Caja", p_ruta: "/caja", p_descripcion: "No carga el cobro", p_adjuntos: [{ path: cap, nombre: "a.jpg", mime: "image/jpeg", bytes: 10 }], p_sede: B, p_detalle: "TypeError" });
await rpc(U.ope, "falla_reportar", { p_id: f1, p_pantalla: "Caja", p_ruta: "/caja", p_descripcion: "No carga el cobro" });
ok(r1.folio === 1 && (await rpc(U.pod, "falla_lista")).length === 1, "folio consecutivo y sin duplicar al reintentar");
for (const k of ["admin", "enc", "sup", "pod", "inv"]) { const l2 = await rpc(U[k], "falla_lista"); ok(l2[0]?.id === f1 && l2[0].nueva && (await rpc(U[k], "com_pendientes")).fallas === 1, `le aparece como nueva a ${k}`); }
ok((await rpc(U.ajeno, "falla_lista")).length === 0, "no sale de la clínica");
await rpc(U.pod, "falla_vista");
ok((await rpc(U.pod, "com_pendientes")).fallas === 0 && (await rpc(U.enc, "com_pendientes")).fallas === 1, "al verla baja solo mi contador");
await rpc(U.inv, "falla_comentar", { p_falla: f1, p_id: nid(), p_texto: "A mí igual" });
await rpc(U.inv, "falla_me_afecta", { p_falla: f1, p_si: true });
let fa = await rpc(U.pod, "falla_abrir", { p_id: f1 });
ok(fa.comentarios.length === 1 && fa.afectados.length === 2 && fa.detalle === null && !fa.puede_cambiar, "todos comentan; el detalle técnico solo lo ve Administración");
await falla(() => rpc(U.pod, "falla_estado", { p_falla: f1, p_estado: "resuelta", p_nota: "ya" }), "lo cambia Administración", "otro usuario no la cierra");
await falla(() => rpc(U.admin, "falla_estado", { p_falla: f1, p_estado: "resuelta" }), "cómo quedó", "resolver exige explicar");
await rpc(U.admin, "falla_estado", { p_falla: f1, p_estado: "resuelta", p_nota: "Se corrigió el cobro" });
fa = await rpc(U.ope, "falla_abrir", { p_id: f1 });
ok(fa.estado === "resuelta" && fa.solucion && fa.comentarios.at(-1).cambio_estado === "resuelta" && (await rpc(U.enc, "com_pendientes")).fallas === 0, "resuelta a la vista de todos y sale del contador");

console.log("Archivos adjuntos");
const sube = (u, n) => como(u, `insert into storage.objects (bucket_id, name) values ('pf-mensajes', '${n}')`);
const ve = async (u, n) => (await como(u, `select 1 from storage.objects where bucket_id='pf-mensajes' and name='${n}'`)).rows.length === 1;
const n1 = `${ORG}/chat/${d}/x.jpg`, n2 = `${ORG}/correo/${U.enc}/y.pdf`;
await sube(U.pod, n1); await sube(U.enc, n2); await sube(U.ope, cap);
await falla(() => sube(U.sup, `${ORG}/chat/${d}/z.jpg`), "row-level security", "no se sube a una conversación ajena");
await falla(() => sube(U.sup, `${ORG}/falla/${U.pod}/z.jpg`), "row-level security", "ni a la carpeta de otra persona");
ok(await ve(U.enc, n1) && !(await ve(U.admin, n1)), "el archivo de un directo solo lo abren sus dos personas");
ok(!(await ve(U.pod, n2)), "archivo de mensaje sin enviar: nadie más");
await rpc(U.enc, "correo_guardar", { p_id: nid(), p_para: [U.pod], p_cc: null, p_asunto: "PDF", p_cuerpo: "va", p_adjuntos: [{ path: n2, nombre: "y.pdf" }] });
ok(await ve(U.pod, n2) && !(await ve(U.ope, n2)), "al enviarlo lo abre solo quien lo recibió");
ok(await ve(U.inv, cap) && !(await ve(U.ajeno, cap)), "la captura de una falla la ve toda la clínica");
await falla(() => rpc(U.pod, "com_enviar", { p_hilo: d, p_id: nid(), p_texto: "x", p_adjuntos: [{ path: n2 }] }), "no válido", "no se adjunta un archivo de otra carpeta");

console.log("Clínica en solo lectura y bajas");
await db.exec(`update piefirme.perfiles set activo=false where id='${U.enc}'`);
await falla(() => rpc(U.pod, "com_enviar", { p_hilo: d, p_id: nid(), p_texto: "x" }), "ya no está activa", "no se escribe a una persona dada de baja");
await falla(() => rpc(U.enc, "com_conversaciones"), "inicia sesión", "una persona de baja no entra");
await db.exec(`alter table piefirme.organizaciones disable trigger user; update piefirme.organizaciones set estado='suspendida' where id='${ORG}'; alter table piefirme.organizaciones enable trigger user;`);
await falla(() => rpc(U.ope, "falla_comentar", { p_falla: f1, p_id: nid(), p_texto: "x" }), "solo lectura", "suspendida: no se escribe");
ok((await rpc(U.ope, "falla_lista", { p_estado: "todas" })).length === 1, "pero sí se consulta");

console.log("Estructura");
const tablas = "'com_hilos','com_hilo_miembros','com_mensajes','com_mensaje_lecturas','correos_internos','correo_destinatarios','fallas_pantalla','falla_comentarios','falla_afectados','falla_vistas'";
const filas = async (q) => (await db.query(q)).rows;
ok((await filas(`select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='piefirme' and c.relname in (${tablas}) and c.relrowsecurity`)).length === 10, "las diez tablas con RLS");
ok((await filas(`select 1 from information_schema.role_table_grants where table_schema='piefirme' and table_name in (${tablas}) and grantee in ('anon','authenticated') and privilege_type in ('INSERT','UPDATE','DELETE')`)).length === 0, "ninguna admite escritura directa");
ok((await filas(`select p.proname as f from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('piefirme','piefirme_app') and p.proname ~ '^(com|correo|falla)_' and p.prorettype <> 'trigger'::regtype and has_function_privilege('anon', p.oid, 'execute')`)).map((x) => x.f).join() === "", "anon no ejecuta ninguna función");
ok((await filas(`select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='piefirme' and c.relname in ('prp_com_hilos','prp_com_mensajes') and c.reloptions::text ~ 'security_invoker=true'`)).length === 2, "vistas con los permisos de quien consulta");
console.log(fallos ? `\n✗ ${fallos} de ${total} fallaron` : `\n✓ ${total} pruebas`);
process.exit(fallos ? 1 : 0);
