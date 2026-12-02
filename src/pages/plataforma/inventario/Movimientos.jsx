// Movimientos de inventario (kardex): compras, ventas, traspasos, mermas, conteos y ajustes, de todas las sucursales. Solo lectura: nada se edita ni se borra.
import PageHeader from '../../../components/ui/PageHeader'
import { usePermiso } from '../../../lib/permisos'
import { useProductos } from './comun'
import { Kardex } from './Inventario'

export default function Movimientos() {
  const verCostos = usePermiso('inventario.ver_costos')
  const { productos, mapa } = useProductos()
  return (
    <div className="pagina">
      <PageHeader titulo="Movimientos de inventario" subtitulo="Cada compra, venta, traspaso (salida y entrada), merma, conteo y ajuste, con su sucursal, usuario y folio" />
      <Kardex {...{ mapa, productos, verCostos }} />
    </div>
  )
}
