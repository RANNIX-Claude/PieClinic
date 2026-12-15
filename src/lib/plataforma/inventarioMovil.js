// Reglas puras del inventario móvil por sucursal (docs/INVENTARIO_MOVIL_SUCURSALES.md). Sin red ni React: se prueban con node --test.

/** Porcentaje 0-100 (entero) con tope; sin catálogo devuelve 0. */
export const porcentaje = (parte, total) => {
  const t = Number(total) || 0
  if (t <= 0) return 0
  return Math.max(0, Math.min(100, Math.round(((Number(parte) || 0) / t) * 100)))
}

/** Resumen de una sucursal a partir de una fila de invm_avance. */
export function resumenSucursal(f) {
  const catalogo = Number(f?.catalogo) || 0
  const contados = Number(f?.contados) || 0
  const conFoto = Number(f?.con_foto) || 0
  const sinConteo = !f?.conteo_id
  const aprobado = f?.estado === 'autorizado'
  return {
    sinConteo, aprobado,
    pctContado: porcentaje(contados, catalogo),
    pctFoto: porcentaje(conFoto, contados),
    sinFoto: Math.max(0, contados - conFoto),
    faltan: Math.max(0, catalogo - contados),
    nuevos: Number(f?.nuevos) || 0,
    preciosPendientes: Number(f?.precios_pendientes) || 0,
    personasPendientes: Number(f?.personas_pendientes) || 0,
    personasActivas: Number(f?.personas_activas) || 0,
    // Listo para aprobar: hay conteo abierto, ≥ 95 % contado, sin foto ≤ 5 % y nada de precios o personas por resolver.
    listo: !sinConteo && !aprobado && porcentaje(contados, catalogo) >= 95 && porcentaje(contados - conFoto, contados) <= 5 && (Number(f?.precios_pendientes) || 0) === 0,
  }
}

/** Totales del grupo de sucursales. */
export function totalesAvance(filas) {
  const r = (filas ?? []).map(resumenSucursal)
  const abiertas = (filas ?? []).filter(f => f.conteo_id && f.estado !== 'autorizado')
  const cat = abiertas.reduce((a, f) => a + (Number(f.catalogo) || 0), 0)
  const con = abiertas.reduce((a, f) => a + (Number(f.contados) || 0), 0)
  return {
    sucursales: r.length,
    aprobadas: r.filter(x => x.aprobado).length,
    listas: r.filter(x => x.listo).length,
    pctGeneral: porcentaje(con, cat),
    nuevos: r.reduce((a, x) => a + x.nuevos, 0),
    preciosPendientes: r.reduce((a, x) => a + x.preciosPendientes, 0),
    personasPendientes: r.reduce((a, x) => a + x.personasPendientes, 0),
  }
}

/** Lectura del código a partir de lo escrito/escaneado (limpia espacios y saltos). */
// Quita espacios, caracteres de control y el prefijo de simbología que algunos lectores anteponen (]C1, ]E0, ]d2…).
export const limpiarCodigo = t => String(t ?? '').replace(/[\s\u0000-\u001f]+/g, '').trim().replace(/^\][A-Za-z][0-9]/, '')

// Hoja de captura de un producto que YA existe (respuesta de invm_buscar), conservando lo que se había capturado como nuevo
// (piezas, precio visto y fotos) cuando la persona eligió «Sí, es este» en los parecidos.
export function hojaExistente(d, codigo, previo = null) {
  const base = { nuevo: false, codigo, id: d.id, nombre: d.nombre, precioLista: d.precio_lista, existenciaSistema: d.existencia_sistema, ciego: d.ciego, atributos: d.atributos ?? {}, fotos: d.fotos ?? {},
    cantidad: d.ya_contado != null ? String(Number(d.ya_contado)) : '1', precio: d.precio_observado != null ? String(Number(d.precio_observado)) : d.precio_lista != null ? String(Number(d.precio_lista)) : '',
    fotoPath: d.foto_path ?? null, archivo: null, fotoAtrasPath: d.foto_atras_path ?? null, archivoAtras: null }
  if (!previo) return base
  return { ...base, cantidad: previo.cantidad || base.cantidad, precio: previo.precio !== '' && previo.precio != null ? previo.precio : base.precio,
    archivo: previo.archivo ?? null, fotoPath: previo.archivo ? null : previo.fotoPath ?? base.fotoPath, archivoAtras: previo.archivoAtras ?? null, fotoAtrasPath: previo.archivoAtras ? null : previo.fotoAtrasPath ?? base.fotoAtrasPath }
}

