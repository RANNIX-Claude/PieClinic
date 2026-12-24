// Prueba (PGlite) de la migración 564: Complemento de inventario en el celular (solo Administración, sin autorización).
//   node scripts/test-complemento-inventario-local.mjs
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
for (const f of archivos.filter((x) => !/^564_/.test(x))) { try { await correr(f); } catch { await db.exec("rollback").catch(() => {}); omitidas++; } }
if (omitidas) console.log(`(${omitidas} migraciones de otros módulos no aplican en PGlite y se omiten)`);

const ORG = "11111111-1111-1111-1111-111111111111", OTRA = "22222222-2222-2222-2222-222222222222";
const A = "aaaaaaaa-0000-0000-0000-00000000000a", B = "aaaaaaaa-0000-0000-0000-00000000000b", ABIERTA = "aaaaaaaa-0000-0000-0000-00000000000c", AJENA = "aaaaaaaa-0000-0000-0000-00000000000d";
const U = { admin: "00000000-0000-0000-0000-0000000000a1", enc: "00000000-0000-0000-0000-0000000000a2", sup: "00000000-0000-0000-0000-0000000000a3", inv: "00000000-0000-0000-0000-0000000000a4" };
const p = (n) => `99999999-0000-0000-0000-00000000000${n}`;
let sig = 0; const clave = () => `cccccccc-0000-0000-0000-${String(++sig).padStart(12, "0")}`;
const F1 = `${ORG}/${A}/complemento/f1.jpg`, F2 = `${ORG}/${A}/complemento/f2.jpg`, F3 = `${ORG}/${ABIERTA}/complemento/f3.jpg`;
await db.exec(`
  insert into auth.users (id, email) values ('${U.admin}', 'a@x'), ('${U.enc}', 'e@x'), ('${U.sup}', 's@x'), ('${U.inv}', 'i@x');
  insert into piefirme.organizaciones (id, nombre, estado) values ('${ORG}', 'Org', 'activa'), ('${OTRA}', 'Otra', 'activa');
  insert into piefirme.sedes (id, organizacion_id, clave, nombre) values ('${A}', '${ORG}', 'A', 'Sucursal 1'), ('${B}', '${ORG}', 'B', 'Sucursal 2'), ('${ABIERTA}', '${ORG}', 'C', 'Abierta'), ('${AJENA}', '${OTRA}', 'Z', 'Ajena');
  insert into piefirme.perfiles (id, organizacion_id, rol, nombre, sedes) values ('${U.admin}', '${ORG}', 'administrador', 'Dueño', '{}'), ('${U.enc}', '${ORG}', 'encargado', 'Enc', array['${A}']::uuid[]),
    ('${U.sup}', '${ORG}', 'supervisor', 'Sup', '{}'), ('${U.inv}', '${ORG}', 'inventarista', 'Inv', array['${A}']::uuid[]);
  insert into piefirme.productos (id, organizacion_id, sku, codigo_barras, nombre, categoria, marca, talla, tipo, iva_tipo, estado, costo_promedio) values
    ('${p(1)}', '${ORG}', 'A-1', '7501000000017', 'Bastón de aluminio', 'Movilidad', 'Medipar', 'Única', 'venta', '16', 'activo', 60),
    ('${p(2)}', '${ORG}', 'A-2', '7501000000024', 'Andadera sin precio', 'Movilidad', 'Medipar', 'Única', 'venta', '16', 'activo', 0),
    ('${p(3)}', '${ORG}', 'PROV-77', '77', 'Rodillera provisional', 'Por clasificar', 'Medipar', 'M', 'venta', 'exento', 'provisional', 0),
    ('${p(4)}', '${ORG}', 'A-4', '444', 'Faja pausada', 'Movilidad', 'Medipar', 'M', 'venta', '16', 'pausado', 0),
    ('${p(5)}', '${ORG}', 'A-5', '555', 'Muletas axilares', 'Movilidad', 'Medipar', 'Única', 'venta', '16', 'activo', 0);
  insert into piefirme.precios (organizacion_id, item_tipo, producto_id, vigente_desde, precio, tipo_precio) values ('${ORG}', 'producto', '${p(1)}', current_date - 5, 300, 'fijo'), ('${ORG}', 'producto', '${p(5)}', current_date - 5, 500, 'fijo');
  insert into piefirme.movimientos_inventario (organizacion_id, sede_id, producto_id, tipo, cantidad, referencia_tipo, nota, fecha) values ('${ORG}', '${B}', '${p(1)}', 'ajuste', 7, 'prueba', 'x', now());
  insert into piefirme.conteos_fisicos (id, organizacion_id, sede_id, tipo, estado, complemento) values ('c0000000-0000-0000-0000-00000000000c', '${ORG}', '${ABIERTA}', 'inicial', 'borrador', false),
    ('c0000000-0000-0000-0000-00000000000a', '${ORG}', '${A}', 'inicial', 'borrador', true);
  insert into piefirme.conteo_zonas (id, organizacion_id, sede_id, conteo_id, nombre) values ('d0000000-0000-0000-0000-00000000000a', '${ORG}', '${A}', 'c0000000-0000-0000-0000-00000000000a', 'Móvil · Ana');
  insert into piefirme.conteo_capturas (organizacion_id, sede_id, conteo_id, zona_id, producto_id, cantidad, metodo) values ('${ORG}', '${A}', 'c0000000-0000-0000-0000-00000000000a', 'd0000000-0000-0000-0000-00000000000a', '${p(5)}', 4, 'manual');
  insert into storage.objects (bucket_id, name) values ('pf-inventario-movil', '${F1}'), ('pf-inventario-movil', '${F2}'), ('pf-inventario-movil', '${F3}');
`);
await correr("564_complemento_inventario.sql");
await correr("564_complemento_inventario.sql");   // idempotente

