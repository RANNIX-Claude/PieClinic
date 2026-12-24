// Sección PROVEEDORES (pedido del dueño, 2026-12-24): consulta, alta, analítica y lo que está por vencer. Lo de comprar vive en COMPRAS (compras.js). Pantallas en src/pages/plataforma/inventario/.
export default {
  grupo: 'PROVEEDORES', orden: 10,
  items: [
    { label: 'Consulta de proveedores', path: '/proveedores', end: true, icon: 'Truck', roles: ['administrador'] },
    { label: 'Alta de proveedor', path: '/proveedores/alta', icon: 'Plus', roles: ['administrador'], cap: 'proveedores.editar' },
    { label: 'Productos por proveedor', path: '/proveedores/productos', icon: 'PackageSearch', roles: ['administrador'], cap: 'inventario.ver_costos' },
    { label: 'Analítica de proveedores', path: '/proveedores/analitica', icon: 'BarChart3', roles: ['administrador'], cap: 'inventario.ver_costos' },
    { label: 'Por vencer (lotes)', path: '/proveedores/vencimientos', icon: 'AlertTriangle', roles: ['administrador'], cap: 'inventario.ver_costos' },
  ],
}
