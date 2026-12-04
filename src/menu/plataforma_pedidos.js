export default {
  grupo: 'INVENTARIO', orden: 11,
  items: [
    { label: 'Pedidos', path: '/pedidos', icon: 'ClipboardList', roles: ['administrador', 'podologo', 'recepcion'] },
    { label: 'Tarifas de pedidos', path: '/pedidos/tarifas', icon: 'Tags', roles: ['administrador'] },
  ],
}
