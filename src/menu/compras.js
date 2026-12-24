// Sección COMPRAS (pedido del dueño, 2026-12-24): va después de TRASPASOS (solicitudes) y reúne todo lo de comprar, antes repartido en INVENTARIO.
export default {
  grupo: 'COMPRAS', orden: 10,
  items: [
    { label: 'Órdenes de compra', path: '/compras', icon: 'ShoppingCart', end: true, roles: ['administrador', 'recepcion'] },
    { label: 'Compras realizadas', path: '/compras/realizadas', icon: 'Receipt', roles: ['administrador'] },
    { label: 'Productos que compramos', path: '/compras/productos', icon: 'PackageSearch', roles: ['administrador'], cap: 'inventario.ver_costos' },
    { label: 'Cargar compras', path: '/compras/cargar', icon: 'Upload', roles: ['administrador'] },
    { label: 'Reporte de compras', path: '/compras/reporte', icon: 'BarChart3', roles: ['administrador'] },
  ],
}
