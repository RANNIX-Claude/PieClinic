// Cruce de lo capturado entre sucursales en el inventario inicial: cuántos productos distintos capturó cada sucursal,
// cuántos coinciden entre cada pareja (mismo producto = mismo ID del catálogo) y cuántos están solo en una (y de esos,
// cuántos son productos nuevos que creó la propia captura). Sirve para los botones de selección de Inventario inicial.
// `filas` = renglones sucursal × producto ({ sede_id, producto_id, producto_estado }).

export function cruceSucursales(filas) {
  const porProducto = new Map()   // producto_id -> { sedes:Set, provisional }
  for (const f of filas ?? []) {
    if (!f?.producto_id || !f?.sede_id) continue
    const p = porProducto.get(f.producto_id) ?? { sedes: new Set(), provisional: false }
    p.sedes.add(f.sede_id)
    if (f.producto_estado === 'provisional') p.provisional = true
    porProducto.set(f.producto_id, p)
  }
  const sedes = new Map(), parejas = new Map()
  for (const p of porProducto.values()) {
    const ids = [...p.sedes].sort()
    for (const s of ids) {
      const x = sedes.get(s) ?? { sede_id: s, capturo: 0, solo: 0, soloNuevos: 0 }
      x.capturo++
      if (ids.length === 1) { x.solo++; if (p.provisional) x.soloNuevos++ }
      sedes.set(s, x)
    }
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const k = `${ids[i]}|${ids[j]}`
      parejas.set(k, (parejas.get(k) ?? 0) + 1)
    }
  }
  return {
    porProducto,
    sedes: [...sedes.values()],
    parejas: [...parejas.entries()].map(([k, productos]) => { const [a, b] = k.split('|'); return { a, b, productos } }).sort((x, y) => y.productos - x.productos),
    todas: [...porProducto.values()].filter(p => p.sedes.size > 1 && p.sedes.size === sedes.size).length,
  }
}

/**
 * ¿El renglón entra con la selección? sel = null | { tipo: 'capturo'|'solo', a } | { tipo: 'coinciden', a, b }.
 * En «coinciden» se muestran los renglones de ambas sucursales de los productos que están en las dos.
 */
export function pasaCruce(f, sel, porProducto) {
  if (!sel) return true
  const p = porProducto.get(f.producto_id)
  if (!p) return false
  if (sel.tipo === 'capturo') return f.sede_id === sel.a
  if (sel.tipo === 'solo') return f.sede_id === sel.a && p.sedes.size === 1
  if (sel.tipo === 'coinciden') return (f.sede_id === sel.a || f.sede_id === sel.b) && p.sedes.has(sel.a) && p.sedes.has(sel.b)
  return true
}
