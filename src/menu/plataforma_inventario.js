export default {
  grupo: 'INVENTARIO', orden: 10,
  items: [
    { label: 'Tablero de inventario', path: '/inventario/tablero', icon: 'LayoutDashboard', roles: ['administrador', 'podologo', 'recepcion'] },
    { label: 'Consulta de producto', path: '/inventario/consulta', icon: 'Search', roles: ['administrador', 'podologo', 'recepcion'] },
    { label: 'Inventario', path: '/inventario', icon: 'Package', roles: ['administrador', 'podologo', 'recepcion'] },
    { label: 'Captura de precios', path: '/inventario/precios', icon: 'Tags', roles: ['administrador'] },
    { label: 'Movimientos', path: '/inventario/movimientos', icon: 'History', roles: ['administrador', 'podologo', 'recepcion'] },
    { label: 'Cargar compras', path: '/compras/cargar', icon: 'Upload', roles: ['administrador'] },
    { label: 'Reporte de compras', path: '/compras/reporte', icon: 'Receipt', roles: ['administrador'] },
    { label: 'Órdenes de compra', path: '/compras', icon: 'ShoppingCart', roles: ['administrador', 'recepcion'] },
    { label: 'Proveedores', path: '/proveedores', icon: 'Truck', roles: ['administrador'] },
    { label: 'Mermas y conteos', path: '/mermas-conteos', icon: 'ClipboardCheck', roles: ['administrador', 'recepcion'] },
    { label: 'Conteo inicial', path: '/conteo-inicial', icon: 'ScanLine', roles: ['administrador', 'recepcion'] },
    { label: 'Inventario inicial (móvil)', path: '/inventario-movil/inicial', icon: 'ScanLine', roles: ['administrador'] },   // avance por persona y autorización; el supervisor entra por RUTAS_SUP
    { label: 'Inventario inicial (consolidado)', path: '/inventario/inicial', icon: 'ClipboardCheck', roles: ['administrador'] },   // el supervisor entra por RUTAS_SUPERVISOR
    { label: 'Diferencias de precios', path: '/inventario/diferencias-precios', icon: 'ClipboardCheck', roles: ['administrador'] },   // el supervisor entra por RUTAS_SUPERVISOR
    { label: 'Vista de fotografías', path: '/inventario/fotografias', icon: 'PackageSearch', roles: ['administrador'] },   // el supervisor entra por RUTAS_SUPERVISOR
    { label: 'Inventario móvil (revisión)', path: '/inventario-movil/admin', icon: 'ScanLine', roles: ['administrador'] },   // el supervisor entra por RUTAS_SUPERVISOR
    { label: 'Códigos de servicios', path: '/catalogo/codigos', icon: 'QrCode', roles: ['administrador', 'recepcion'] },
    { label: 'Análisis de inventario', path: '/inventario/analisis', icon: 'BarChart3', roles: ['administrador'] }   // BI de dueños y supervisor (el supervisor entra por RUTAS_SUPERVISOR); recepción y podología no,
  ],
}
