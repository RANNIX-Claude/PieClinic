// Lecturas compartidas de la sección TRASPASOS: encabezados, partidas y nombres de quién pidió.
import { useEffect, useMemo, useState } from 'react'
import { leer } from '../../../lib/api'
import { useLectura, useProductos } from '../inventario/comun'

export function useDatosTraspasos() {
  const t = useLectura('trs-sec', 'prp_traspasos', { sedeCol: false, orden: { columna: 'created_at', asc: false }, limite: 3000 })
  const l = useLectura('trs-sec-lineas', 'prp_traspaso_lineas', { sedeCol: false, limite: 20000 })
  const { mapa: productos, cargando: cargandoP } = useProductos()
  const [personas, setPersonas] = useState({})
  const ids = useMemo(() => [...new Set(t.filas.flatMap(f => [f.solicitado_por, f.solicito_id]).filter(Boolean))].sort(), [t.filas])
  useEffect(() => {
    let vivo = true
    if (!ids.length) { setPersonas({}); return }
    leer('perfiles', { sedeCol: false, filtros: { id: ids }, columnas: 'id,nombre,apellidos' }).then(({ data }) => { if (vivo) setPersonas(Object.fromEntries((data ?? []).map(p => [p.id, p]))) })
    return () => { vivo = false }
  }, [ids.join(',')])
  const refrescar = () => { t.refrescar?.(); l.refrescar?.() }
  return { traspasos: t.filas, lineas: l.filas, productos, personas, cargando: t.cargando || l.cargando || cargandoP, error: t.error ?? l.error, refrescar }
}
