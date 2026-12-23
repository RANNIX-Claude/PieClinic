// Consulta de producto = el INVENTARIO: el subconjunto del catálogo que tiene piezas en la sucursal elegida arriba (o en «Todas»), con las mismas
// vistas, criterios y columnas que el Catálogo de productos (pedido del dueño, 2026-12-23). En «Por sucursal» se piden piezas a otra sucursal.
import Catalogo from '../../comercial/Catalogo'

export default function ConsultaProducto() { return <Catalogo modo="inventario" /> }
