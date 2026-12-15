// Nota de venta del día (migración 450): lógica pura de la captura, la vista previa y el reporte del mes. Sin React ni red.
// La base es la fuente de verdad (nv_reporte_detalle / nv_aplicar / nv_resumen); aquí solo se arma, se suma y se clasifica para la pantalla.

const n = v => (v == null || v === '' || Number.isNaN(Number(v)) ? 0 : Number(v))
const r2 = v => Math.round(n(v) * 100) / 100

export const renglonVacio = () => ({ tipo: 'producto', texto: '', producto_id: null, servicio_id: null, nombre: '', cantidad: 1, precio_unitario: '', precio_lista: null, existencia: null })
export const notaVacia = () => ({ id: null, folio: '', cliente: '', vendedor_id: '', pago_efectivo: '', pago_tarjeta: '', pago_transferencia: '', referencia_pago: '', foto_path: null, nota: '', renglones: [renglonVacio()] })
export const cargoVacio = () => ({ id: null, tipo: 'gasto', proveedor_id: '', cuenta_pagar_id: '', grupo_clave: 'otros', concepto: '', monto: '', folio_comprobante: '', foto_path: null })

export const importeRenglon = g => r2(n(g.cantidad) * n(g.precio_unitario))
export const totalNota = nota => r2((nota.renglones ?? []).reduce((s, g) => s + importeRenglon(g), 0))
export const sumaPagos = nota => r2(n(nota.pago_efectivo) + n(nota.pago_tarjeta) + n(nota.pago_transferencia))

/** ¿Cuadran las formas de pago con el total? Sin ninguna forma de pago la base toma todo en efectivo, así que también cuadra. */
export function cuadraPago(nota) {
  const s = sumaPagos(nota)
  return s === 0 || Math.abs(s - totalNota(nota)) < 0.005
}

/** Lo que falta para poder guardar la nota (la base valida lo mismo; esto evita el viaje). */
export function erroresNota(nota) {
  const e = []
  if (!String(nota.folio ?? '').trim()) e.push('Escribe el folio de la nota')
  const rs = (nota.renglones ?? []).filter(g => g.producto_id || g.servicio_id || String(g.texto ?? '').trim())
  if (!rs.length) e.push('Agrega al menos un renglón')
  rs.forEach((g, i) => {
    if (!(n(g.cantidad) > 0)) e.push(`Renglón ${i + 1}: la cantidad debe ser mayor a cero`)
    if (g.precio_unitario === '' || n(g.precio_unitario) < 0) e.push(`Renglón ${i + 1}: escribe el precio`)
  })
  if (!cuadraPago(nota)) e.push(`Las formas de pago suman ${sumaPagos(nota).toFixed(2)} y la nota es por ${totalNota(nota).toFixed(2)}`)
  return e
}

/** Nota de la pantalla → argumento de nv_nota_guardar (solo renglones con contenido). */
export function notaParaGuardar(nota) {
  return {
    id: nota.id || null, folio: String(nota.folio ?? '').trim(), cliente: nota.cliente || null, vendedor_id: nota.vendedor_id || null,
    pago_efectivo: n(nota.pago_efectivo), pago_tarjeta: n(nota.pago_tarjeta), pago_transferencia: n(nota.pago_transferencia),
    referencia_pago: nota.referencia_pago || null, foto_path: nota.foto_path || null, nota: nota.nota || null,
    renglones: (nota.renglones ?? []).filter(g => g.producto_id || g.servicio_id || String(g.texto ?? '').trim()).map(g => ({
      tipo: g.tipo, texto: g.texto || null, producto_id: g.tipo === 'producto' ? g.producto_id || null : null,
      servicio_id: g.tipo === 'servicio' ? g.servicio_id || null : null, cantidad: n(g.cantidad), precio_unitario: n(g.precio_unitario),
    })),
  }
}

/** Nota que regresa nv_reporte_detalle → nota editable de la pantalla. */
export function notaDesdeDetalle(x) {
  return {
    id: x.id, folio: x.folio ?? '', cliente: x.cliente ?? '', vendedor_id: x.vendedor_id ?? '', pago_efectivo: x.pago_efectivo ?? '', pago_tarjeta: x.pago_tarjeta ?? '',
    pago_transferencia: x.pago_transferencia ?? '', referencia_pago: x.referencia_pago ?? '', foto_path: x.foto_path ?? null, nota: x.nota ?? '',
    renglones: (x.renglones ?? []).map(g => ({ tipo: g.tipo, texto: g.texto ?? '', producto_id: g.producto_id, servicio_id: g.servicio_id, nombre: g.nombre ?? '',
      cantidad: g.cantidad, precio_unitario: g.precio_unitario, precio_lista: g.precio_lista, existencia: null })),
  }
}

