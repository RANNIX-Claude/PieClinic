// Menú del área COMERCIAL: grupo VENTAS.
export default {
  grupo: 'VENTAS',
  orden: 20,
  items: [
    { label: 'Caja y tickets', path: '/caja', icon: 'Receipt', roles: ['administrador', 'recepcion'] },
    { label: 'Notas de venta del día', path: '/notas-venta', icon: 'ClipboardCheck', roles: ['administrador', 'recepcion', 'supervisor'] },
    { label: 'Importar fotos de notas', path: '/notas-venta/importar', icon: 'Camera', roles: ['administrador', 'recepcion', 'supervisor'] },
    { label: 'Reporte de ventas del mes', path: '/notas-venta/mes', icon: 'FileBarChart2', roles: ['administrador', 'recepcion', 'supervisor'] },
    { label: 'Catálogo y precios', path: '/catalogo', icon: 'Tags', roles: ['administrador', 'podologo', 'recepcion'] },
    { label: 'Características y adaptaciones', path: '/catalogo/caracteristicas', icon: 'SlidersHorizontal', roles: ['administrador', 'recepcion'] },
    { label: 'Paquetes y membresías', path: '/paquetes', icon: 'Gift', roles: ['administrador', 'podologo', 'recepcion'] },
  ],
}
