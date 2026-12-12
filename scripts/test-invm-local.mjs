// Prueba de comportamiento (PGlite, sin tocar Supabase) de las migraciones 336-337 y 342-343: inventario móvil por sucursal.
//   node scripts/test-invm-local.mjs
// Recorre: liga → alta pendiente → aprobación → conteo sin corte → captura con foto → precio observado → aprobación de precio → producto nuevo → avance → reporte de venta.
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { ROOT } from "./lib/env.mjs";

const dir = path.join(ROOT, "migraciones");
const archivos = fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort().filter((f) => [parseInt(f, 10)].some((n) => n <= 337 || n === 396 || n === 342 || n === 343 || n === 344 || n === 354 || n === 355 || n === 356 || n === 357 || n === 362 || n === 363 || n === 350 || n === 351 || n === 352 || n === 353));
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
const U = { admin: "00000000-0000-0000-0000-0000000000a1", inv: "00000000-0000-0000-0000-0000000000b1", inv2: "00000000-0000-0000-0000-0000000000b2", rec: "00000000-0000-0000-0000-0000000000c1" };
await db.exec(`
  insert into auth.users (id, email) values ('${U.admin}', 'a@x'), ('${U.inv}', 'i@x'), ('${U.inv2}', 'i2@x'), ('${U.rec}', 'r@x');
  insert into piefirme.organizaciones (id, nombre, estado) values ('${ORG}', 'Org', 'activa');
  insert into piefirme.sedes (id, organizacion_id, clave, nombre) values ('${A}', '${ORG}', 'A', 'Sede A'), ('${B}', '${ORG}', 'B', 'Sede B');
  insert into piefirme.perfiles (id, organizacion_id, rol, nombre, sedes) values ('${U.admin}', '${ORG}', 'administrador', 'Dueño', '{}'), ('${U.rec}', '${ORG}', 'operario', 'Operario Prueba', '{}');
  insert into piefirme.productos (id, organizacion_id, sku, codigo_barras, nombre, categoria, tipo, iva_tipo, estado) values
    ('99999999-0000-0000-0000-000000000001', '${ORG}', 'SKU-1', '7501', 'Bastón', 'Ortopedia', 'venta', 'exento', 'activo');
`);

let fallos = 0;
const como = async (uid, sql) => { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ""}', false); ${uid ? "set role authenticated;" : ""}`); return db.query(sql); };
const ok = (c, m) => { console.log(`  ${c ? "✓" : "✗"} ${m}`); if (!c) fallos++; };
const falla = async (uid, sql, frag, m) => { try { await como(uid, sql); ok(false, `${m} (no falló)`); } catch (e) { ok(!frag || e.message.includes(frag), `${m} → ${e.message.slice(0, 80)}`); } };
const P = "99999999-0000-0000-0000-000000000001";

console.log("Ligas y alta");
const liga = (await como(U.admin, `select piefirme.invm_liga_crear('${A}', 7) as r`)).rows[0].r;
ok(liga.token?.length > 40, "Administración genera la liga de Sede A");
const t2 = (await como(U.admin, `select piefirme.invm_liga_crear('${A}', 7) as r`)).rows[0].r;
ok((await como(U.admin, `select count(*)::int n from piefirme.inv_ligas where estado = 'activa' and sede_id = '${A}'`)).rows[0].n === 1, "una sola liga viva por sucursal (la anterior se revoca)");
await db.exec(`reset role;`);
await falla(null, `select piefirme.invm_liga_consumir('${liga.token}', '${U.inv}', 'Luis', '55', 'i@x')`, null, "la liga revocada no sirve");
ok(((await db.query(`select piefirme.invm_liga_ver('${t2.token}') as r`)).rows[0].r?.sede) === "Sede A", "invm_liga_ver devuelve solo el nombre de la sucursal");
await db.query(`select piefirme.invm_liga_consumir('${t2.token}', '${U.inv}', 'Luis', '5512345678', 'i@x')`);
const per = (await db.query(`select rol::text rol, activo, sedes from piefirme.perfiles where id = '${U.inv}'`)).rows[0];
ok(per.rol === "inventarista" && per.activo === false && per.sedes[0] === A, "queda inventarista INACTIVO y ligado a su sucursal");
await falla(U.inv, `select piefirme.invm_contexto()`, "no puede capturar", "pendiente: no puede capturar");
await falla(U.inv, `select piefirme.invm_liga_crear('${A}')`, "Administración", "el inventarista no genera ligas");
await falla(U.inv, `select piefirme.invm_pendientes()`, "Administración", "el inventarista no ve solicitudes");
ok((await como(U.admin, `select jsonb_array_length(piefirme.invm_pendientes()) n`)).rows[0].n === 1, "Administración ve la solicitud");
await como(U.admin, `select piefirme.invm_usuario_resolver('${U.inv}', true)`);

