// Inventario con foto (pestaña de Inventario): por producto, la foto que se tomó al contar, el precio de lista contra el precio que se vio
// en la etiqueta y la existencia de las sucursales a la vista (una sucursal = la suya; «Todas» = el total con el desglose).

const n = v => { const x = Number(v); return v == null || v === '' || Number.isNaN(x) ? null : x }

/** ¿El precio de lista y el que se vio en la foto son distintos? (centavos; sin alguno de los dos no hay diferencia que marcar). */
export function precioDifiere(lista, foto) {
  const a = n(lista), b = n(foto)
  return a != null && b != null && Math.round(a * 100) !== Math.round(b * 100)
}

/**
 * productos = prp_productos · invFilas = prp_inventario · sedesVista = [{ id, nombre }] · fotos = inv_fotos_inventario()
 * → [{ id, nombre, sku, codigo, categoria, marca, imagen_path, foto_path, foto_sede, foto_persona, foto_hora, precio_lista, precio_foto, difiere,
 *      existencia, porSede: [{ sede_id, sede, existencia }] }]   (solo productos con fila de inventario en alguna sede a la vista)
 */
export function filasConFoto(productos, invFilas, sedesVista, fotos) {
  const ids = new Set((sedesVista ?? []).map(s => s.id))
  const nombreSede = Object.fromEntries((sedesVista ?? []).map(s => [s.id, s.nombre]))
  const foto = new Map((fotos ?? []).map(f => [f.producto_id, f]))
  const inv = new Map()
  for (const i of invFilas ?? []) {
    if (!ids.has(i.sede_id)) continue
    if (!inv.has(i.producto_id)) inv.set(i.producto_id, [])
    inv.get(i.producto_id).push(i)
  }
  const out = []
  for (const p of productos ?? []) {
    const filas = inv.get(p.id)
    if (!filas) continue
    const f = foto.get(p.id)
    const precioLista = n(p.precio_lista), precioFoto = n(f?.precio_foto)
    out.push({
      id: p.id, nombre: p.nombre, sku: p.sku, codigo: p.codigo_barras, categoria: p.categoria, marca: p.marca, imagen_path: p.imagen_path,
      foto_path: f?.foto_path ?? null, foto_sede: f?.sede ?? null, foto_persona: f?.persona ?? null, foto_hora: f?.hora ?? null,
      precio_lista: precioLista, precio_foto: precioFoto, difiere: precioDifiere(precioLista, precioFoto),
      existencia: filas.reduce((s, i) => s + (n(i.existencia) ?? 0), 0),
      porSede: filas.map(i => ({ sede_id: i.sede_id, sede: nombreSede[i.sede_id] ?? '—', existencia: n(i.existencia) ?? 0 })).sort((a, b) => a.sede.localeCompare(b.sede, 'es')),
    })
  }
  return out
}

/** Filtro: texto (nombre, SKU, código, línea, fabricante), solo con existencia, solo con precio distinto, solo con foto. Orden: nombre. */
export function filtrarConFoto(filas, { q = '', conExistencia = true, soloDifiere = false, soloConFoto = false } = {}) {
  const t = String(q ?? '').trim().toLowerCase()
  return (filas ?? []).filter(f => (!conExistencia || f.existencia > 0) && (!soloDifiere || f.difiere) && (!soloConFoto || f.foto_path || f.imagen_path)
    && (!t || [f.nombre, f.sku, f.codigo, f.categoria, f.marca].some(v => String(v ?? '').toLowerCase().includes(t))))
    .sort((a, b) => String(a.nombre ?? '').localeCompare(String(b.nombre ?? ''), 'es'))
}

/** conteo_capturas (con foto) → { producto_id: { path, atras, sede_id, hora } }: de cada producto, la captura más reciente. */
export function fotoInventarioPorProducto(capturas) {
  const m = {}
  for (const c of capturas ?? []) {
    if (!c.foto_path) continue
    const hora = c.actualizado_en ?? ''
    if (!m[c.producto_id] || hora > m[c.producto_id].hora) m[c.producto_id] = { path: c.foto_path, atras: c.foto_atras_path || null, sede_id: c.sede_id, hora }
  }
  return m
}
