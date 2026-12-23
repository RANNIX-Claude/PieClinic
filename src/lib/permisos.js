// Matriz rol → capacidades (MATRIZ_ROLES.md, §4). NO sustituye al RLS: la base de datos es la que manda;
// esto solo decide qué se muestra y evita pedirle al usuario acciones que la base va a rechazar.
// Lo marcado [PROPUESTO] en la matriz está aquí como propuesta; cuando el dueño lo confirme se cambia SOLO este archivo.
import { useApp } from '../context/AppContext'
import { puedeAuditoria, rolAuditoria } from './auditoria/roles'

export const ROLES = {
  administrador: 'Administrador',
  podologo: 'Podólogo',
  operario: 'Operario',
  encargado: 'Encargado de sucursal',
  supervisor: 'Supervisor',
  inventarista: 'Inventarista (móvil)',
  rannix: 'Superadministrador RANNIX',
}
export const ROLES_CLINICA = ['administrador', 'podologo', 'operario']
// Cuarto rol (migración 073): supervisor de sucursales. Se agrega SIN tocar las matrices de arriba: sus capacidades y rutas viven aquí.
export const ROLES_ASIGNABLES = [...ROLES_CLINICA, 'encargado', 'supervisor']
// «Operario» (antes Recepción) y «Encargado» (de la sucursal) comparten la base de permisos que tenía 'recepcion' (migraciones 350-352). Las matrices de abajo
// siguen usando el token histórico 'recepcion' (R) para esa familia: rolBase() traduce. Lo que distingue al encargado vive en el menú y en las pantallas de su sucursal.
export const esOperativo = rol => rol === 'operario' || rol === 'encargado'
export const rolBase = rol => (esOperativo(rol) ? 'recepcion' : rol)
// Funciones que se habilitan a un usuario además de su rol (perfiles.funciones). Cobrar exige además firmar con el PIN personal.
export const FUNCIONES = { caja: 'Caja (cobrar)', recepcion_mercancia: 'Recepción de mercancía', podologia: 'Servicio de podología', encargado: 'Encargado de sucursal (obsoleta: ahora es un rol)', fotos_catalogo: 'Fotografías del catálogo (subir y cambiar fotos de productos)' }
// El supervisor ve (solo lectura) lo de sus sedes y autoriza descuentos y devoluciones dentro del tope que fijan los dueños.
// No cambia precios, catálogo ni configuración. La autoridad real es el RLS (073).
export const CAPS_SUPERVISOR = new Set([
  'agenda.ver', 'ventas.ver', 'inventario.ver', 'compras.ver', 'catalogo.ver', 'dashboard.ver', 'reportes.ver', 'mantenimiento.solicitar',
  'conteo.operar', 'conteo.iniciar', 'conteo.provisionales', 'inventario.ver_costos',
  'comunicacion.usar', // Mensajería: chat, mensajes internos y pantallas con falla
  'personal.asignar', // solo Rotación de personal (mover a alguien por día) en SUS sucursales (391); el ALTA de empleados y el responsable de sucursal son solo de los propietarios
])
export const RUTAS_SUPERVISOR = [
  '/dashboard', '/resumen-semanal', '/analisis/ejecutivo', '/analisis/dueno', '/analisis/tableros', '/operacion-dia', '/reportes', '/agenda', '/catalogo',
  '/productos/catalogo', '/productos/lineas', '/inventario/tablero', '/inventario/consulta', '/inventario/validacion', '/inventario/movimientos',
  '/inventario', '/inventario/analisis', '/inventario/revision', '/inventario/tabla-dinamica', '/traspasos', '/compras', '/mermas-conteos', '/conteo-inicial', '/inventario-movil/admin', '/rh/rotacion', '/inventario-movil/inicial', '/inventario/inicial', '/inventario/diferencias-precios', '/inventario/por-aclarar', '/inventario/matriz', '/inventario/saneamiento', '/inventario/avance-inicial', '/inventario/fotografias', '/productos-provisionales', '/catalogo/codigos', '/catalogo/codigos-productos', '/mi-pin',
  // Control y Auditoría: el supervisor captura, ve diferencias e investiga (NO autoriza ni configura; ver lib/auditoria/roles.js)
  '/auditoria', '/auditoria/diferencias', '/auditoria/casos', '/auditoria/reportes', '/auditoria/alertas', '/auditoria/conteos', '/auditoria/cierres', '/auditoria/custodia', '/auditoria/custodia/recepcion', '/auditoria/servicios',
]
// Inventarista (migración 336/337): empleado de sucursal que cuenta, fotografía y propone precios SOLO desde el móvil. Se da de alta por la liga de su sucursal
// (no se asigna a mano) y no tiene capacidades: sus únicas rutas son las de abajo y todo su acceso a datos son las funciones invm_* (sin costos).
export const RUTAS_INVENTARISTA = ['/inventario-movil', '/inventario-movil/venta']
// Mensajería (530): todos los roles con perfil en la clínica, también supervisor e inventarista.
export const ROLES_MENSAJERIA = ['administrador', 'podologo', 'operario', 'encargado', 'supervisor', 'inventarista']
export const TODOS_LOS_ROLES = ['administrador', 'podologo', 'operario', 'encargado', 'supervisor', 'inventarista', 'rannix']

