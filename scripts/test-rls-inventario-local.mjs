// Prueba (PGlite) de la migración 614 (permisos de inventario evaluados una sola vez): cada rol ve exactamente lo mismo que antes.
//   node scripts/test-rls-inventario-local.mjs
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
const NUEVAS = ["614_rls_inventario_una_vez.sql"];
for (const f of archivos.filter((x) => !NUEVAS.includes(x))) { try { await correr(f); } catch { await db.exec("rollback").catch(() => {}); omitidas++; } }
if (omitidas) console.log(`(${omitidas} migraciones de otros módulos no aplican en PGlite y se omiten)`);

const ORG = "11111111-1111-1111-1111-111111111111", OTRA = "22222222-2222-2222-2222-222222222222";
const CEN = "aaaaaaaa-0000-0000-0000-00000000000a", PAB = "aaaaaaaa-0000-0000-0000-00000000000b";
const ADM = "00000000-0000-0000-0000-0000000000a1", ENC = "00000000-0000-0000-0000-0000000000a2", AJENO = "00000000-0000-0000-0000-0000000000a3";
const PROV = "77777777-0000-0000-0000-000000000001", p = (n) => `99999999-0000-0000-0000-00000000000${n}`, e = (n) => `88888888-0000-0000-0000-00000000000${n}`;
await db.exec(`
  insert into auth.users (id, email) values ('${ADM}', 'a@x'), ('${ENC}', 'e@x'), ('${AJENO}', 'o@x');
  insert into piefirme.organizaciones (id, nombre, estado) values ('${ORG}', 'Org', 'activa'), ('${OTRA}', 'Otra', 'activa');
  insert into piefirme.sedes (id, organizacion_id, clave, nombre) values ('${CEN}', '${ORG}', 'A', 'Centenario'), ('${PAB}', '${ORG}', 'B', 'Pabellón');
  insert into piefirme.perfiles (id, organizacion_id, rol, nombre, sedes) values ('${ADM}', '${ORG}', 'administrador', 'Admin', '{}'), ('${ENC}', '${ORG}', 'encargado', 'Encargada', array['${CEN}']::uuid[]), ('${AJENO}', '${OTRA}', 'administrador', 'Ajeno', '{}');
  insert into piefirme.proveedores (id, organizacion_id, clave, nombre) values ('${PROV}', '${ORG}', 'LAB', 'Laboratorio');
  insert into piefirme.productos (id, organizacion_id, sku, nombre, categoria, tipo, iva_tipo, estado, maneja_lote, maneja_caducidad) values
    ('${p(1)}', '${ORG}', 'A-1', 'Crema', 'Farmacia', 'venta', 'exento', 'activo', false, false), ('${p(2)}', '${ORG}', 'A-2', 'Antibiótico', 'Farmacia', 'venta', 'exento', 'activo', true, true);`);
let fallos = 0;
const ok = (c, m, extra = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${m}${c ? "" : ` ${extra}`}`); if (!c) fallos++; };
const como = async (uid, fn) => {
  await db.exec(`select set_config('request.jwt.claim.sub', '${uid}', false); select set_config('request.jwt.claim.role', 'authenticated', false); set role authenticated;`);
  try { return await fn(); } finally { await db.exec("reset role"); }
};
const q = async (uid, sql, v = []) => como(uid, async () => (await db.query(sql, v)).rows);
const falla = async (uid, sql, v = []) => { try { await q(uid, sql, v); return null; } catch (x) { return x.message; } };
const dia = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const SUP = "00000000-0000-0000-0000-0000000000b1", OPE = "00000000-0000-0000-0000-0000000000b2", POD = "00000000-0000-0000-0000-0000000000b3", INA = "00000000-0000-0000-0000-0000000000b4", INV = "00000000-0000-0000-0000-0000000000b5", NADIE = "00000000-0000-0000-0000-0000000000b9";
const EXT = "aaaaaaaa-0000-0000-0000-0000000000ff", PX = "99999999-0000-0000-0000-0000000000ff";
await db.exec(`
  insert into auth.users (id, email) values ('${SUP}', 's@x'), ('${OPE}', 'op@x'), ('${POD}', 'p@x'), ('${INA}', 'i@x'), ('${INV}', 'v@x');
  insert into piefirme.perfiles (id, organizacion_id, rol, nombre, sedes, activo) values ('${SUP}', '${ORG}', 'supervisor', 'S', array['${PAB}']::uuid[], true), ('${OPE}', '${ORG}', 'operario', 'O', '{}', true),
    ('${POD}', '${ORG}', 'podologo', 'P', array['${CEN}', '${PAB}']::uuid[], true), ('${INA}', '${ORG}', 'administrador', 'I', '{}', false), ('${INV}', '${ORG}', 'inventarista', 'V', array['${CEN}']::uuid[], true);
  insert into piefirme.sedes (id, organizacion_id, clave, nombre) values ('${EXT}', '${OTRA}', 'X', 'Ajena');
  insert into piefirme.productos (id, organizacion_id, sku, nombre, categoria, tipo, iva_tipo, estado) values ('${PX}', '${OTRA}', 'X-1', 'Ajeno', 'Farmacia', 'venta', 'exento', 'activo');
  insert into piefirme.proveedor_productos (organizacion_id, proveedor_id, producto_id, ultimo_costo) values ('${ORG}', '${PROV}', '${p(1)}', 10);
  insert into piefirme.precios (organizacion_id, item_tipo, producto_id, sede_id, precio, vigente_desde) values ('${ORG}', 'producto', '${p(1)}', null, 50, current_date - 5), ('${ORG}', 'producto', '${p(1)}', '${CEN}', 55, current_date - 5), ('${ORG}', 'producto', '${p(1)}', '${PAB}', 60, current_date - 5);
  insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, costo_unitario, nota) values ('${ORG}', '${CEN}', '${p(1)}', 'ajuste', 5, 10, 'x'), ('${ORG}', '${PAB}', '${p(1)}', 'ajuste', 7, 10, 'x'), ('${OTRA}', '${EXT}', '${PX}', 'ajuste', 3, 10, 'x');
