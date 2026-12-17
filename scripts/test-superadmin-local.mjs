// Prueba de comportamiento (PGlite, sin tocar Supabase) de la migración 480: operaciones genéricas del Superadministrador.
//   node scripts/test-superadmin-local.mjs
// Recorre: buscar, editar (cliente, proveedor, nota de ticket), crear (cliente, proveedor), lista blanca de columnas,
// entidades no permitidas, aislamiento por organización y que un administrador SIN rannix_staff no pueda nada.
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { ROOT } from "./lib/env.mjs";

const dir = path.join(ROOT, "migraciones");
const archivos = fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort().filter((f) => { const n = parseInt(f, 10); return n <= 337 || [350, 351, 352, 353, 354, 355, 356, 357, 362, 363, 396, 480].includes(n); });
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

const ORG = "11111111-1111-1111-1111-111111111111", ORG2 = "22222222-2222-2222-2222-222222222222", A = "aaaaaaaa-0000-0000-0000-00000000000a";
const U = { sa: "00000000-0000-0000-0000-0000000000a1", adm: "00000000-0000-0000-0000-0000000000a2", otro: "00000000-0000-0000-0000-0000000000a3" };
const PAC = "99999999-0000-0000-0000-0000000000a1", PRO = "99999999-0000-0000-0000-0000000000b1", PAC2 = "99999999-0000-0000-0000-0000000000a2", VTA = "99999999-0000-0000-0000-0000000000c1";
await db.exec(`
  insert into auth.users (id, email) values ('${U.sa}', 'sa@x'), ('${U.adm}', 'adm@x'), ('${U.otro}', 'otro@x');
  insert into piefirme.organizaciones (id, nombre, estado) values ('${ORG}', 'Org', 'activa'), ('${ORG2}', 'Org2', 'activa');
  insert into piefirme.sedes (id, organizacion_id, clave, nombre) values ('${A}', '${ORG}', 'A', 'Sede A'), ('99999999-0000-0000-0000-0000000000e2', '${ORG2}', 'Z', 'Sede Z');
  insert into piefirme.perfiles (id, organizacion_id, rol, nombre) values ('${U.sa}', '${ORG}', 'administrador', 'Super'), ('${U.adm}', '${ORG}', 'administrador', 'Admin'), ('${U.otro}', '${ORG2}', 'administrador', 'Otro');
  insert into piefirme.rannix_staff (user_id, nombre) values ('${U.sa}', 'Super');
  insert into piefirme.pacientes (id, organizacion_id, sede_registro_id, nombre, apellido_paterno, telefono_celular, alta_rapida) values ('${PAC}', '${ORG}', '${A}', 'Juan', 'Pérez', '5511111111', true);
  insert into piefirme.pacientes (id, organizacion_id, sede_registro_id, nombre, apellido_paterno, alta_rapida) values ('${PAC2}', '${ORG2}', '99999999-0000-0000-0000-0000000000e2', 'Juana', 'Ajena', true);
  insert into piefirme.proveedores (id, organizacion_id, clave, nombre) values ('${PRO}', '${ORG}', 'PRV1', 'Proveedor Uno');
  insert into piefirme.ventas (id, organizacion_id, sede_id, folio, origen, estado, total) values ('${VTA}', '${ORG}', '${A}', 'A-TKT-000001', 'mostrador', 'por_cobrar', 100);
`);

