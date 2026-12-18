// Rutas del clúster INVENTARIO: existencias, traspasos, compras, proveedores, mermas y conteos.
import { lazy } from 'react'
import { rolesCon } from '../../../lib/permisos'

export default [
  { path: '/inventario', element: lazy(() => import('./Inventario.jsx')), roles: rolesCon('inventario.ver'), titulo: 'Inventario por sucursal', cap: 'inventario.ver' },
  { path: '/inventario/tablero', element: lazy(() => import('./TableroInventario.jsx')), roles: rolesCon('inventario.ver'), titulo: 'Tablero de inventario', cap: 'inventario.ver' },
  { path: '/inventario/revision', element: lazy(() => import('./RevisionInventario.jsx')), roles: ['administrador', 'supervisor'], titulo: 'Revisión de inventario' },
  { path: '/inventario/consulta', element: lazy(() => import('./ConsultaProducto.jsx')), roles: rolesCon('inventario.ver'), titulo: 'Consulta de producto', cap: 'inventario.ver' },
  { path: '/inventario/movimientos', element: lazy(() => import('./Movimientos.jsx')), roles: rolesCon('inventario.ver'), titulo: 'Movimientos de inventario', cap: 'inventario.ver' },
  { path: '/productos/etiquetas', element: lazy(() => import('./EtiquetasProductos.jsx')), roles: rolesCon('compras.ver'), titulo: 'Etiquetas de productos', cap: 'compras.ver' },
  { path: '/productos/importar', element: lazy(() => import('./ImportarProductos.jsx')), roles: rolesCon('productos.importar'), titulo: 'Importar productos', cap: 'productos.importar' },
  { path: '/productos/atributos', element: lazy(() => import('./RevisionAtributos.jsx')), roles: rolesCon('catalogo.editar'), titulo: 'Revisión de talla, color y marca', cap: 'catalogo.editar' },
  { path: '/productos/lineas', element: lazy(() => import('./LineasProducto.jsx')), roles: rolesCon('catalogo.ver'), titulo: 'Líneas de producto', cap: 'catalogo.ver' },
  { path: '/productos/tipos', element: lazy(() => import('./TiposProducto.jsx')), roles: rolesCon('catalogo.ver'), titulo: 'Tipos de producto', cap: 'catalogo.ver' },
  { path: '/productos/fotos', element: lazy(() => import('./FotosProductos.jsx')), roles: ['administrador', 'recepcion'], titulo: 'Fotografías de productos' },
  { path: '/inventario/precios', element: lazy(() => import('./CapturaPrecios.jsx')), roles: rolesCon('catalogo.editar'), titulo: 'Captura de precios', cap: 'catalogo.editar' },
  { path: '/inventario/tabla-dinamica', element: lazy(() => import('./TablaDinamica.jsx')), roles: rolesCon('inventario.ver_costos'), titulo: 'Tabla dinámica de productos', cap: 'inventario.ver_costos' },
  { path: '/inventario/analisis', element: lazy(() => import('./AnalisisInventario.jsx')), roles: rolesCon('inventario.ver_costos'), titulo: 'Análisis de inventario', cap: 'inventario.ver_costos' },
  { path: '/inventario/producto/:id', element: lazy(() => import('./ExpedienteProducto.jsx')), roles: rolesCon('inventario.ver'), titulo: 'Expediente de producto', cap: 'inventario.ver' },
  { path: '/traspasos', element: lazy(() => import('./Traspasos.jsx')), roles: rolesCon('inventario.ver'), titulo: 'Traspasos', cap: 'inventario.ver' },   // 380: el podólogo ve sus solicitudes y la supervisora autoriza; la pantalla decide qué opera cada rol
  { path: '/compras/cargar', element: lazy(() => import('./CargarCompras.jsx')), roles: rolesCon('compras.editar'), titulo: 'Cargar compras', cap: 'compras.editar' },
  { path: '/compras/reporte', element: lazy(() => import('./ReporteCompras.jsx')), roles: rolesCon('inventario.ver_costos'), titulo: 'Reporte de compras', cap: 'inventario.ver_costos' },
  { path: '/compras', element: lazy(() => import('./Compras.jsx')), roles: rolesCon('compras.ver'), titulo: 'Compras', cap: 'compras.ver' },
  { path: '/proveedores', element: lazy(() => import('./Proveedores.jsx')), roles: rolesCon('proveedores.ver'), titulo: 'Proveedores', cap: 'proveedores.ver' },
  { path: '/proveedores/:id', element: lazy(() => import('./ExpedienteProveedor.jsx')), roles: rolesCon('proveedores.ver'), titulo: 'Expediente de proveedor', cap: 'proveedores.ver' },
  { path: '/mermas-conteos', element: lazy(() => import('./MermasConteos.jsx')), roles: rolesCon('inventario.operar'), titulo: 'Mermas y conteos', cap: 'inventario.operar' },
  { path: '/conteo-inicial', element: lazy(() => import('./ConteoInicial.jsx')), roles: rolesCon('conteo.operar'), titulo: 'Conteo inicial', cap: 'conteo.operar' },
  // Inventario móvil por sucursal (docs/INVENTARIO_MOVIL_SUCURSALES.md): captura del inventarista y revisión de Administración
  { path: '/inventario-movil', element: lazy(() => import('./InventarioMovil.jsx')), roles: ['inventarista', 'administrador', 'supervisor', 'recepcion'], titulo: 'Contar inventario' },
  { path: '/inventario-movil/venta', element: lazy(() => import('./ReporteVentaMovil.jsx')), roles: ['inventarista', 'administrador', 'supervisor', 'recepcion'], titulo: 'Reportar venta' },
  { path: '/inventario-movil/admin', element: lazy(() => import('./InventarioMovilAdmin.jsx')), roles: ['administrador', 'supervisor'], titulo: 'Inventario móvil · revisión' },
  { path: '/inventario-movil/inicial', element: lazy(() => import('./InventarioInicialMovil.jsx')), roles: ['administrador', 'supervisor'], titulo: 'Inventario inicial · móvil' },
  { path: '/inventario/inicial', element: lazy(() => import('./InventarioInicial.jsx')), roles: ['administrador', 'supervisor'], titulo: 'Inventario inicial' },
  { path: '/inventario/diferencias-precios', element: lazy(() => import('./DiferenciasPrecios.jsx')), roles: ['administrador', 'supervisor'], titulo: 'Diferencias de precios' },
  { path: '/inventario/avance-inicial', element: lazy(() => import('./AvanceInventarioInicial.jsx')), roles: ['administrador', 'supervisor'], titulo: 'Avance del inventario inicial' },
  { path: '/inventario/matriz', element: lazy(() => import('./MatrizProductos.jsx')), roles: ['administrador', 'supervisor'], titulo: 'Matriz de productos por sucursal' },
  { path: '/inventario/saneamiento', element: lazy(() => import('./SaneamientoCatalogo.jsx')), roles: ['administrador', 'supervisor'], titulo: 'Saneamiento del catálogo' },
  { path: '/inventario/fotografias', element: lazy(() => import('./FotografiasInventario.jsx')), roles: ['administrador', 'supervisor'], titulo: 'Vista de fotografías' },
  { path: '/productos/sin-codigo', element: lazy(() => import('./ProductoSinCodigo.jsx')), roles: rolesCon('catalogo.editar'), titulo: 'Alta sin código de barras', cap: 'catalogo.editar' },
  { path: '/productos-provisionales', element: lazy(() => import('./ProductosProvisionales.jsx')), roles: rolesCon('conteo.provisionales'), titulo: 'Productos provisionales', cap: 'conteo.provisionales' },
  { path: '/catalogo/codigos', element: lazy(() => import('./HojaCodigos.jsx')), roles: rolesCon('catalogo.ver'), titulo: 'Códigos de servicios', cap: 'catalogo.ver' },
  { path: '/catalogo/codigos-productos', element: lazy(() => import('./CodigosProductos.jsx')), roles: rolesCon('catalogo.ver'), titulo: 'Códigos de productos', cap: 'catalogo.ver' },
]
