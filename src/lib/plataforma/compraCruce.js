// Cruce de los renglones de una compra con el catálogo de productos. Devuelve, por renglón, el producto ligado y CÓMO se ligó:
//   'clave'    → la clave del proveedor coincide con el SKU, la clave alterna, el código de barras o un vínculo previo del proveedor (seguro)
//   'nombre'   → la descripción coincide exactamente con el nombre de un producto (seguro)
//   'sugerido' → parecido por palabras (≥ 0.8): el usuario debe confirmarlo
//   null       → sin ligar: el usuario elige el producto o omite el renglón
const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
const clave = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
const palabras = s => new Set(norm(s).split(' ').filter(w => w.length > 2))

/** @param conceptos [{ clave, descripcion }]  @param productos [{ id, sku, nombre, clave_alterna, codigo_barras }]  @param vinculos [{ producto_id, sku_proveedor }] */
export function cruzarConcepto(c, productos, vinculos = []) {
  const k = clave(c.clave)
  if (k) {
    const v = vinculos.find(x => clave(x.sku_proveedor) === k)
    if (v && productos.some(p => p.id === v.producto_id)) return { producto_id: v.producto_id, via: 'clave' }
    const p = productos.find(p => clave(p.sku) === k || (p.clave_alterna && clave(p.clave_alterna) === k) || (p.codigo_barras && clave(p.codigo_barras) === k))
    if (p) return { producto_id: p.id, via: 'clave' }
  }
  const d = norm(c.descripcion)
  if (d) {
    const e = productos.find(p => norm(p.nombre) === d)
    if (e) return { producto_id: e.id, via: 'nombre' }
    const a = palabras(c.descripcion)
    if (a.size >= 2) {
      let mejor = null, sc = 0
      for (const p of productos) {
        const b = palabras(p.nombre); if (!b.size) continue
        let comun = 0; for (const w of a) if (b.has(w)) comun++
        const s = comun / Math.max(a.size, b.size)
        if (s > sc) { sc = s; mejor = p }
      }
      if (mejor && sc >= 0.8) return { producto_id: mejor.id, via: 'sugerido', score: Math.round(sc * 100) }
    }
  }
  return { producto_id: null, via: null }
}

export const cruzarConceptos = (conceptos, productos, vinculos) => conceptos.map(c => cruzarConcepto(c, productos, vinculos))
