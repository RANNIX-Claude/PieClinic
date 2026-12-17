// Prueba (PGlite) de la migraciones 482 y 487: eliminar traspasos.
//   node scripts/test-traspaso-eliminar-local.mjs
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { ROOT } from "./lib/env.mjs";

const dir = path.join(ROOT, "migraciones");
const archivos = fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort().filter((f) => { const n = parseInt(f, 10); return n <= 337 || [350, 351, 352, 353, 354, 355, 356, 357, 362, 363, 364, 380, 396, 482, 487].includes(n); });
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

const ORG = "11111111-1111-1111-1111-111111111111", A = "aaaaaaaa-0000-0000-0000-00000000000a", B = "bbbbbbbb-0000-0000-0000-00000000000b";
const U = { sa: "00000000-0000-0000-0000-0000000000a1", adm: "00000000-0000-0000-0000-0000000000a2", pod: "00000000-0000-0000-0000-0000000000a3" };
await db.exec(`
  insert into auth.users (id, email) values ('${U.sa}', 'sa@x'), ('${U.adm}', 'adm@x'), ('${U.pod}', 'pod@x');
  insert into piefirme.organizaciones (id, nombre, estado) values ('${ORG}', 'Org', 'activa');
  insert into piefirme.sedes (id, organizacion_id, clave, nombre) values ('${A}', '${ORG}', 'A', 'Sede A'), ('${B}', '${ORG}', 'B', 'Sede B');
  insert into piefirme.perfiles (id, organizacion_id, rol, nombre) values ('${U.sa}', '${ORG}', 'administrador', 'Super'), ('${U.adm}', '${ORG}', 'administrador', 'Admin'), ('${U.pod}', '${ORG}', 'podologo', 'Pod');
  insert into piefirme.rannix_staff (user_id, nombre) values ('${U.sa}', 'Super');
`);
let fallos = 0;
const como = async (uid, sql) => { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ""}', false); ${uid ? "set role authenticated;" : ""}`); return db.query(sql); };
const ok = (c, m) => { console.log(`  ${c ? "✓" : "✗"} ${m}`); if (!c) fallos++; };
const falla = async (uid, sql, frag, m) => { try { await como(uid, sql); ok(false, `${m} (no falló)`); } catch (e) { ok(!frag || e.message.includes(frag), `${m} → ${e.message.slice(0, 90)}`); } };
const nuevo = async (estado) => {
  await db.exec(`reset role; select set_config('app.c_rpc','on',false);`);
  const id = (await db.query(`insert into piefirme.traspasos (organizacion_id, sede_origen_id, sede_destino_id, estado) values ('${ORG}', '${A}', '${B}', '${estado}') returning id`)).rows[0].id;
  await db.exec(`select set_config('app.c_rpc','off',false);`);
  return id;
};
const existe = async (id) => { await db.exec(`reset role`); return (await db.query(`select 1 from piefirme.traspasos where id = '${id}'`)).rows.length === 1; };
const del = (id, m = "limpieza de prueba") => `select piefirme.traspaso_eliminar('${id}', '${m}')`;

console.log("Eliminar traspasos");
for (const e of ["solicitado", "autorizado", "borrador", "cancelado"]) {
  const id = await nuevo(e);
  await como(U.adm, del(id));
  ok(!(await existe(id)), `administrador elimina un traspaso «${e}»`);
}
let id = await nuevo("borrador");
await falla(U.adm, del(id, " "), "motivo", "sin motivo no se elimina");
await falla(U.pod, del(id), "solo Administración", "podólogo no elimina");
ok(await existe(id), "sigue existiendo tras los rechazos");
id = await nuevo("enviado");
await falla(U.adm, del(id), "cancélalo primero", "en tránsito: hay que cancelarlo antes");
await falla(U.sa, del(id), "cancélalo primero", "en tránsito: ni el superadministrador salta la cancelación");
for (const e of ["recibido_completo", "recibido_con_diferencias"]) {
  id = await nuevo(e);
  await falla(U.pod, del(id), "solo Administración", `podólogo no elimina uno «${e}»`);
  await como(U.adm, del(id));
  ok(!(await existe(id)), `el administrador elimina uno «${e}» (487)`);
  id = await nuevo(e);
  await como(U.sa, del(id));
  ok(!(await existe(id)), `el Superadministrador también elimina uno «${e}»`);
}
await db.exec(`reset role`);
const b = (await db.query(`select count(*)::int n from piefirme.bitacora where entidad = 'traspasos' and accion = 'eliminar'`)).rows[0].n;
const marcadas = (await db.query(`select count(*)::int n from piefirme.bitacora where entidad = 'traspasos' and accion = 'eliminar' and (detalle->>'recibido')::boolean`)).rows[0].n;
ok(marcadas === 4, `los recibidos quedan marcados «recibido» en la bitácora (${marcadas})`);
ok(b === 8, `quedó en bitácora cada eliminación (${b})`);
console.log(fallos ? `\n${fallos} fallo(s)` : "\nTodo en verde");
process.exit(fallos ? 1 : 0);
