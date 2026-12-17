// Reglas de la recepción firmada de un traspaso (migración 470). La base valida lo mismo en traspaso_recibir_firmado.
const n = v => { const x = Number(v); return Number.isFinite(x) ? x : 0 }

/** Primer problema de una partida capturada ({ condicion, cant, foto }) o null si está lista. */
export function problemaPartida(enviada, p) {
  const env = n(enviada)
  if (!p?.condicion) return 'indica cómo llegó'
  if (p.condicion === 'completo') return null
  if (p.condicion === 'vacio') return p.foto ? null : 'toma foto de la caja vacía'
  if (p.cant === '' || p.cant == null || !(n(p.cant) >= 0) || n(p.cant) >= env) return 'lo que llegó bien debe ser menor a lo enviado'
  if (p.condicion === 'danado' && !p.foto) return 'toma foto de lo dañado'
  return null
}

/** Piezas que entran al inventario de la sucursal que recibe. */
export function cantidadRecibida(enviada, p) {
  if (p?.condicion === 'completo') return n(enviada)
  if (p?.condicion === 'vacio') return 0
  return n(p?.cant)
}
