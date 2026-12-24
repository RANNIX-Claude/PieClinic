// KIT TRACE (migraciones 600–603): lógica pura del frontend. La autoridad real es la base (RPC piefirme.kit_* y RLS); esto solo
// lee el código escaneado, nombra los estados, calcula lo que se ve antes de llamar a la base y resume remisiones, arqueos y el tablero.
// Todo es determinista y sin red: se prueba con `node --test src/lib`.

// ───────────── códigos ─────────────
const SEP = "[-_'’´ ]"
const RE_QR = new RegExp(`(?:^|[^A-Za-z0-9])KT${SEP}?([0-9a-f]{32})(?![0-9a-f])`, 'i')
const RE_FOLIO = new RegExp(`(?:^|[^A-Z0-9])([A-Z]{2,5})${SEP}(\\d{2})${SEP}L(\\d{3,})${SEP}(\\d{4,})(?!\\d)`)
const RE_FOLIO_ESTRICTO = /^([A-Z]{2,5})-(\d{2})-L(\d{3,})-(\d{4,})$/
const limpiar = texto => String(texto ?? '').normalize('NFKC').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u0000-\u001f\u007f]/g, ' ').trim()

/** Lee lo que dio el lector o lo que se tecleó. QR «KT-<32 hex>» (lo que imprime la etiqueta) o folio legible «EXT-27-L014-0037».
 *  Es tolerante con lo que meten los lectores: guiones raros, minúsculas, saltos de línea, prefijos o una liga que contenga el código.
 *  Devuelve { tipo: 'qr'|'folio', codigo } con el código normalizado, o null si no es de un kit. */
export function leerCodigoKit(texto) {
  const t = limpiar(texto)
  if (!t) return null
  const q = RE_QR.exec(t)
  if (q) return { tipo: 'qr', codigo: `KT-${q[1].toLowerCase()}` }
  const f = RE_FOLIO.exec(t.toUpperCase())
  if (f) return { tipo: 'folio', codigo: `${f[1]}-${f[2]}-L${f[3]}-${f[4]}` }
  return null
}

/** Descompone un folio de kit; null si no tiene la forma. */
export function partesFolioKit(folio) {
  const f = RE_FOLIO_ESTRICTO.exec(String(folio ?? '').trim().toUpperCase())
  if (!f) return null
  return { tipo: f[1], anio: Number(f[2]), lote: Number(f[3]), pieza: Number(f[4]), folioLote: `${f[1]}-${f[2]}-L${f[3]}` }
}

/** Contenido del QR de una etiqueta (el servidor ya lo entrega como `qr`; esto solo valida que sea del formato). */
export const contenidoQrValido = qr => /^KT-[0-9a-f]{32}$/i.test(String(qr ?? ''))

// ───────────── estados ─────────────
export const ESTADOS_KIT = ['armado', 'enviado', 'recibido', 'usado', 'cobrado']
export const ESTADO_KIT = {
  armado: { label: 'Armado', ayuda: 'Sigue en el almacén', color: '#64748b' },
  enviado: { label: 'Enviado', ayuda: 'En camino a la sucursal', color: '#2563eb' },
  recibido: { label: 'Recibido', ayuda: 'En el anaquel de la sucursal', color: '#0d9488' },
  usado: { label: 'Usado', ayuda: 'Se usó con un paciente y falta cobrarlo', color: '#d97706' },
  cobrado: { label: 'Cobrado', ayuda: 'El servicio ya se cobró en caja', color: '#16a34a' },
}
export const etiquetaEstadoKit = e => ESTADO_KIT[e]?.label ?? String(e ?? '—')

/** Pasos que ya cumplió un kit en el recorrido de cinco estados (para la línea de tiempo). */
export function recorridoKit(estado) {
  const i = ESTADOS_KIT.indexOf(estado)
  return ESTADOS_KIT.map((e, n) => ({ estado: e, ...ESTADO_KIT[e], hecho: n <= i, actual: n === i }))
}

/** ¿Está «sin cobro»? Usado, sin renglón de ticket, y pasó el tiempo de gracia (minutos). */
export function usadoSinCobro(kit, ahora = new Date(), minutos = 60) {
  if (kit?.estado !== 'usado' || kit.venta_linea_id) return false
  const t = Date.parse(kit.usado_en ?? '')
  return Number.isFinite(t) && ahora.getTime() - t > minutos * 60000
}