console.log("Conteo sin corte");
await falla(U.inv, `select piefirme.invm_contexto()`, "todavía no abre", "sin conteo abierto no cuenta");
const arr = (await como(U.admin, `select piefirme.invm_arrancar(false) as r`)).rows[0].r;
ok(arr.abiertos === 2, "abre el conteo de las 2 sucursales");
ok((await como(U.admin, `select count(*)::int n from piefirme.conteos_fisicos where corte_en is not null`)).rows[0].n === 0, "sin corte de ventas");
const ctx = (await como(U.inv, `select piefirme.invm_contexto() as c`)).rows[0].c;
ok(ctx.sede === A && ctx.zona && ctx.ciego === false, "el inventarista ve su sucursal y su zona");

console.log("Captura");
const b = (await como(U.inv, `select piefirme.invm_buscar('7501') as r`)).rows[0].r;
ok(b?.id === P && !("costo" in b) && !JSON.stringify(b).includes("costo"), "encuentra el producto y no expone costos");
ok((await como(U.inv, `select piefirme.invm_buscar('NOEXISTE') as r`)).rows[0].r === null, "código desconocido → null");
await falla(U.inv, `select piefirme.invm_guardar('${P}', -1, null, null)`, "cero o más", "no acepta cantidad negativa");
await falla(U.inv, `select piefirme.invm_guardar('${P}', 3, null, '${ORG.replace(/1/g, "2")}/x/y.jpg')`, "ruta de foto", "no acepta foto de otra clínica");
const g = (await como(U.inv, `select piefirme.invm_guardar('${P}', 4, 450, '${ORG}/${A}/productos/f1.jpg') as r`)).rows[0].r;
ok(g.ok && g.precio_en_revision === true, "guarda 4 pzas, foto y precio en revisión (no hay precio vigente)");
ok((await como(U.admin, `select cantidad::int c from piefirme.conteo_capturas where producto_id = '${P}'`)).rows[0].c === 4, "la captura quedó en el conteo");
ok((await como(U.admin, `select count(*)::int n from piefirme.inv_precios_observados where estado = 'pendiente'`)).rows[0].n === 1, "precio observado pendiente");
ok((await como(U.inv, `select count(*)::int n from piefirme.inv_precios_observados`)).rows[0].n === 0, "el inventarista no lee la tabla de precios (RLS: cero filas)");
ok((await como(U.inv, `select count(*)::int n from piefirme.conteo_capturas`)).rows[0].n === 0, "ni las capturas directo (solo por funciones)");
await falla(U.inv, `select piefirme.invm_precio_resolver(array[gen_random_uuid()], true)`, "Administración", "el inventarista no aprueba precios");
const lista = (await como(U.admin, `select piefirme.invm_precios_lista('pendiente') as r`)).rows[0].r;
const rs = (await como(U.admin, `select piefirme.invm_precio_resolver(array['${lista[0].id}']::uuid[], true) as r`)).rows[0].r;
ok(rs.resueltos === 1 && rs.con_error === 0, "Administración aprueba el precio");
ok((await como(U.admin, `select precio::int p from piefirme.precios where producto_id = '${P}' and item_tipo = 'producto' order by vigente_desde desc limit 1`)).rows[0].p === 450, "el precio quedó en el histórico de precios");

console.log("Producto nuevo y avance");
await falla(U.inv, `select piefirme.invm_producto_nuevo('7501', 'Dup', 1, null, null)`, "ya existe", "no duplica un código existente");
const n = (await como(U.inv, `select piefirme.invm_producto_nuevo('INT-1', 'Crema nueva', 6, 120, '${ORG}/${A}/productos/f2.jpg') as r`)).rows[0].r;
ok(n.estado === "provisional", "producto nuevo queda provisional");
const av = (await como(U.admin, `select piefirme.invm_avance() as r`)).rows[0].r;
const fa = av.find((x) => x.sede_id === A);
ok(fa.contados === 2 && fa.con_foto === 2 && fa.nuevos === 1 && fa.precios_pendientes === 1 && fa.personas_activas === 1, "avance de Sede A: 2 contados, 2 con foto, 1 nuevo, 1 precio pendiente, 1 persona");
ok(av.find((x) => x.sede_id === B).contados === 0, "Sede B sin capturas");
const mis = (await como(U.inv, `select piefirme.invm_mis_capturas(30) as r`)).rows[0].r;
ok(mis.length === 2, "el inventarista ve lo que contó");