/** Resultado de nv_buscar elegido → renglón (precio de lista como precio sugerido si aún no hay precio). */
export function renglonDesdeBusqueda(g, item) {
  const precio = g.precio_unitario === '' || g.precio_unitario == null ? (item.precio ?? '') : g.precio_unitario
  return item.tipo === 'servicio'
    ? { ...g, tipo: 'servicio', servicio_id: item.id, producto_id: null, nombre: item.nombre, precio_lista: item.precio ?? null, existencia: null, precio_unitario: precio }
    : { ...g, tipo: 'producto', producto_id: item.id, servicio_id: null, nombre: item.nombre, precio_lista: item.precio ?? null, existencia: item.existencia ?? null, precio_unitario: precio }
}

export const NIVEL = { bloquea: { label: 'No se puede aplicar', v: 'r' }, aviso: { label: 'Revisar', v: 'a' }, info: { label: 'Información', v: 'b' } }
export function agruparAlertas(alertas = []) {
  const g = { bloquea: [], aviso: [], info: [] }
  for (const a of alertas) (g[a.nivel] ?? g.info).push(a.texto)
  return g
}

export const ESTADO_NOTA = { capturada: 'Por aplicar', aplicada: 'Aplicada', conciliada: 'Conciliada con Caja', anulada: 'Anulada' }
export const ESTADO_CARGO = { capturado: 'Por aplicar', aplicado: 'Aplicado', anulado: 'Anulado' }
export const VARIANTE_NOTA = { capturada: 'a', aplicada: 'v', conciliada: 'b', anulada: 'n', capturado: 'a', aplicado: 'v', anulado: 'n' }
export const CRUCE = {
  no_encontrado: 'No está en Caja', encontrado: 'Cobrado en Caja', monto_distinto: 'En Caja con otro total', sin_cobrar: 'En Caja sin cobrar',
  cancelada: 'Cancelado en Caja', otra_sucursal: 'En Caja de otra sucursal', sin_folio: 'Sin folio',
}

/** Estado de un día en el calendario del mes. */
export function estadoDia(fila) {
  if (!fila) return 'sin_reporte'
  if (fila.revisado) return 'revisado'
  if (n(fila.notas_pendientes) + n(fila.cargos_pendientes) > 0) return 'pendiente'
  if (n(fila.notas) === 0 && n(fila.cargos) === 0) return 'vacio'
  return 'aplicado'
}
export const ESTADO_DIA = {
  sin_reporte: { label: 'Sin reporte', color: 'var(--muted)', fondo: 'transparent' },
  vacio: { label: 'Abierto sin notas', color: 'var(--muted)', fondo: 'var(--bg)' },
  pendiente: { label: 'Por aplicar', color: '#92400e', fondo: '#fef3c7' },
  aplicado: { label: 'Aplicado', color: '#065f46', fondo: '#d1fae5' },
  revisado: { label: 'Revisado', color: '#1e3a8a', fondo: '#dbeafe' },
}

/** Días del mes 'AAAA-MM' como 'AAAA-MM-DD'. */
export function diasDelMes(mes) {
  const [a, m] = String(mes).split('-').map(Number)
  if (!a || !m) return []
  const total = new Date(Date.UTC(a, m, 0)).getUTCDate()
  return Array.from({ length: total }, (_, i) => `${mes}-${String(i + 1).padStart(2, '0')}`)
}
export const rangoMes = mes => { const d = diasDelMes(mes); return { desde: d[0], hasta: d.at(-1) } }
export function mesVecino(mes, delta) {
  const [a, m] = String(mes).split('-').map(Number)
  const f = new Date(Date.UTC(a, m - 1 + delta, 1))
  return `${f.getUTCFullYear()}-${String(f.getUTCMonth() + 1).padStart(2, '0')}`
}
export const diaSemana = dia => ['Do', 'Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá'][new Date(`${dia}T12:00:00Z`).getUTCDay()]

/** Matriz sucursal × día para el calendario: { [sede_id]: { [fecha]: fila } }. */
export function matrizMes(dias = []) {
  const m = {}
  for (const f of dias) (m[f.sede_id] ??= {})[f.fecha] = f
  return m
}

/** Filas del reporte del mes para exportar (un renglón por sucursal y día). */
export function filasExportar(dias = []) {
  return dias.map(f => ({
    Fecha: f.fecha, Sucursal: f.sede, Notas: n(f.notas), Aplicadas: n(f.aplicadas), 'Conciliadas con Caja': n(f.conciliadas), 'Por aplicar': n(f.notas_pendientes) + n(f.cargos_pendientes),
    Ventas: r2(f.ventas), Efectivo: r2(f.efectivo), Tarjeta: r2(f.tarjeta), Transferencia: r2(f.transferencia), Cargos: r2(f.cargos),
    'Efectivo a entregar': r2(f.efectivo_a_entregar), 'Efectivo contado': f.efectivo_contado == null ? '' : r2(f.efectivo_contado),
    Diferencia: f.diferencia_efectivo == null ? '' : r2(f.diferencia_efectivo), Revisado: f.revisado ? 'Sí' : 'No',
  }))
}