const A = 'administrador', P = 'podologo', R = 'recepcion', X = 'rannix'
// cap(roles, escritura): escritura=true se bloquea para todos cuando la clínica está suspendida o dada de baja.
const cap = (roles, escritura = false) => ({ roles, escritura })

export const CAPACIDADES = {
  // Pacientes y agenda (4.1)
  'pacientes.ver':            cap([A, P, R]),
  'pacientes.editar':         cap([A, P, R], true),
  'pacientes.datos_fiscales': cap([A, R], true),
  'pacientes.fusionar':       cap([A], true),
  'expediente.ver':           cap([A, P]),                 // antecedentes, consultas, exploración (Recepción: solo contacto, ver P-130)
  'consultas.escribir':       cap([P], true),
  'consultas.firmar':         cap([P], true),
  'fotos.ver':                cap([A, P]),
  'fotos.subir':              cap([P], true),
  'planes.ver':               cap([A, P, R]),
  'planes.editar':            cap([A, P, R], true),
  'ortopedia.editar':         cap([A, P], true),
  'agenda.ver':               cap([A, P, R]),
  'agenda.editar':            cap([A, P, R], true),
  'agenda.autorizar_sobrecupo': cap([A], true),
  'lista_espera.gestionar':   cap([A, R], true),
  'importar.usar':            cap([A], true),
  'crm.ver':                  cap([A, P, R]),
  'crm.editar':               cap([A, R], true),
  'quejas.ver':               cap([A, P, R]),
  'quejas.registrar':         cap([A, R], true),
  'quejas.resolver':          cap([A], true),
  'esterilizacion.ver':       cap([A, P, R]),
  'esterilizacion.operar':    cap([A, R], true),
  'esterilizacion.liberar':   cap([A], true),
  // Ventas y facturación (4.2)
  'ventas.ver':               cap([A, P, R]),
  'ventas.cobrar':            cap([A, R], true),
  'ventas.cancelar':          cap([A, R], true),
  'caja.turno':               cap([A, R], true),
  'facturas.ver':             cap([A, R]),
  'facturas.timbrar':         cap([A, R], true),
  'facturas.cancelar':        cap([A], true),
  'catalogo.ver':             cap([A, P, R]),
  'catalogo.editar':          cap([A], true),
  'productos.importar':       cap([A], true),               // Importar productos por Excel (altas, cambios y precios de venta): solo propietario y Superadministrador
  // Inventario (4.3)
  'inventario.ver':           cap([A, P, R]),
  'inventario.operar':        cap([A, R], true),
  'inventario.autorizar':     cap([A], true),
  // Costos (costo promedio, valor al costo, margen, historial de costos, precios de proveedor, montos de compra): dueños y supervisor.
  // Recepción y podología ven solo el PRECIO DE LISTA. La base (migración 270) devuelve NULL en las vistas prp_* para esos roles.
  'inventario.ver_costos':    cap([A, X]),
  // Conteo inicial (078): cuenta quien opera inventario; inicia y reabre Administración o la supervisión; los provisionales los completa Administración o la supervisión
  'conteo.operar':            cap([A, R], true),
  'conteo.iniciar':           cap([A], true),
  'conteo.provisionales':     cap([A], true),
  'compras.ver':              cap([A, R]),
  'compras.editar':           cap([A], true),
  'proveedores.ver':          cap([A]),                     // el directorio de proveedores y sus saldos/precios son costos: recepción ya no entra
  'proveedores.editar':       cap([A], true),
  // Finanzas (4.4): solo Administración
  'finanzas.ver':             cap([A]),
  'finanzas.editar':          cap([A], true),
  'fondo.operar':             cap([A, R], true),
  'edr.proyectar':            cap([A], true),               // proy_* es manual: nunca desde código automático
  'dashboard.ver':            cap([A, P, R]),
  'dashboard.finanzas':       cap([A]),
  'reportes.ver':             cap([A, P]),
  'asistente.usar':           cap([A, P]),
  'asistente.operativo':      cap([X]),                    // Asistente operativo (precios, existencias, clientes, proveedores, notas de ticket, usuarios): por ahora SOLO el Superadministrador; para abrirlo a administradores añade A aquí, en el menú/ruta y en piefirme_app.sa_exigir() (480)
  'utilerias.usar':           cap([X]),                    // Utilerías (cálculos, validación, catálogos, consulta a BD, entrega): solo el Superadministrador RANNIX; el administrador de la clínica ya no ve el grupo
  // RH, comisiones, mantenimiento (4.5)
  'rh.ver':                   cap([A]),
  'rh.editar':                cap([A], true),
  'rh.propio':                cap([P, R]),
  'jornada.registrar':        cap([P, R, 'inventarista'], true), // reloj checador: MI entrada, salida a comer, regreso y salida. Todos los roles menos el propietario (administrador); el supervisor por CAPS_SUPERVISOR
  'comisiones.ver_todas':     cap([A]),
  'comisiones.ver_propias':   cap([P]),
  'mantenimiento.solicitar':  cap([A, P, R], true),
  'mantenimiento.gestionar':  cap([A], true),
  // Mensajería (530): leer también con la clínica en solo lectura; el servidor bloquea la escritura
  'comunicacion.usar':        cap([A, P, R, 'inventarista']),
  // Sistema y plataforma (4.6)
  'usuarios.gestionar':       cap([A], true),
  'configuracion.editar':     cap([A], true),
  'bitacora.ver':             cap([A]),
  'suscripcion.ver':          cap([A]),
  'suscripcion.editar':       cap([A], true),
  // Control y Auditoría (docs/AUDITORIA_ARQUITECTURA.md). La matriz real está en lib/auditoria/roles.js y en la base (piefirme_app.ctl_puede);
  // `puede()` la consulta aparte porque depende de si la cuenta es superadministrador (= soporte RANNIX: solo lectura y configuración).
  'auditoria.ver':             cap([A, P, R]),               // ver el grupo AUDITORÍA (el supervisor y el soporte entran por la matriz)
  'auditoria.capturar':        cap([A, P, R], true),         // conteos y cierres a ciegas (dueño, supervisor, encargado, cajero, podólogo)
  'auditoria.ver_diferencias': cap([A]),                     // dueño, supervisor y soporte; NUNCA sucursal
  'auditoria.investigar':      cap([A], true),               // dueño y supervisor
  'auditoria.autorizar':       cap([A], true),               // solo el dueño (contraseña completa)
  'auditoria.configurar':      cap([A], true),               // dueño y soporte RANNIX
  // Panel RANNIX (solo metadatos de uso y cobro; nunca datos de salud)
  'rannix.panel':             cap([X], true),
  // Sucursales y cobertura de personal (migración 310)
  'personal.asignar':         cap([A], true),               // propietarios (y supervisor por CAPS_SUPERVISOR, 391): mandar personal a otra sucursal por un día y ver la rotación
  'personal.responsable':     cap([A], true),               // solo propietarios: fijar al responsable de cada sucursal
  'sucursal.ver':             cap([]),                      // «Mi sucursal»: solo el podólogo que es responsable de una sucursal (ver CAPS_RESPONSABLE)
}

