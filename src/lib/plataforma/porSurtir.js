// Traspasos · «Por surtir»: lo que las sucursales han solicitado y aún no se atiende, sumado por sucursal que surte (p. ej. Centenario) y por producto,
// para preparar los paquetes de una vez. Sin dependencias del navegador (node --test).
const num = v => Number(v ?? 0)

/**
 * traspasos: filas de prp_traspasos; lineas: filas de prp_traspaso_lineas; nombres: { producto_id: { nombre, sku } }.
 * Devuelve [{ origen, solicitudes, productos: [{ producto_id, nombre, sku, total, existencia, faltante, destinos: [{ id, folio, destino, cantidad }] }] }].
 * Considera solo traspasos en estado «autorizado» (la solicitud ya pasó por la supervisora o un propietario, migración 380). `faltante` = lo pedido que la existencia del origen no alcanza a cubrir.
 */
export function consolidarPorSurtir(traspasos, lineas, nombres = {}) {
  const sol = new Map(traspasos.filter(t => t.estado === 'autorizado').map(t => [t.id, t]))
  const porOrigen = new Map()
  for (const l of lineas) {
    const t = sol.get(l.traspaso_id)
    if (!t) continue
    const o = porOrigen.get(t.sede_origen_id ?? t.sede_origen) ?? { origen: t.sede_origen, ids: new Set(), prods: new Map() }
    o.ids.add(t.id)
    const p = o.prods.get(l.producto_id) ?? { producto_id: l.producto_id, nombre: nombres[l.producto_id]?.nombre ?? '—', sku: nombres[l.producto_id]?.sku ?? '', total: 0, existencia: num(l.existencia_origen), destinos: [] }
    p.total += num(l.cantidad_enviada)
    p.destinos.push({ id: t.id, folio: t.folio, destino: t.sede_destino, cantidad: num(l.cantidad_enviada) })
    o.prods.set(l.producto_id, p)
    porOrigen.set(t.sede_origen_id ?? t.sede_origen, o)
  }
  return [...porOrigen.values()].map(o => ({
    origen: o.origen, solicitudes: o.ids.size,
    productos: [...o.prods.values()].map(p => ({ ...p, faltante: Math.max(0, p.total - p.existencia) })).sort((a, b) => b.faltante - a.faltante || a.nombre.localeCompare(b.nombre, 'es')),
  })).sort((a, b) => a.origen.localeCompare(b.origen, 'es'))
}