// ───────────── permisos (espejo de piefirme_app.kit_exigir) ─────────────
const ACCIONES = {
  configurar: ['administrador'],
  armar: ['administrador', 'supervisor', 'encargado', 'operario'],
  recibir: ['administrador', 'supervisor', 'encargado', 'operario', 'podologo'],
  usar: ['administrador', 'encargado', 'podologo'],
  cobrar: ['administrador', 'encargado', 'operario'],
  arqueo: ['administrador', 'supervisor'],
  revisar: ['administrador', 'supervisor'],
  ver: ['administrador', 'supervisor', 'encargado', 'operario', 'podologo'],
}
/** ¿Puede este rol hacer la acción de Kit Trace? Solo para mostrar u ocultar botones: la base decide. */
export const puedeKit = (rol, accion) => (ACCIONES[accion] ?? []).includes(rol)
export const ACCIONES_KIT = Object.keys(ACCIONES)

// ───────────── escaneos rechazados ─────────────
const MOTIVOS = {
  desconocido: 'El código no es de un kit de esta clínica.',
  estado: 'El kit no está en el estado que pide esta operación.',
  otra_sucursal: 'El kit pertenece a otra sucursal.',
  sin_despachar: 'La remisión todavía no se despacha en el almacén.',
  sin_recibir: 'El kit todavía no se recibe en esta sucursal.',
  ya_usado: 'Este kit ya se había usado.',
  sin_usar: 'Este kit todavía no se usa con un paciente.',
  ya_cobrado: 'Este kit ya se cobró.',
  en_ticket: 'Este kit ya está en un ticket.',
  sin_precio: 'El servicio de este kit no tiene precio vigente.',
  insumo_insuficiente: 'No alcanza el insumo para armar el lote completo.',
}
/** Texto para mostrar de la respuesta { ok:false, motivo, mensaje } de una RPC de escaneo. Prefiere el mensaje del servidor. */
export const textoRechazo = r => (r?.mensaje && String(r.mensaje).trim()) || MOTIVOS[r?.motivo] || 'El escaneo se rechazó y quedó registrado.'
/** Los rechazos que el dueño debe notar (el servidor además emite la alerta kit_folio_repetido). */
export const rechazoGrave = r => r?.motivo === 'ya_usado' || r?.motivo === 'ya_cobrado'

// ───────────── lote: lo que pide la receta ─────────────
/** Insumos necesarios para N kits contra la existencia de la sucursal. receta: [{ producto_id, nombre, por_kit }]; existencias: { producto_id: n }.
 *  Es la misma cuenta que kit_lote_revisar (que es la que manda); sirve para mostrarla mientras se teclea la cantidad. */
export function necesidadLote(receta, cantidad, existencias = {}) {
  const n = Math.max(0, Math.trunc(Number(cantidad) || 0))
  const insumos = (receta ?? []).map(r => {
    const total = Number(r.por_kit) * n
    const existencia = Number(existencias[r.producto_id] ?? 0)
    return { producto_id: r.producto_id, nombre: r.nombre, por_kit: Number(r.por_kit), total, existencia, falta: Math.max(total - existencia, 0) }
  })
  return { cantidad: n, insumos, sinReceta: insumos.length === 0, insuficiente: insumos.some(i => i.falta > 0) }
}

/** Cuántos kits completos alcanzan con la existencia (el cuello de botella manda). */
export function kitsPosibles(receta, existencias = {}) {
  const lineas = (receta ?? []).filter(r => Number(r.por_kit) > 0)
  if (!lineas.length) return 0
  return Math.max(0, Math.min(...lineas.map(r => Math.floor(Number(existencias[r.producto_id] ?? 0) / Number(r.por_kit)))))
}

/** Costo por kit y total del lote con los costos de la receta (solo lo ve administrador/supervisor). */
export function costoDeLote(receta, cantidad) {
  const costoKit = (receta ?? []).reduce((s, r) => s + Number(r.por_kit) * Number(r.costo_unitario ?? 0), 0)
  const n = Math.max(0, Math.trunc(Number(cantidad) || 0))
  return { costoKit: redondear(costoKit, 4), costoTotal: redondear(costoKit * n, 2) }
}

