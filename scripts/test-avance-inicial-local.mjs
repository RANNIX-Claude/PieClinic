// Prueba (PGlite) de la migración 565: el tablero de avance suma inventario inicial y captura complementaria.
//   node scripts/test-avance-inicial-local.mjs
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
for (const f of archivos.filter((x) => !/^565_/.test(x))) { try { await correr(f); } catch { await db.exec("rollback").catch(() => {}); omitidas++; } }
if (omitidas) console.log(`(${omitidas} migraciones de otros módulos no aplican en PGlite y se omiten)`);

const ORG = "11111111-1111-1111-1111-111111111111", A = "aaaaaaaa-0000-0000-0000-00000000000a", B = "aaaaaaaa-0000-0000-0000-00000000000b", C = "aaaaaaaa-0000-0000-0000-00000000000c";
const ADM = "00000000-0000-0000-0000-0000000000a1", MAR = "00000000-0000-0000-0000-0000000000a2", SUP = "00000000-0000-0000-0000-0000000000a3";
const c = (n) => `c0000000-0000-0000-0000-00000000000${n}`, z = (n) => `d0000000-0000-0000-0000-00000000000${n}`, p = (n) => `99999999-0000-0000-0000-00000000000${n}`;
const cap = (sede, n, prod, cant, corrigio) => `insert into piefirme.conteo_capturas (organizacion_id, sede_id, conteo_id, zona_id, producto_id, cantidad, metodo, creado_por, actualizado_por) values ('${ORG}', '${sede}', '${c(n)}', '${z(n)}', '${p(prod)}', ${cant}, 'manual', '${MAR}', ${corrigio ? `'${corrigio}'` : "null"});`;
await db.exec(`
  insert into auth.users (id, email) values ('${ADM}', 'a@x'), ('${MAR}', 'm@x'), ('${SUP}', 's@x');
  insert into piefirme.organizaciones (id, nombre, estado) values ('${ORG}', 'Org', 'activa');
  insert into piefirme.sedes (id, organizacion_id, clave, nombre) values ('${A}', '${ORG}', 'A', 'Autorizada'), ('${B}', '${ORG}', 'B', 'Con complemento'), ('${C}', '${ORG}', 'C', 'Sin nada');
  insert into piefirme.perfiles (id, organizacion_id, rol, nombre, sedes) values ('${ADM}', '${ORG}', 'administrador', 'Dueño', '{}'), ('${MAR}', '${ORG}', 'inventarista', 'María', array['${A}']::uuid[]), ('${SUP}', '${ORG}', 'supervisor', 'Sup', array['${B}']::uuid[]);
  insert into piefirme.productos (id, organizacion_id, sku, nombre, categoria, tipo, iva_tipo, estado) values ${[1, 2, 3].map((n) => `('${p(n)}', '${ORG}', 'A-${n}', 'Producto ${n}', 'Movilidad', 'venta', '16', 'activo')`).join(", ")};
  insert into piefirme.conteos_fisicos (id, organizacion_id, sede_id, tipo, estado, complemento, created_at) values
    ('${c(1)}', '${ORG}', '${A}', 'inicial', 'cancelado', false, now() - interval '9 days'), ('${c(2)}', '${ORG}', '${A}', 'inicial', 'borrador', false, now() - interval '5 days'), ('${c(3)}', '${ORG}', '${A}', 'inicial', 'borrador', true, now() - interval '1 day'),
    ('${c(4)}', '${ORG}', '${B}', 'inicial', 'borrador', false, now() - interval '5 days'), ('${c(5)}', '${ORG}', '${B}', 'inicial', 'borrador', true, now() - interval '1 day');
  ${[[1, A], [2, A], [3, A], [4, B], [5, B]].map(([n, s]) => `insert into piefirme.conteo_zonas (id, organizacion_id, sede_id, conteo_id, nombre) values ('${z(n)}', '${ORG}', '${s}', '${c(n)}', 'Móvil');`).join("\n")}
  set session_replication_role = replica;
  ${cap(A, 1, 3, 50)} ${cap(A, 2, 1, 4)} ${cap(A, 2, 2, 1, ADM)} ${cap(B, 4, 1, 2)} ${cap(B, 5, 3, 6)}
  update piefirme.conteos_fisicos set estado = 'autorizado' where id in ('${c(2)}', '${c(4)}');
  set session_replication_role = origin;
`);
let fallos = 0;
const ok = (x, m, extra) => { console.log(`${x ? "  ✓" : "  ✗"} ${m}`, x ? "" : JSON.stringify(extra)); if (!x) fallos++; };
const como = (u) => db.exec(`reset role; select set_config('request.jwt.claim.sub', '${u ?? ""}', false); ${u ? "set role authenticated" : "set role anon"}`);
const tablero = async () => { try { return (await db.query("select piefirme.inv_avance_tablero() r")).rows[0].r; } catch (e) { return { error: e.message }; } };
const sede = (t, id) => t.sedes.find((s) => s.sede_id === id);
await como(ADM);
const antes = await tablero(); ok(sede(antes, A)?.capturas === 0, "sin la 565 se reproduce la falla: la complementaria vacía esconde lo autorizado", antes);
await db.exec("reset role"); await correr("565_avance_inventario_completo.sql"); await correr("565_avance_inventario_completo.sql"); await como(ADM);
const t = await tablero(), a = sede(t, A), b = sede(t, B);
ok(a.capturas === 2 && Number(a.piezas) === 5 && a.estado === "autorizado" && a.complemento_pendientes === 0, "sucursal autorizada con complementaria vacía: sale completa; lo cancelado no cuenta", a);
ok(b.capturas === 2 && Number(b.piezas) === 8 && b.complemento_pendientes === 1, "suma el inicial y la complementaria", b);
ok(sede(t, C).capturas === 0, "la sucursal sin nada sigue sin captura", sede(t, C));
ok(t.productos_distintos === 3, "productos sin repetir entre sucursales", t.productos_distintos);
ok(t.serie.length > 0 && t.serie.every((r) => r.persona === "María"), "la captura corregida sigue siendo de quien la hizo", t.serie);
await como(SUP); const s = await tablero(); ok(s.sedes?.length === 1 && s.productos_distintos === 2, "el supervisor ve solo su sucursal", s);
await como(MAR); ok(/solo Administración/.test((await tablero()).error ?? ""), "el inventarista no entra");
await como(null); ok(/permission denied/.test((await tablero()).error ?? ""), "sin sesión no entra");
console.log(fallos ? `\n${fallos} fallas` : "\ntodo bien"); process.exit(fallos ? 1 : 0);
