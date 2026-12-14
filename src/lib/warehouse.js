// Actualización del data warehouse. Los tableros se recalculan en lotes porque todos juntos pasan del tiempo máximo de una llamada de la API.
import { rpc } from './api'

export const LOTES_WAREHOUSE = ['base', 'temas', 'ampliacion']

// Llama a dw_refrescar lote por lote; se detiene en el primer error. Devuelve { data, error } como rpc().
export async function refrescarWarehouse() {
  let data = {}
  for (const p_lote of LOTES_WAREHOUSE) {
    const r = await rpc('dw_refrescar', { p_lote })
    if (r.error) return { data: null, error: r.error }
    data = { ...data, ...(r.data ?? {}) }
  }
  return { data, error: null }
}