let fallos = 0;
const ok = (c, m, extra = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${m}${c ? "" : ` ${extra}`}`); if (!c) fallos++; };
const como = (u) => db.exec(`reset role; select set_config('request.jwt.claim.sub', '${u ?? ""}', false); ${u ? "set role authenticated" : "set role anon"}`);
const pedir = async (sql, v) => { try { return (await db.query(sql, v)).rows[0].r; } catch (e) { return { error: e.message }; } };
const leer = (que, args = {}, sede = A) => pedir("select piefirme.inv_complemento_leer($1, $2, $3::jsonb) r", [sede, que, JSON.stringify(args)]);
const aplicar = (o) => { const x = { p_clave: clave(), p_sede: A, p_producto: null, p_antes: 0, p_piezas: 3, p_precio: 300, ...o }; if (x.p_datos) x.p_datos = JSON.stringify(x.p_datos); const k = Object.keys(x); return pedir(`select piefirme.inv_complemento_aplicar(${k.map((n, i) => `${n} => $${i + 1}`).join(", ")}) r`, Object.values(x)); };
const dato = async (sql) => { await db.exec("reset role"); const r = (await db.query(sql)).rows; await como(U.admin); return r; };
const exist = async (id, sede = A) => Number((await dato(`select existencia e from piefirme.inventario_sede where producto_id = '${id}' and sede_id = '${sede}'`))[0]?.e ?? 0);
const cuantos = async () => Number((await dato("select count(*) n from piefirme.productos"))[0].n);
const falla = async (o, re, m) => { const n = await cuantos(), r = await aplicar(o); ok(re.test(r?.error ?? "") && (await cuantos()) === n, `${m} → ${r?.error?.slice(0, 90)}`, JSON.stringify(r)); };
const NUEVO = { codigo: "7502000000018", nombre: "Silla de ruedas plegable", categoria: "movilidad", talla: "Sin talla", fabricante: "Tynor", proveedor: "Proveedor Nuevo", color: "Negro" };

console.log("Permisos");
for (const [u, n] of [[U.enc, "encargada"], [U.sup, "supervisora"], [U.inv, "inventarista"]]) {
  await como(u);
  const r = [await aplicar({ p_producto: p(1) }), await leer("invm_listas"), await pedir("select piefirme.inv_complemento_sedes() r")];
  ok(r.every((x) => /solo Administración/.test(x?.error ?? "")), `${n} no entra`, JSON.stringify(r));
}
await como(null); ok(/permission denied/.test((await aplicar({ p_producto: p(1) })).error), "sin sesión no entra");
await como(U.admin);
await falla({ p_producto: p(1), p_sede: AJENA }, /sucursal no permitida/, "sucursal de otra clínica");
const ss = await pedir("select piefirme.inv_complemento_sedes() r");
ok(ss.length === 3 && ss.filter((s) => s.bloqueo).map((s) => s.id).join() === ABIERTA, "solo sale bloqueada la que tiene abierto su inventario inicial", JSON.stringify(ss));

console.log("Buscar");
let r = await leer("invm_buscar", { p_codigo: "7501000000017" });
ok(r.id === p(1) && Number(r.existencia_sistema) === 0 && Number(r.precio_lista) === 300 && !r.bloqueo, "un producto del catálogo dice cuántas hay AQUÍ (0), no en la otra sucursal", JSON.stringify(r));
ok((await leer("invm_buscar", { p_codigo: "999888" })) === null, "un código que no está responde que no está");
ok((await leer("invm_buscar", { p_codigo: "444" })).pausado === true, "uno pausado se avisa como pausado");
ok(/espera autorización/.test((await leer("invm_buscar", { p_codigo: "555" })).bloqueo), "uno capturado y por autorizar se avisa");
ok((await leer("invm_buscar_nombre", { p_texto: "baston" })).some?.((x) => x.id === p(1)), "búsqueda por nombre");
const li = await leer("invm_listas"); ok(li.fabricantes?.includes("Medipar") && li.categorias?.includes("Movilidad"), "listas y categorías", JSON.stringify(li));
ok(Number((await dato("select count(*) n from piefirme.conteos_fisicos"))[0].n) === 2, "buscar no abre ningún conteo");
ok(/no te asigna/.test((await pedir("select piefirme.invm_buscar('555') r")).error ?? ""), "la captura normal sigue pidiendo su sucursal asignada");

console.log("Ya está en el catálogo: solo se complementa");
r = await aplicar({ p_producto: p(1), p_piezas: 5, p_foto_path: F1, p_foto_atras_path: F2 });
ok(r.nuevo === false && (await exist(p(1))) === 5 && (await exist(p(1), B)) === 7, "queda con 5 aquí; la otra sucursal no se mueve", JSON.stringify(r));
{
  const m = await dato(`select tipo, cantidad::float8 q, usuario_id, nota from piefirme.movimientos_inventario where producto_id = '${p(1)}' and sede_id = '${A}'`);
  ok(m.length === 1 && m[0].tipo === "ajuste" && m[0].q === 5 && m[0].usuario_id === U.admin && /Complemento/.test(m[0].nota), "el kardex dice quién y por qué");
  const x = (await dato(`select foto_inventario_path f, foto_inventario_sede_id s from piefirme.productos where id = '${p(1)}'`))[0]; ok(x.f === F1 && x.s === A, "la foto queda en el producto");
  ok(Number((await dato(`select count(*) n from piefirme.precios where producto_id = '${p(1)}'`))[0].n) === 1, "con el mismo precio no se toca el precio");
}
await falla({ p_producto: p(1), p_antes: 0, p_piezas: 9 }, /ahora hay 5/, "si las piezas cambiaron mientras tanto, no las pisa");
await falla({ p_producto: p(5) , p_precio: 500, p_foto_path: F1 }, /espera autorización/, "lo capturado por autorizar no se duplica");
await falla({ p_producto: p(4), p_foto_path: F1 }, /pausado/, "uno pausado");
await falla({ p_producto: p(1), p_sede: ABIERTA }, /inventario inicial/, "sucursal con inventario inicial abierto");
await falla({ p_producto: p(2), p_precio: null, p_foto_path: F1 }, /precio de venta/, "sin precio");
await falla({ p_producto: p(2), p_precio: 80 }, /falta la foto/, "sin foto y el producto no tiene ninguna");
await falla({ p_producto: p(2), p_precio: 80, p_foto_path: `${ORG}/${A}/complemento/no-existe.jpg` }, /foto no se subió/, "una foto que no existe");
for (const v of [-1, 1.5, null]) await falla({ p_producto: p(1), p_antes: 5, p_piezas: v }, /número entero/, `piezas = ${v}`);
r = await aplicar({ p_producto: p(2), p_precio: 80, p_piezas: 2, p_foto_path: F1, p_datos: { ligar_codigo: "12345" } });
{
  const x = (await dato(`select clave_alterna c, (select precio::float8 from piefirme.precios where producto_id = p.id) v from piefirme.productos p where id = '${p(2)}'`))[0];
  ok(!r.error && x.v === 80 && x.c === "12345" && (await exist(p(2))) === 2, "sin precio en el catálogo: recibe el suyo, sus piezas y el código leído", JSON.stringify([r, x]));
}
r = await aplicar({ p_producto: p(1), p_antes: 5, p_piezas: 5, p_precio: 320, p_datos: { ligar_codigo: "7501000000024" } });
ok(!r.error && /no se le agregó/.test(r.nota) && Number((await leer("invm_buscar", { p_codigo: "7501000000017" }, B)).precio_lista) === 320, "un precio distinto cambia el del catálogo para todas; un código ajeno solo se avisa", JSON.stringify(r));
ok(Number((await dato(`select count(*) n from piefirme.movimientos_inventario where producto_id = '${p(1)}' and sede_id = '${A}'`))[0].n) === 1, "sin diferencia de piezas no crea movimiento");

console.log("Provisional: queda activo en ese momento");
await falla({ p_producto: p(3), p_precio: 150, p_foto_path: F1 }, /categoría/, "por clasificar pide categoría");
r = await aplicar({ p_producto: p(3), p_precio: 150, p_piezas: 1, p_foto_path: F1, p_datos: { categoria: "Movilidad" } });
{ const x = (await dato(`select estado, categoria from piefirme.productos where id = '${p(3)}'`))[0]; ok(!r.error && x.estado === "activo" && x.categoria === "Movilidad" && (await exist(p(3))) === 1, "activo, clasificado y con sus piezas", JSON.stringify([r, x])); }

console.log("No está en el catálogo: se da de alta y se aplica");
await falla({ p_datos: NUEVO }, /falta la foto/, "nuevo sin foto");
await falla({ p_foto_path: F1, p_datos: { ...NUEVO, categoria: "Inventada" } }, /categoría/, "categoría que no existe");
await falla({ p_foto_path: F1, p_datos: { ...NUEVO, talla: "" } }, /talla/, "sin talla");
await falla({ p_foto_path: F1, p_datos: { ...NUEVO, codigo: "7501000000017" } }, /ya existe/, "código que ya existe");
await falla({ p_foto_path: F3, p_sede: ABIERTA, p_datos: NUEVO }, /inventario inicial/, "nuevo en sucursal con inventario inicial abierto");
await falla({ p_foto_path: F1, p_precio: 320, p_datos: { ...NUEVO, nombre: "Baston de aluminio", talla: "Única" } }, /se parece al de/, "uno parecido pide confirmación");
const K = clave(), envio = { p_clave: K, p_precio: 2500, p_piezas: 3, p_foto_path: F1, p_foto_atras_path: F2, p_datos: NUEVO };
r = await aplicar(envio);
{
  const x = (await dato(`select p.*, (select precio::float8 from piefirme.precios where producto_id = p.id) v, (select v.nombre from piefirme.proveedor_productos pp join piefirme.proveedores v on v.id = pp.proveedor_id where pp.producto_id = p.id) prov from piefirme.productos p where id = '${r.producto_id}'`))[0];
  ok(r.nuevo === true && x?.estado === "activo" && x.v === 2500 && x.categoria === "Movilidad" && x.marca === "Tynor" && x.prov === "Proveedor Nuevo" && x.foto_inventario_path === F1 && (await exist(r.producto_id)) === 3, "activo, con precio, categoría, proveedor, foto y 3 piezas", JSON.stringify([r, x]));
  ok((await exist(r.producto_id, B)) === 0, "en las demás sucursales queda en cero");
}
const n0 = await cuantos(), otra = await aplicar(envio);
ok(otra.repetido === true && otra.producto_id === r.producto_id && (await cuantos()) === n0 && (await exist(r.producto_id)) === 3, "enviarlo dos veces no duplica", JSON.stringify(otra));
r = await aplicar({ p_precio: 90, p_piezas: 1, p_foto_path: F1, p_datos: { ...NUEVO, codigo: "INT-ABC", nombre: "Regatón de hule" } });
ok(/^2\d{12}$/.test(r.codigo ?? ""), "sin código de barras se le genera uno interno", JSON.stringify(r));
r = await aplicar({ p_precio: 320, p_piezas: 1, p_foto_path: F1, p_confirmo_nuevo: true, p_datos: { ...NUEVO, codigo: "7503000000011", nombre: "Bastón de aluminio", talla: "Única", color: "Rojo" } });
ok(r.nuevo === true, "confirmado como nuevo, se da de alta", JSON.stringify(r));

console.log("Historial");
const h = await leer("ultimos"); ok(h.length === 7 && h[0].nuevo === true && h[0].quien === "Dueño" && Number(h[0].piezas) === 1, "se ve lo aplicado, de lo más reciente a lo más viejo", JSON.stringify(h.map((x) => x.producto)));
ok(!Array.isArray(await pedir("insert into piefirme.inv_complementos (id) values (gen_random_uuid()) returning 1 r")) && /permission denied/.test((await pedir("insert into piefirme.inv_complementos (id) values (gen_random_uuid()) returning 1 r")).error), "nadie escribe el historial por fuera");
await como(U.enc); ok(Number((await db.query("select count(*) n from piefirme.inv_complementos")).rows[0].n) === 0, "la encargada no lee el historial");
console.log(fallos ? `\n✗ ${fallos} fallo(s)` : "\n✓ todo bien");
process.exit(fallos ? 1 : 0);
