// Productos que compramos y precio de compra de referencia, en una sola llamada (RPC compras_productos, 613).
// Si la consulta falla no hay cifras parciales: filas vacías y el error. soloPrecio = lo mínimo para el Catálogo y Consulta completa.
import { useQuery } from '@tanstack/react-query'
import { rpc } from '../api'
import { useApp } from '../../context/AppContext'

const SIN = []
export function useProductosCompra({ soloPrecio = false } = {}, enabled = true) {
  const { organizacion } = useApp()
  const q = useQuery({
    queryKey: ['inventario', 'compras-productos', organizacion?.id, soloPrecio], enabled: enabled && !!organizacion?.id, staleTime: 60_000,
    queryFn: async () => { const r = await rpc('compras_productos', { p_solo_precio: soloPrecio }); if (r.error) throw r.error; return r.data },
  })
  return { productos: q.data?.productos ?? SIN, pares: q.data?.pares ?? SIN, error: q.error ?? null, cargando: q.isLoading }
}
