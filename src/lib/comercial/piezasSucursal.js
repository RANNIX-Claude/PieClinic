// Editar producto › Piezas por sucursal (563). Lógica pura: qué cambió entre lo que hay y lo que se escribió.
/** filas = respuesta de producto_piezas; escrito = { sede_id: texto }. Devuelve { cambios: [{ sede_id, nombre, antes, piezas }], error }. */
export function cambiosDePiezas(filas, escrito) {
  const cambios = []
  for (const f of filas ?? []) {
    const v = escrito[f.sede_id]
    if (v === undefined || f.bloqueo) continue
    const t = String(v).trim()
    if (!/^\d{1,5}$/.test(t)) return { cambios: [], error: `${f.nombre}: escribe un número entero, cero o más` }
    if (Number(t) !== Number(f.existencia)) cambios.push({ sede_id: f.sede_id, nombre: f.nombre, antes: Number(f.existencia), piezas: Number(t) })
  }
  return { cambios, error: null }
}