console.log("A ciegas");
await como(U.admin, `select piefirme.invm_arrancar(true)`);
ok((await como(U.inv, `select piefirme.invm_buscar('7501') as r`)).rows[0].r.existencia_sistema === null, "a ciegas no muestra la existencia registrada");

console.log("Ventas");
await db.exec(`reset role; set session_replication_role = replica;
  insert into piefirme.turnos_caja (id, organizacion_id, sede_id, cajero_id) values ('77777777-0000-0000-0000-000000000001', '${ORG}', '${A}', '${U.admin}');
  insert into piefirme.ventas (organizacion_id, sede_id, folio, estado, total, turno_id, cobrada_en, origen) values
    ('${ORG}', '${A}', 'A-001', 'cobrada', 800, '77777777-0000-0000-0000-000000000001', now(), 'mostrador'),
    ('${ORG}', '${A}', 'A-002', 'cobrada', 750, '77777777-0000-0000-0000-000000000001', now(), 'mostrador'),
    ('${ORG}', '${A}', 'A-003', 'cobrada', 500, '77777777-0000-0000-0000-000000000001', now(), 'mostrador'),
    ('${ORG}', '${B}', 'B-001', 'cobrada', 300, '77777777-0000-0000-0000-000000000001', now(), 'mostrador'),
    ('${ORG}', '${A}', 'A-004', 'por_cobrar', 200, null, null, 'mostrador');
  set session_replication_role = origin;`);
const fol = (await db.query(`select folio from piefirme.ventas order by created_at, folio`)).rows.map((r) => r.folio);
ok(fol.includes("A-001"), "las ventas de prueba conservan su folio");
const v1 = (await como(U.inv, `select piefirme.invm_venta_reportar('A-001', 800, 800, '${ORG}/${A}/ventas/n.jpg', '${ORG}/${A}/ventas/t.jpg', null) as r`)).rows[0].r;
const v2 = (await como(U.inv, `select piefirme.invm_venta_reportar('A-002', 800, 750, '${ORG}/${A}/ventas/n2.jpg', '${ORG}/${A}/ventas/t2.jpg', 'no cuadra') as r`)).rows[0].r;
ok(v1.estado === "reportado" && v2.estado === "por_revisar", "cuadra → reportado; no cuadra → por revisar");
await falla(U.inv, `select piefirme.invm_ventas_lista(null)`, "Administración", "el inventarista no lee las ventas reportadas");
const vl = (await como(U.admin, `select piefirme.invm_ventas_lista('por_revisar') as r`)).rows[0].r;
ok(vl.length === 1, "Administración ve la que está por revisar");
ok(v1.cruce === "encontrado" && vl[0].cruce === "encontrado" && Number(vl[0].total_sistema) === 750, "el folio se cruza contra la venta real y trae el total del sistema");
const rep = async (folio, n, t) => (await como(U.inv, `select piefirme.invm_venta_reportar(${folio === null ? "null" : `'${folio}'`}, ${n}, ${t}, '${ORG}/${A}/ventas/x.jpg', '${ORG}/${A}/ventas/y.jpg', null) as r`)).rows[0].r;
const c1 = await rep("a 003", 500, 500); ok(c1.cruce === "encontrado" && c1.estado === "reportado", "folio con minúsculas y espacios se encuentra");
const c2 = await rep("A-999", 100, 100); ok(c2.cruce === "no_encontrado" && c2.estado === "por_revisar", "folio inexistente → por revisar");
const c3 = await rep("B-001", 300, 300); ok(c3.cruce === "otra_sucursal" && c3.estado === "por_revisar", "folio de otra sucursal → por revisar");
const c4 = await rep("A-004", 200, 200); ok(c4.cruce === "sin_cobrar" && c4.estado === "por_revisar", "ticket sin cobrar → por revisar");
const c5 = await rep("A-001", 900, 900); ok(c5.cruce === "monto_distinto" && c5.estado === "por_revisar", "total distinto al del sistema → por revisar");
const c6 = await rep(null, 100, 100); ok(c6.cruce === "sin_folio" && c6.estado === "por_revisar", "sin folio → por revisar");
ok(!("total_sistema" in c5), "al empleado no se le devuelve el total del sistema");
await falla(U.inv, `select piefirme.invm_ventas_conciliar_cuadradas()`, "Administración", "el inventarista no concilia");
const nc = (await como(U.admin, `select piefirme.invm_ventas_conciliar_cuadradas() n`)).rows[0].n;
ok(nc === 2, `concilia de un jalón solo las que cuadran (A-001 y A-003): ${nc}`);
await como(U.admin, `select piefirme.invm_venta_resolver('${vl[0].id}')`);