let fallos = 0;
const como = async (uid, sql) => { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ""}', false); ${uid ? "set role authenticated;" : ""}`); return db.query(sql); };
const ok = (c, m) => { console.log(`  ${c ? "✓" : "✗"} ${m}`); if (!c) fallos++; };
const falla = async (uid, sql, frag, m) => { try { await como(uid, sql); ok(false, `${m} (no falló)`); } catch (e) { ok(!frag || e.message.includes(frag), `${m} → ${e.message.slice(0, 90)}`); } };
const j = o => JSON.stringify(o).replace(/'/g, "''");

console.log("Buscar");
let r = (await como(U.sa, `select piefirme.sa_registro_buscar('paciente', 'juan perez') as r`)).rows[0].r;
ok(r.length === 1 && r[0].id === PAC, "encuentra al cliente sin acentos («juan perez» → Juan Pérez)");
ok(r[0].datos.telefono_celular === "5511111111", "devuelve los datos editables para mostrar el «antes»");
r = (await como(U.sa, `select piefirme.sa_registro_buscar('paciente', 'juana') as r`)).rows[0].r;
ok(r.length === 0, "no ve clientes de otra organización");
r = (await como(U.sa, `select piefirme.sa_registro_buscar('ticket', 'tkt-000001') as r`)).rows[0].r;
ok(r.length === 1 && r[0].etiqueta.includes("100"), "encuentra el ticket por folio");

console.log("Editar");
r = (await como(U.sa, `select piefirme.sa_registro_editar('paciente', '${PAC}', '${j({ telefono_celular: "5599999999", email: "juan@x.com" })}', 'cambia el teléfono') as r`)).rows[0].r;
ok(r.antes.telefono_celular === "5511111111" && r.despues.telefono_celular === "5599999999", "cliente: guarda antes → después");
ok((await db.query(`select telefono_celular t, email e from piefirme.pacientes where id = '${PAC}'`)).rows[0].t === "5599999999", "el cambio quedó en la tabla");
await como(U.sa, `select piefirme.sa_registro_editar('paciente', '${PAC}', '${j({ email: "" })}')`);
ok((await db.query(`select email from piefirme.pacientes where id = '${PAC}'`)).rows[0].email === null, "texto vacío = quitar el dato (null)");
await como(U.sa, `select piefirme.sa_registro_editar('proveedor', '${PRO}', '${j({ telefono: "800123" })}')`);
ok((await db.query(`select telefono from piefirme.proveedores where id = '${PRO}'`)).rows[0].telefono === "800123", "proveedor editado");
await como(U.sa, `select piefirme.sa_registro_editar('ticket', '${VTA}', '${j({ nota: "Pidió factura" })}')`);
ok((await db.query(`select nota from piefirme.ventas where id = '${VTA}'`)).rows[0].nota === "Pidió factura", "ticket: se puede poner nota");
await falla(U.sa, `select piefirme.sa_registro_editar('ticket', '${VTA}', '${j({ total: 1 })}')`, "no puede cambiar", "ticket: el total NO se puede cambiar");
await falla(U.sa, `select piefirme.sa_registro_editar('ticket', '${VTA}', '${j({ estado: "cobrada" })}')`, "no puede cambiar", "ticket: el estado NO se puede cambiar");
await falla(U.sa, `select piefirme.sa_registro_editar('paciente', '${PAC}', '${j({ organizacion_id: ORG2 })}')`, "no puede cambiar", "no se puede mover de organización");
await falla(U.sa, `select piefirme.sa_registro_editar('paciente', '${PAC2}', '${j({ nombre: "X" })}')`, "no encontrado", "no edita registros de otra organización");
await falla(U.sa, `select piefirme.sa_registro_editar('usuario', '${PAC}', '${j({ nombre: "X" })}')`, "no reconocida", "entidad fuera de la lista blanca");
await falla(U.sa, `select piefirme.sa_registro_editar('paciente', '${PAC}', '{}')`, "no hay cambios", "sin cambios no hace nada");

console.log("Crear");
r = (await como(U.sa, `select piefirme.sa_registro_crear('paciente', '${j({ nombre: "María", apellido_paterno: "López", telefono_celular: "5588888888" })}', 'agrega la cliente María López') as r`)).rows[0].r;
const nuevo = (await db.query(`select nombre, numero_expediente, sede_registro_id, organizacion_id from piefirme.pacientes where id = '${r.id}'`)).rows[0];
ok(nuevo.nombre === "María" && nuevo.organizacion_id === ORG && nuevo.sede_registro_id === A && !!nuevo.numero_expediente, "cliente creado con sucursal por omisión y expediente automático");
r = (await como(U.sa, `select piefirme.sa_registro_crear('proveedor', '${j({ nombre: "Calzado Sano SA" })}') as r`)).rows[0].r;
ok((await db.query(`select clave from piefirme.proveedores where id = '${r.id}'`)).rows[0].clave.startsWith("CALZ"), "proveedor creado con clave generada");
await falla(U.sa, `select piefirme.sa_registro_crear('paciente', '${j({ apellido_paterno: "Sin nombre" })}')`, "falta el nombre", "cliente sin nombre se rechaza");
await falla(U.sa, `select piefirme.sa_registro_crear('ticket', '${j({ total: 5 })}')`, "no crea", "los tickets no se crean desde aquí");
await falla(U.sa, `select piefirme.sa_registro_crear('paciente', '${j({ nombre: "Z", organizacion_id: ORG2 })}')`, "no se puede dar", "no se puede crear en otra organización");

console.log("Bitácora");
const n = (await db.query(`select count(*)::int n from piefirme.sa_operaciones where organizacion_id = '${ORG}'`)).rows[0].n;
ok(n === 6, `cada operación quedó en sa_operaciones (${n} de 6)`);
ok((await db.query(`select count(*)::int n from piefirme.bitacora where detalle ->> 'origen' = 'asistente_superadmin'`)).rows[0].n === 6, "y en la bitácora general");
ok((await como(U.sa, `select count(*)::int n from piefirme.prp_sa_operaciones`)).rows[0].n === 6, "el Superadmin ve su historial");
ok((await como(U.adm, `select count(*)::int n from piefirme.prp_sa_operaciones`)).rows[0].n === 0, "un administrador común NO ve el historial del Superadmin");

console.log("Administrador sin rannix_staff");
await falla(U.adm, `select piefirme.sa_registro_buscar('paciente', 'juan')`, "Superadministrador", "no puede buscar");
await falla(U.adm, `select piefirme.sa_registro_editar('paciente', '${PAC}', '${j({ nombre: "X" })}')`, "Superadministrador", "no puede editar");
await falla(U.adm, `select piefirme.sa_registro_crear('paciente', '${j({ nombre: "X" })}')`, "Superadministrador", "no puede crear");
await db.exec("reset role;");
await falla(null, `select piefirme.sa_registro_buscar('paciente', 'juan')`, null, "anónimo: sin acceso");

console.log(fallos ? `\n${fallos} fallo(s)` : "\nTodo en verde");
process.exit(fallos ? 1 : 0);
