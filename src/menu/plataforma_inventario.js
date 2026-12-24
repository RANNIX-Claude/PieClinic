export default {
  grupo: 'INVENTARIO', orden: 10,
  items: [
    { label: 'Tablero de inventario', path: '/inventario/tablero', icon: 'LayoutDashboard', roles: ['administrador', 'podologo', 'recepcion'] },
    { label: 'Revisión de inventario', path: '/inventario/revision', icon: 'ClipboardCheck', roles: ['administrador'] },   // conflictos por sucursal y corrección directa; el supervisor entra por RUTAS_SUPERVISOR
    { label: 'Consulta de Inventario', path: '/inventario/consulta', icon: 'Search', roles: ['administrador', 'podologo', 'recepcion'] },
    { label: 'Complemento de inventario', path: '/inventario-movil/complemento', icon: 'PackagePlus', roles: ['administrador'] },   // celular: agrega lo que faltó y se aplica al instante (564)
    { label: 'Inventario', path: '/inventario', icon: 'Package', roles: ['administrador', 'podologo', 'recepcion'] },
    { label: 'Validación física', path: '/inventario/validacion', icon: 'ClipboardCheck', roles: ['administrador'] },   // hoja impresa para palomear en el piso; el supervisor entra por RUTAS_SUPERVISOR
    { label: 'Captura de precios', path: '/inventario/precios', icon: 'Tags', roles: ['administrador'] },
    { label: 'Movimientos', path: '/inventario/movimientos', icon: 'History', roles: ['administrador', 'podologo', 'recepcion'] },
    { label: 'Cargar compras', path: '/compras/cargar', icon: 'Upload', roles: ['administrador'] },
    { label: 'Reporte de compras', path: '/compras/reporte', icon: 'Receipt', roles: ['administrador'] },
    { label: 'Órdenes de compra', path: '/compras', icon: 'ShoppingCart', roles: ['administrador', 'recepcion'] },
    { label: 'Proveedores', path: '/proveedores', icon: 'Truck', roles: ['administrador'] },
    { label: 'Mermas y conteos', path: '/mermas-conteos', icon: 'ClipboardCheck', roles: ['administrador', 'recepcion'] },
    // Conteo inicial, Inventario inicial (móvil y consolidado), Diferencias de precios e Inventario móvil (revisión) viven en la sección INVENTARIO INICIAL (inventario_inicial.js).
    { label: 'Vista de fotografías', path: '/inventario/fotografias', icon: 'PackageSearch', roles: ['administrador'] },   // el supervisor entra por RUTAS_SUPERVISOR
    { label: 'Códigos de servicios', path: '/catalogo/codigos', icon: 'QrCode', roles: ['administrador', 'recepcion'] },
    { label: 'Tabla dinámica de productos', path: '/inventario/tabla-dinamica', icon: 'Layers', roles: ['administrador'] },   // proveedor, fabricante, línea, zona… × productos, piezas y valor; el supervisor entra por RUTAS_SUPERVISOR
    { label: 'Análisis de inventario', path: '/inventario/analisis', icon: 'BarChart3', roles: ['administrador'] }   // BI de dueños y supervisor (el supervisor entra por RUTAS_SUPERVISOR); recepción y podología no,
  ],
}