console.log("Sucursal asignada");
ok((await db.query(`select inv_sede_id from piefirme.perfiles where id = '${U.inv}'`)).rows[0].inv_sede_id === A, "el alta por liga fija la sucursal asignada");
await falla(U.rec, `select piefirme.invm_contexto()`, "no te asigna la sucursal", "recepción con acceso a todas las sucursales NO cuenta sin asignación");
await falla(U.rec, `select piefirme.invm_asignar_sede('${U.rec}', '${B}')`, "Administración", "un usuario no se asigna solo");
await como(U.admin, `select piefirme.invm_asignar_sede('${U.rec}', '${B}')`);
ok((await como(U.rec, `select piefirme.invm_contexto() as c`)).rows[0].c.sede === B, "tras asignarla cuenta en la sucursal asignada (B)");
ok((await como(U.admin, `select jsonb_array_length(piefirme.invm_personal()) n`)).rows[0].n === 2, "invm_personal lista a los usuarios habilitables");
ok((await como(U.admin, `select (piefirme.invm_avance()) as r`)).rows[0].r.find((x) => x.sede_id === B).personas_activas === 1, "el avance cuenta a la persona en B");
await como(U.admin, `select piefirme.invm_asignar_sede('${U.rec}', null)`);
await falla(U.rec, `select piefirme.invm_contexto()`, "no te asigna la sucursal", "al quitarla vuelve a no poder contar");
await db.exec(`reset role; insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000d1', 'n@x'); insert into piefirme.perfiles (id, organizacion_id, rol, nombre, sedes, activo) values ('00000000-0000-0000-0000-0000000000d1', '${ORG}', 'inventarista', 'Nuevo', '{}', false);`);
await falla(U.admin, `select piefirme.invm_usuario_resolver('00000000-0000-0000-0000-0000000000d1', true)`, "elige la sucursal", "aprobar sin sucursal se rechaza");
await como(U.admin, `select piefirme.invm_usuario_resolver('00000000-0000-0000-0000-0000000000d1', true, '${B}')`);
ok((await como(U.admin, `select inv_sede_id, activo from piefirme.perfiles where id = '00000000-0000-0000-0000-0000000000d1'`)).rows[0].inv_sede_id === B, "aprobar con sucursal la asigna");

console.log("Levantamiento");
const lev = (await como(U.admin, `select piefirme.invm_levantamiento(null, 100) as r`)).rows[0].r;
ok(lev.length === 2 && lev.every((x) => x.hora && x.persona === "Luis" === (x.persona === "Luis") ), "el administrador ve el levantamiento con hora");
const l1 = lev.find((x) => x.producto === "Bastón");
ok(l1.persona !== "—" && l1.cantidad === 4 && l1.importe === 1800 && l1.foto_path && !JSON.stringify(l1).includes("costo"), "trae quién, piezas, importe (4 × 450), foto y sin costos");
ok(lev.find((x) => x.producto === "Crema nueva").nuevo === true, "marca los productos nuevos");
ok(lev.every((x) => x.producto_id), "cada captura trae producto_id para el catálogo");
await falla(U.inv, `select piefirme.invm_levantamiento(null, 10)`, "Administración", "el inventarista no ve el levantamiento");
ok((await como(U.admin, `select jsonb_array_length(piefirme.invm_levantamiento('${B}', 10)) n`)).rows[0].n === 0, "filtra por sucursal");

console.log("Talla y color del producto nuevo");
await como(U.inv, `select piefirme.invm_producto_nuevo('INT-TALLA', 'Soporte hombro magnético', 1, 900, '${ORG}/${A}/productos/f9.jpg', 'M', 'Negro')`);
const tl = (await como(U.admin, `select talla, color from piefirme.productos where sku = 'PROV-INT-TALLA'`)).rows[0];
ok(tl.talla === "M" && tl.color === "Negro", "guarda talla y color del producto nuevo");