/** Validación de la captura de un producto. Devuelve un mensaje de error o null. */
export function validarCaptura({ cantidad, precio, foto, exigirFoto = true }) {
  if (cantidad === '' || cantidad == null || Number.isNaN(Number(cantidad))) return 'Escribe cuántas piezas hay.'
  if (Number(cantidad) < 0) return 'La cantidad no puede ser negativa.'
  if (!Number.isInteger(Number(cantidad)) && Number(cantidad) * 1000 % 1 !== 0) return 'Cantidad inválida.'
  if (precio !== '' && precio != null && !(Number(precio) > 0)) return 'El precio debe ser mayor que cero.'
  if (exigirFoto && !foto) return 'Falta la foto del producto.'
  return null
}

/** ¿El precio observado difiere del vigente lo suficiente para marcarlo? (> 0.5 % o sin precio vigente) */
export function precioDifiere(observado, vigente) {
  const o = Number(observado), v = Number(vigente)
  if (!(o > 0)) return false
  if (!(v > 0)) return true
  return Math.abs(o - v) / v > 0.005
}

/** Compara el monto de la nota a mano con el del ticket. 'cuadra' | 'diferencia' | 'incompleto'. */
export function compararNotaTicket({ montoNota, montoTicket, notaFoto, ticketFoto }) {
  if (!notaFoto || !ticketFoto) return 'incompleto'
  if (montoNota === '' || montoTicket === '' || montoNota == null || montoTicket == null) return 'incompleto'
  return Math.abs(Number(montoNota) - Number(montoTicket)) < 0.005 ? 'cuadra' : 'diferencia'
}

/** Ruta de la foto dentro del bucket: <org>/<sede>/<carpeta>/<archivo>. */
export function rutaFoto(org, sede, carpeta, nombre) {
  const limpio = String(nombre ?? '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'foto'
  return [org, sede, carpeta, limpio].join('/')
}

/** Enlace que se manda por WhatsApp. */
export const enlaceRegistro = (origen, token) => `${String(origen).replace(/\/+$/, '')}/app/registro-inventario?liga=${encodeURIComponent(token)}`

export const ESTADO_VENTA = { reportado: 'Reportado', por_revisar: 'Por revisar', conciliado: 'Conciliado' }
/** Cruce del folio del reporte contra las ventas de Caja (migración 396): etiqueta y si está bien. */
export const CRUCE_FOLIO = {
  encontrado: ['Folio en sistema', true], monto_distinto: ['Total distinto al sistema', false], sin_cobrar: ['Ticket sin cobrar', false],
  cancelada: ['Ticket cancelado', false], otra_sucursal: ['Folio de otra sucursal', false], no_encontrado: ['Folio no está en el sistema', false], sin_folio: ['Sin folio', false],
}

/** Qué no cuadró en una captura (conteo_capturas.inconsistencias): nombre del campo para la pantalla. */
export const CAMPO_INCONSISTENCIA = { precio: 'Precio', fabricante: 'Fabricante', marca: 'Fabricante', modelo: 'Modelo', talla: 'Talla', color: 'Color', codigo: 'Código', otro: 'Otra cosa' }

/** Lista legible de lo que no cuadró: [{ campo, etiqueta, capturado, esperado, mensaje }]. Tolera null, texto JSON o elementos sueltos. */
export function inconsistenciasDe(valor) {
  let lista = valor
  if (typeof lista === 'string') { try { lista = JSON.parse(lista) } catch { lista = [] } }
  if (!Array.isArray(lista)) return []
  return lista.filter(Boolean).map(x => (typeof x === 'string'
    ? { campo: 'otro', etiqueta: CAMPO_INCONSISTENCIA.otro, capturado: null, esperado: null, mensaje: x }
    : { campo: x.campo ?? 'otro', etiqueta: CAMPO_INCONSISTENCIA[x.campo] ?? x.campo ?? CAMPO_INCONSISTENCIA.otro, capturado: x.capturado ?? null, esperado: x.esperado ?? null, mensaje: x.mensaje ?? '' }))
}

/** ¿La captura trae algo que no cuadra con la etiqueta? */
export const tieneInconsistencia = x => !!x && (x.con_inconsistencia === true || inconsistenciasDe(x.inconsistencias).length > 0)

/** Filtro del Levantamiento: sucursal, texto (producto, SKU, código o persona) y «qué revisar»
 *  ('' todas · 'inconsistencia' cualquier cosa que no cuadra · 'precio' solo precio distinto · 'nuevo' productos nuevos). */
export function filtrarLevantamiento(lista, { sede = '', q = '', revisar = '' } = {}) {
  const t = String(q ?? '').trim().toLowerCase()
  return (lista ?? []).filter(x => (!sede || x.sede_id === sede)
    && (!t || [x.producto, x.sku, x.codigo, x.persona].some(v => String(v ?? '').toLowerCase().includes(t)))
    && (!revisar
      || (revisar === 'inconsistencia' && tieneInconsistencia(x))
      || (revisar === 'precio' && inconsistenciasDe(x.inconsistencias).some(i => i.campo === 'precio'))
      || (revisar === 'nuevo' && !!x.nuevo)))
}
