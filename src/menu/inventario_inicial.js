// Sección INVENTARIO INICIAL (decisión del dueño, 2026-12-12): separada de INVENTARIO y, para el administrador, la primera del menú
// (luego INVENTARIO y después el resto en su orden de siempre; ver menuParaRol en lib/registro.js).
export default {
  grupo: 'INVENTARIO INICIAL', orden: 10,
  items: [
    { label: 'Avance (tablero con gráficas)', path: '/inventario/avance-inicial', icon: 'LayoutDashboard', roles: ['administrador'] },   // dueños y supervisora (RUTAS_SUPERVISOR): avance por sucursal y persona, migración 433
    { label: 'Inventario inicial (consolidado)', path: '/inventario/inicial', icon: 'ClipboardCheck', roles: ['administrador'] },   // el supervisor entra por RUTAS_SUPERVISOR
    { label: 'Inventario inicial (móvil)', path: '/inventario-movil/inicial', icon: 'ScanLine', roles: ['administrador'] },   // avance por persona y autorización; el supervisor entra por RUTAS_SUPERVISOR
    { label: 'Conteo inicial', path: '/conteo-inicial', icon: 'ScanLine', roles: ['administrador', 'recepcion'] },
    { label: 'Diferencias de precios', path: '/inventario/diferencias-precios', icon: 'ClipboardCheck', roles: ['administrador'] },   // el supervisor entra por RUTAS_SUPERVISOR
    { label: 'Por aclarar', path: '/inventario/por-aclarar', icon: 'ClipboardCheck', roles: ['administrador'] },   // productos contados sin precio o con diferencias; el supervisor entra por RUTAS_SUPERVISOR (migración 501)
    { label: 'Matriz por sucursal', path: '/inventario/matriz', icon: 'ClipboardCheck', roles: ['administrador'] },   // precio único, pendientes de precio y duplicados; el supervisor entra por RUTAS_SUPERVISOR
    { label: 'Saneamiento del catálogo', path: '/inventario/saneamiento', icon: 'ClipboardCheck', roles: ['administrador'] },
    { label: 'Inventario móvil (revisión)', path: '/inventario-movil/admin', icon: 'ScanLine', roles: ['administrador'] },   // el supervisor entra por RUTAS_SUPERVISOR
  ],
}