const redondear = (v, d) => { const f = 10 ** d; return Math.round((Number(v) + Number.EPSILON) * f) / f }

// ───────────── etiquetas imprimibles ─────────────
/** Reparte las etiquetas en hojas de columnas × filas. kits: [{ folio, qr }]. */
export function paginarEtiquetas(kits, columnas = 3, filas = 8) {
  const por = Math.max(1, columnas * filas)
  const hojas = []
  for (let i = 0; i < (kits ?? []).length; i += por) hojas.push(kits.slice(i, i + por))
  return hojas
}

// ───────────── remisión ─────────────
/** Resumen de una remisión a partir de sus kits [{ estado }]: cuántos van, cuántos llegaron y si se puede cerrar la recepción. */
export function resumenRemision(kits, estadoRemision = 'armando') {
  const total = (kits ?? []).length
  const recibidos = (kits ?? []).filter(k => k.estado === 'recibido' || k.estado === 'usado' || k.estado === 'cobrado').length
  const faltan = total - recibidos
  return { total, recibidos, faltan, completa: total > 0 && faltan === 0, puedeDespachar: estadoRemision === 'armando' && total > 0, puedeCerrar: estadoRemision === 'enviada' && total > 0 }
}

// ───────────── arqueo ─────────────
/** Resumen de un arqueo: esperados (los que debería haber), encontrados y faltantes valuados a precio de servicio. */
export function resumenArqueo(items, precio = 0) {
  const lista = items ?? []
  const esperados = lista.filter(i => i.esperado !== false)
  const encontrados = esperados.filter(i => i.encontrado)
  const faltantes = esperados.filter(i => !i.encontrado)
  const sobrantes = lista.filter(i => i.esperado === false && i.encontrado)
  return {
    esperados: esperados.length, encontrados: encontrados.length, faltantes: faltantes.length, sobrantes: sobrantes.length,
    valorFaltante: redondear(faltantes.reduce((s, i) => s + Number(i.precio ?? precio ?? 0), 0), 2),
    foliosFaltantes: faltantes.map(i => i.folio),
    cuadra: faltantes.length === 0,
  }
}

// ───────────── tablero del dueño ─────────────
/** Semáforo de una sucursal con base en los pesos en riesgo (usados sin cobro + sin localizar). */
export function semaforoSucursal(s) {
  const riesgo = Number(s?.pesos_en_riesgo ?? 0)
  if ((s?.sin_localizar ?? 0) > 0 || riesgo >= 5000) return 'rojo'
  if ((s?.sin_cobro ?? 0) > 0 || (s?.cobros_sin_kit ?? 0) > 0 || riesgo > 0) return 'ambar'
  return 'verde'
}
export const COLOR_SEMAFORO = { rojo: '#dc2626', ambar: '#d97706', verde: '#16a34a' }

/** Totales de todas las sucursales del tablero. */
export function totalesTablero(sucursales) {
  const campos = ['enviados', 'recibidos', 'usados', 'cobrados', 'sin_cobro', 'sin_localizar', 'en_anaquel', 'cobros_sin_kit', 'pesos_sin_cobro', 'pesos_sin_localizar', 'pesos_en_riesgo']
  const t = Object.fromEntries(campos.map(c => [c, 0]))
  for (const s of sucursales ?? []) for (const c of campos) t[c] += Number(s?.[c] ?? 0)
  // el porcentaje de kits usados que ya se cobraron: el indicador principal del dueño
  // «usados» ya incluye los que después se cobraron (se cuentan por la fecha de uso), así que el cociente es cobrados / usados
  t.pctCobrado = t.usados > 0 ? Math.round((Math.min(t.cobrados, t.usados) / t.usados) * 1000) / 10 : null
  return t
}

/** Margen del servicio: lo cobrado menos el costo real del kit (de la receta congelada de cada lote). */
export function margenServicio(precio, costoKit) {
  const p = Number(precio ?? 0), c = Number(costoKit ?? 0)
  return { margen: redondear(p - c, 2), pct: p > 0 ? Math.round(((p - c) / p) * 1000) / 10 : null }
}
