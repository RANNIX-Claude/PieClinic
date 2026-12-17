// Prueba local (sin red ni Supabase) de netlify/functions/usuarios-admin.js: alta directa, datos personales y eliminación del Superadministrador.
//   node scripts/test-usuarios-admin-local.mjs
// Sustituye fetch por un servidor simulado y registra cada llamada, para comprobar quién puede, el orden del alta, la reversión y los candados.
import { ROOT } from "./lib/env.mjs";
import path from "path";
import { pathToFileURL } from "url";

process.env.SUPABASE_URL = "http://sb.test"; process.env.SUPABASE_ANON_KEY = "anon"; process.env.SUPABASE_SERVICE_ROLE_KEY = "service";
const handler = (await import(pathToFileURL(path.join(ROOT, "netlify", "functions", "usuarios-admin.js")).href)).default;

const ORG = "o1", SEDE = "11111111-1111-1111-1111-111111111111", YO = "u-yo", OTRO = "00000000-0000-0000-0000-000000000009";
let estado, llamadas;
const reset = (o = {}) => { llamadas = []; estado = { rannix: true, perfilFalla: false, otrosAdmins: [], objetivo: { id: OTRO, rol: "operario", activo: true }, ...o }; };
const resp = (status, cuerpo) => new Response(cuerpo === undefined ? "" : JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json" } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url), m = init.method ?? "GET", ruta = u.pathname + u.search, body = init.body ? JSON.parse(init.body) : undefined;
  llamadas.push({ m, ruta, body });
  if (u.pathname === "/auth/v1/user") return resp(200, { id: YO });
  if (u.pathname === "/auth/v1/admin/users" && m === "POST") return resp(200, { id: "nuevo-1" });
  if (u.pathname.startsWith("/auth/v1/admin/users/")) { if (m === "DELETE") estado.borrado = true; return resp(200, {}); }   // el perfil cae en cascada con la cuenta
  if (u.pathname === "/rest/v1/rannix_staff") return resp(200, estado.rannix ? [{ user_id: YO }] : []);
  if (u.pathname === "/rest/v1/organizaciones") return resp(200, [{ estado: "activa" }]);
  if (u.pathname === "/rest/v1/sedes") return resp(200, [{ id: SEDE }]);
  if (u.pathname === "/rest/v1/perfiles") {
    if (m === "POST") return estado.perfilFalla ? resp(400, { message: "violates constraint" }) : resp(201, [{ id: "nuevo-1" }]);
    if (m === "PATCH") return resp(200, [{ id: OTRO, ...body }]);
    if (u.searchParams.get("id") === `eq.${YO}`) return resp(200, [{ id: YO, organizacion_id: ORG, rol: "administrador", activo: true, nombre: "Super" }]);
    if (u.searchParams.get("id") === `eq.${OTRO}`) return resp(200, estado.borrado ? [] : [estado.objetivo]);
    if (u.searchParams.get("email")) return resp(200, []);
    return resp(200, estado.otrosAdmins);   // «otros administradores activos»
  }
  if (u.pathname.startsWith("/rest/v1/rpc/")) return resp(200, null);
  if (u.pathname === "/rest/v1/sa_operaciones") return resp(201, []);
  return resp(404, { message: "ruta no simulada " + ruta });
};
const llamar = async cuerpo => { const r = await handler(new Request("http://sitio.test/f", { method: "POST", headers: { authorization: "Bearer jwt" }, body: JSON.stringify(cuerpo) })); return { status: r.status, j: await r.json() }; };
const hubo = (m, parte) => llamadas.some(c => c.m === m && c.ruta.includes(parte));

let fallos = 0;
const ok = (c, m) => { console.log(`  ${c ? "✓" : "✗"} ${m}`); if (!c) fallos++; };
const base = { accion: "crear", email: "Laura@Clinica.com", nombre: "Laura", apellidos: "Ríos", rol: "operario", sedes: [SEDE] };