// Podólogo responsable de sucursal: sigue siendo podólogo (todo lo de su rol) y suma estas opciones, SOLO en su sucursal.
// No es administrador: no ve sueldos, CLABE, finanzas ni configuración. La autoridad real es el RLS (310: es_responsable()).
export const CAPS_RESPONSABLE = new Set(['sucursal.ver'])
let responsableSucursal = false
export const fijarResponsable = v => { responsableSucursal = !!v }
export const esResponsableSucursal = () => responsableSucursal

// Superadministrador = persona de rannix_staff que además tiene perfil de administrador en la clínica (cuenta a@g.com en QA).
// Opera la clínica como administrador (el RLS la ve así) y suma el panel RANNIX. AppContext lo fija al cargar el perfil.
let superadmin = false
export const fijarSuperadmin = v => { superadmin = !!v }
export const esSuperadmin = () => superadmin

/** ¿El rol tiene la capacidad? `soloLectura` (clínica suspendida/baja) apaga las capacidades de escritura. */
export function puede(rol, capacidad, { soloLectura = false } = {}) {
  const c = CAPACIDADES[capacidad]
  if (!c || !rol) return false
  if (c.escritura && soloLectura) return false
  if (CAPS_RESPONSABLE.has(capacidad)) return rol === 'podologo' && responsableSucursal
  if (capacidad.startsWith('auditoria.')) {   // matriz propia del módulo (incluye al supervisor y a la cuenta de soporte)
    const cap = capacidad.slice('auditoria.'.length)
    return cap === 'ver' ? rolAuditoria(rol, superadmin) != null : puedeAuditoria(rol, cap, superadmin)
  }
  if (rol === 'supervisor') return CAPS_SUPERVISOR.has(capacidad)
  return c.roles.includes(rolBase(rol)) || (superadmin && c.roles.includes(X))
}

/** ¿El rol está en la lista de roles de una ruta o ítem de menú? Lista vacía/ausente = cualquier usuario con sesión. */
export const rolPermitido = (rol, roles, path) => !roles || roles.length === 0 || roles.includes(rol) || roles.includes(rolBase(rol)) || (superadmin && roles.includes(X)) || (rol === 'supervisor' && !!path && RUTAS_SUPERVISOR.includes(path)) || (rol === 'inventarista' && !!path && RUTAS_INVENTARISTA.includes(path))

/** Hook: ¿puede el usuario actual esta capacidad? Respeta rol y modo solo lectura. */
export function usePermiso(capacidad) {
  const { rol, soloLectura } = useApp()
  return puede(rol, capacidad, { soloLectura })
}

/** Hook: varios permisos a la vez → { 'pacientes.editar': true, ... } */
export function usePermisos(...capacidades) {
  const { rol, soloLectura } = useApp()
  return Object.fromEntries(capacidades.map(c => [c, puede(rol, c, { soloLectura })]))
}

/** Roles que tienen la capacidad (útil para declarar `roles` de una ruta: roles: rolesCon('finanzas.ver')). */
export const rolesCon = capacidad => CAPACIDADES[capacidad]?.roles ?? []