`);
await q(ADM, "select piefirme.compra_registrar($1::jsonb, $2::jsonb) r", [JSON.stringify({ sede_id: CEN, proveedor_id: PROV, fecha: dia(0), folio: "F1", subtotal: 20, total: 20, fuente: "manual" }), JSON.stringify([{ producto_id: p(1), cantidad: 2, costo_unitario: 10 }])]);
const TABLAS = ["productos", "inventario_sede", "proveedor_productos", "proveedores", "precios", "compras_documentos", "compras_renglones", "movimientos_inventario", "prp_productos", "prp_inventario"];
const USUARIOS = { administrador: ADM, encargada: ENC, supervisor: SUP, operario: OPE, podologo: POD, inactivo: INA, inventarista: INV, ajeno: AJENO, sin_perfil: NADIE };
const foto = async () => { const o = {}; for (const [n, u] of Object.entries(USUARIOS)) for (const t of TABLAS) o[`${n}·${t}`] = await q(u, `select count(*)::int n, md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by x.id), '')) h from piefirme.${t} x`).then((r) => `${r[0].n} ${r[0].h}`).catch((e) => `error ${e.message}`); return o; };
const pol = async () => (await db.query("select tablename, policyname, cmd, qual, with_check from pg_policies where schemaname = 'piefirme' order by 1, 2, 3")).rows;
const antes = await foto(), polAntes = await pol();
for (const f of NUEVAS) await correr(f);
for (const f of NUEVAS) await correr(f);   // repetible
const despues = await foto(), polDespues = await pol();
console.log("614 · mismos permisos, evaluados una vez");
const dif = Object.keys(antes).filter((k) => antes[k] !== despues[k]);
ok(!dif.length, `los ${Object.keys(USUARIOS).length} tipos de usuario ven lo mismo en ${TABLAS.length} tablas y vistas`, dif.map((k) => `${k}: ${antes[k]} → ${despues[k]}`).join("; "));
const nn = (k) => parseInt(despues[k]);
ok(nn("administrador·inventario_sede") === 2 && nn("encargada·inventario_sede") === 1 && nn("supervisor·inventario_sede") === 1 && nn("ajeno·inventario_sede") === 1 && nn("inactivo·inventario_sede") === 0, "la prueba sí distingue sucursales, otra organización e inactivos", JSON.stringify(Object.entries(despues).filter(([k]) => /inventario_sede/.test(k))));
ok(nn("encargada·precios") === 2 && nn("administrador·precios") === 3, "precio de lista para todos; el de sucursal, solo la suya");
const escr = (l) => JSON.stringify(l.filter((x) => x.cmd !== "SELECT"));
ok(escr(polAntes) === escr(polDespues) && polAntes.length === polDespues.length, "las políticas de escritura no cambiaron");
const tocadas = polDespues.filter((x) => x.cmd === "SELECT" && TABLAS.includes(x.tablename));
ok(tocadas.length > 0 && tocadas.every((x) => !/puede_sede\(/.test(x.qual)), "ya no se pregunta por sucursal en cada renglón", JSON.stringify(tocadas.map((x) => x.qual)));
const op = (await db.query("select relname, reloptions::text o from pg_class where relname in ('prp_productos', 'prp_inventario')")).rows;
ok(op.length === 2 && op.every((x) => /security_invoker=true/.test(x.o)), "las vistas siguen respetando los permisos de quien consulta");
console.log(fallos ? `\n${fallos} falla(s)` : "\nTodo bien");
process.exit(fallos ? 1 : 0);