console.log("Alta directa");
reset({ rannix: false });
let r = await llamar(base);
ok(r.status === 403 && !hubo("POST", "/auth/v1/admin/users"), "un administrador que no es Superadmin no puede crear (403, no toca auth)");
reset();
r = await llamar(base);
ok(r.status === 200 && r.j.data.email === "laura@clinica.com", "el Superadmin crea al usuario (correo en minúsculas)");
ok(typeof r.j.data.clave === "string" && r.j.data.clave.length === 12 && !/[0O1lI]/.test(r.j.data.clave), "sin contraseña dada se genera una temporal legible de 12 caracteres");
const authPost = llamadas.find(c => c.m === "POST" && c.ruta === "/auth/v1/admin/users");
ok(authPost.body.email_confirm === true && authPost.body.password === r.j.data.clave, "la cuenta nace con correo confirmado (sin invitación ni correo)");
const perfilPost = llamadas.find(c => c.m === "POST" && c.ruta === "/rest/v1/perfiles");
ok(perfilPost.body.organizacion_id === ORG && perfilPost.body.rol === "operario" && perfilPost.body.id === "nuevo-1", "el perfil queda en la clínica del Superadmin con el rol pedido");
ok(hubo("POST", "/rpc/registrar_bitacora") && hubo("POST", "/rest/v1/sa_operaciones"), "queda en bitácora y en el historial del Superadmin");
ok(!JSON.stringify(llamadas.filter(c => c.ruta.includes("registrar_bitacora"))).includes(r.j.data.clave), "la contraseña NO se guarda en la bitácora");
reset();
r = await llamar({ ...base, clave: "MiClave123" });
ok(r.status === 200 && r.j.data.clave === undefined, "si la contraseña la dio el Superadmin, no se vuelve a devolver");
reset({ perfilFalla: true });
r = await llamar(base);
ok(r.status === 400 && hubo("DELETE", "/auth/v1/admin/users/nuevo-1"), "si falla el perfil, se borra la cuenta recién creada (sin huérfanos)");
reset();
r = await llamar({ ...base, rol: "inventarista", sedes: [] });
ok(r.status === 400 && /una sucursal/.test(r.j.error), "el inventarista exige exactamente una sucursal");
r = await llamar({ ...base, email: "no-es-correo" });
ok(r.status === 400, "correo inválido se rechaza");
r = await llamar({ ...base, rol: "dios" });
ok(r.status === 400, "rol inventado se rechaza");
r = await llamar({ ...base, clave: "123" });
ok(r.status === 400, "contraseña de menos de 6 caracteres se rechaza");

console.log("Datos personales y eliminación");
reset();
r = await llamar({ accion: "editar_datos", usuario_id: OTRO, nombre: "Laura B", email: "nueva@clinica.com" });
ok(r.status === 200 && hubo("PUT", `/auth/v1/admin/users/${OTRO}`), "cambiar el correo cambia también el de acceso");
r = await llamar({ accion: "editar_datos", usuario_id: OTRO, nombre: "  " });
ok(r.status === 400, "el nombre no puede quedar vacío");
reset({ rannix: false });
r = await llamar({ accion: "editar_datos", usuario_id: OTRO, nombre: "X" });
ok(r.status === 403, "editar datos: solo Superadmin");
reset();
r = await llamar({ accion: "eliminar", usuario_id: YO });
ok(r.status === 409 && !hubo("DELETE", "/auth/v1/admin/users/"), "no puede eliminarse a sí mismo");
reset({ objetivo: { id: OTRO, rol: "administrador", activo: true }, otrosAdmins: [] });
r = await llamar({ accion: "eliminar", usuario_id: OTRO });
ok(r.status === 409 && /Administrador/.test(r.j.error), "no elimina al último administrador activo");
reset({ rannix: false });
r = await llamar({ accion: "eliminar", usuario_id: OTRO });
ok(r.status === 403 && !hubo("DELETE", "/auth/v1/admin/users/"), "eliminar: solo Superadmin");
reset();
r = await llamar({ accion: "eliminar", usuario_id: OTRO });
ok(r.status === 200 && hubo("DELETE", `/auth/v1/admin/users/${OTRO}`), "elimina a un usuario común");
reset({ rannix: false });
r = await llamar({ accion: "desactivar", usuario_id: OTRO });
ok(r.status === 200, "lo de siempre (desactivar) sigue funcionando para el administrador");

console.log(fallos ? `\n${fallos} fallo(s)` : "\nTodo en verde");
process.exit(fallos ? 1 : 0);