console.log("Dos fotos, modelo y descripción");
await como(U.inv, `select piefirme.invm_producto_nuevo('INT-2FOTOS', 'Rodillera ajustable', 1, 450, '${ORG}/${A}/productos/f10.jpg', 'G', 'Beige', '${ORG}/${A}/productos/f10b.jpg', 'RK-200', 'Rodillera ajustable de neopreno con soporte lateral')`);
const df = (await como(U.admin, `select provisional_foto_atras_path fa, modelo, descripcion_web d, talla from piefirme.productos where sku = 'PROV-INT-2FOTOS'`)).rows[0];
ok(df.fa?.endsWith("f10b.jpg") && df.modelo === "RK-200" && df.d.includes("neopreno") && df.talla === "G", "guarda foto de atrás, modelo y descripción");
const lv2 = (await como(U.admin, `select piefirme.invm_levantamiento(null, 500) r`)).rows[0].r.find(x => x.codigo === "INT-2FOTOS");
ok(lv2 && lv2.foto_atras_path && lv2.modelo === "RK-200" && lv2.color === "Beige", "el levantamiento trae foto de atrás, modelo, talla y color");
await falla(U.inv, `select piefirme.invm_producto_nuevo('INT-2F-MAL', 'X producto', 1, 10, '${ORG}/${A}/productos/a.jpg', null, null, 'otra-org/${A}/productos/b.jpg')`, "ruta", "la foto de atrás de otra organización se rechaza");

console.log("Catálogo para trabajar sin conexión");
const cat = (await como(U.inv, `select piefirme.invm_catalogo() r`)).rows[0].r;
ok(Array.isArray(cat.productos) && cat.productos.length > 0 && cat.productos[0].i && "n" in cat.productos[0], "el inventarista baja el catálogo compacto");
ok(!JSON.stringify(cat).includes("costo"), "el catálogo no trae costos");
ok(cat.productos.some(x => x.c === "INT-2FOTOS" || x.s === "PROV-INT-2FOTOS"), "incluye también los productos provisionales");
await falla(U.rec, `select piefirme.invm_catalogo()`, "", "quien no es inventarista no baja el catálogo")

console.log("Buscar por nombre y ligar código");
const bn = (await como(U.inv, `select piefirme.invm_buscar_nombre('bastón', 10) r`)).rows[0].r;
ok(bn.length >= 1 && bn[0].nombre && !JSON.stringify(bn).includes("costo"), "busca por nombre y no trae costos");
const pid = bn[0].id;
await como(U.inv, `select piefirme.invm_ligar_codigo('${pid}', 'EAN-LIGADO-1')`);
ok((await como(U.inv, `select piefirme.invm_buscar('EAN-LIGADO-1') r`)).rows[0].r?.id === pid || JSON.stringify((await como(U.inv, `select piefirme.invm_buscar('EAN-LIGADO-1') r`)).rows[0].r).includes(pid), "el código ligado ya encuentra el producto");
await falla(U.inv, `select piefirme.invm_ligar_codigo('${(await como(U.admin, `select id from piefirme.productos where nombre = 'Crema nueva'`)).rows[0].id}', 'EAN-LIGADO-1')`, "otro producto", "un código no se liga a dos productos");
ok((await como(U.inv, `select piefirme.invm_buscar_nombre('ba', 10) r`)).rows[0].r.length === 0, "con menos de 3 letras no busca");

console.log("Alta de producto nuevo");
const cap = (await como(U.admin, `select k.id, k.producto_id from piefirme.conteo_capturas k join piefirme.productos p on p.id = k.producto_id where p.nombre = 'Crema nueva'`)).rows[0];
await falla(U.inv, `select piefirme.invm_alta_producto('${cap.id}', 150, 'Cremas')`, "Administración", "el inventarista no da de alta");
await falla(U.admin, `select piefirme.invm_alta_producto('${cap.id}', 0, 'Cremas')`, "precio", "sin precio no se da de alta");
await como(U.admin, `select piefirme.invm_alta_producto('${cap.id}', 150, 'Cremas')`);
const alta = (await como(U.admin, `select p.estado, (select precio from piefirme.precios where producto_id = p.id order by created_at desc limit 1) pr, (select existencia from piefirme.inventario_sede where producto_id = p.id and sede_id = '${A}') ex from piefirme.productos p where p.id = '${cap.producto_id}'`)).rows[0];
ok(alta.estado === "activo" && Number(alta.pr) === 150 && Number(alta.ex) === 6, "queda activo, con precio de lista y 6 piezas en SU sucursal");
await como(U.admin, `select piefirme.invm_alta_producto('${cap.id}', 150, 'Cremas')`);
ok(Number((await como(U.admin, `select existencia ex from piefirme.inventario_sede where producto_id = '${cap.producto_id}' and sede_id = '${A}'`)).rows[0].ex) === 6, "repetirlo no duplica la existencia");

