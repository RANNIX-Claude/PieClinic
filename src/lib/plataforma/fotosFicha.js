// Fotos del inventario inicial que se enseñan en la ficha del producto, aparte de la foto del proveedor (galería oficial).

/**
 * prod = { foto_inventario_path, foto_inventario_atras_path, foto_inventario_sede_id } (migración 560) · capturas = conteo_capturas que la persona puede ver.
 * Primero la de referencia y luego las de otras capturas, de la más reciente a la más antigua, sin repetir archivo.
 * → [{ path, lado: 'Frente' | 'Reverso', sede_id }]
 */
export function fotosInventarioFicha(prod, capturas) {
  const out = [], vistos = new Set()
  const agrega = (path, lado, sede_id) => { if (path && !vistos.has(path)) { vistos.add(path); out.push({ path, lado, sede_id: sede_id ?? null }) } }
  agrega(prod?.foto_inventario_path, 'Frente', prod?.foto_inventario_sede_id)
  agrega(prod?.foto_inventario_atras_path, 'Reverso', prod?.foto_inventario_sede_id)
  for (const c of [...(capturas ?? [])].sort((a, b) => String(b.actualizado_en ?? '').localeCompare(String(a.actualizado_en ?? '')))) {
    agrega(c.foto_path, 'Frente', c.sede_id)
    agrega(c.foto_atras_path, 'Reverso', c.sede_id)
  }
  return out
}
