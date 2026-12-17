// Menú del inventarista (rol de móvil, migración 336): contar y reportar ventas. Nada más.
export default {
  grupo: 'INVENTARIO MÓVIL', orden: 5,
  items: [
    { label: 'Contar inventario', path: '/inventario-movil', icon: 'ScanLine', roles: ['inventarista', 'supervisor'] },
    { label: 'Reportar venta', path: '/inventario-movil/venta', icon: 'Receipt', roles: ['inventarista', 'supervisor'] },
  ],
}