console.log("Alta por invitación");
await falla(U.admin, `select piefirme.invitacion_crear('nuevo1@x.com', 'inventarista', '{}', 'Nuevo')`, "UNA sola", "inventarista sin sucursal no se invita");
await falla(U.admin, `select piefirme.invitacion_crear('nuevo1@x.com', 'inventarista', array['${A}','${B}']::uuid[], 'Nuevo')`, "UNA sola", "inventarista con dos sucursales no se invita");
const inv1 = (await como(U.admin, `select piefirme.invitacion_crear('nuevo1@x.com', 'inventarista', array['${B}']::uuid[], 'Nuevo') r`)).rows[0].r;
await db.exec(`reset role; insert into auth.users (id) values ('cccccccc-0000-0000-0000-0000000000c1') on conflict do nothing;`);
await db.query(`select piefirme.invitacion_consumir('${inv1.token}', 'cccccccc-0000-0000-0000-0000000000c1')`);
ok((await db.query(`select inv_sede_id::text s from piefirme.perfiles where id = 'cccccccc-0000-0000-0000-0000000000c1'`)).rows[0].s === B, "al aceptar la invitación queda asignada su sucursal");

console.log("Roles operario y encargado (350-351)");
const resto = (await db.query(`select (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('piefirme','piefirme_app') and p.prosrc like '%''recepcion''%' and p.proname <> all (array['ctl_recepcion_registrar','equipo_directorio','personal_de_mi_sucursal','c_recepcion_linea_bi','cargo','ctl_sello_verificar_interno'])) f, (select count(*) from pg_policies where schemaname in ('piefirme','storage') and (coalesce(qual,'')||coalesce(with_check,'')) ~ 'recepcion') p`)).rows[0];
ok(Number(resto.f) === 0 && Number(resto.p) === 0, `ninguna función ni política conserva el literal 'recepcion' (funciones ${resto.f}, políticas ${resto.p})`);
const sinEnc = (await db.query(`select count(*) n from pg_policies where schemaname = 'piefirme' and (coalesce(qual,'')||coalesce(with_check,'')) ~ '''operario''' and (coalesce(qual,'')||coalesce(with_check,'')) !~ '''encargado'''`)).rows[0].n;
ok(Number(sinEnc) === 0, `toda política que nombra al operario nombra también al encargado (faltan ${sinEnc})`);
const sinEncF = (await db.query(`select string_agg(p.proname, ', ') n from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('piefirme','piefirme_app') and p.prosrc ~ '''operario''' and p.prosrc !~ '''encargado''' and p.proname <> all (array['equipo_directorio','personal_de_mi_sucursal','cargo','ctl_recepcion_registrar'])`)).rows[0].n;
ok(!sinEncF, `toda función que nombra al operario nombra también al encargado (faltan: ${sinEncF ?? "ninguna"})`);
const ENC = "00000000-0000-0000-0000-0000000000e1";
await db.exec(`insert into auth.users (id, email) values ('${ENC}', 'enc@x'); insert into piefirme.perfiles (id, organizacion_id, rol, nombre, sedes) values ('${ENC}', '${ORG}', 'encargado', 'Encargado Prueba', array['${A}']::uuid[]);`);
for (const [n, u] of [["operario", U.rec], ["encargado", ENC]]) {
  const r = (await como(u, `select piefirme.producto_por_codigo('7501') as r`).catch((e) => ({ rows: [{ r: "ERR " + e.message }] }))).rows[0].r;
  ok(!String(r).startsWith("ERR"), `${n} consulta producto por código (${String(JSON.stringify(r)).slice(0, 50)})`);
}

console.log("Desactivar");
await como(U.admin, `select piefirme.invm_usuario_resolver('${U.inv}', false)`);
await falla(U.inv, `select piefirme.invm_contexto()`, "no puede capturar", "desactivado ya no entra");

console.log(fallos ? `\n${fallos} FALLO(S)` : "\nTodo en verde");
process.exit(fallos ? 1 : 0);
