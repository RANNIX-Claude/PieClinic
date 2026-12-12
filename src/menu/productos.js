// Menú del grupo PRODUCTOS: un catálogo único (precio e histórico de precios) y sus líneas. La existencia por sucursal vive en INVENTARIO.
export default {
  grupo: 'PRODUCTOS', orden: 15,
  items: [
    { label: 'Catálogo de productos', path: '/productos/catalogo', icon: 'Tags', roles: ['administrador', 'podologo', 'recepcion'] },
    { label: 'Líneas de producto', path: '/productos/lineas', icon: 'Layers', roles: ['administrador', 'podologo', 'recepcion'] },
    { label: 'Tipos de producto', path: '/productos/tipos', icon: 'Shapes', roles: ['administrador', 'podologo', 'recepcion'] },
    { label: 'Etiquetas de productos', path: '/productos/etiquetas', icon: 'Printer', roles: ['administrador', 'recepcion'] },
    { label: 'Códigos de productos', path: '/catalogo/codigos-productos', icon: 'ScanBarcode', roles: ['administrador', 'recepcion'] },
    { label: 'Productos provisionales', path: '/productos-provisionales', icon: 'PackageSearch', roles: ['administrador'] },
  ],
}
