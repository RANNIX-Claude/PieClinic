// Inventario (dic-2026): consulta completa para propietarios y supervisora (los traspasos tienen su propia sección: menu/traspasos.js).
export default {
  grupo: 'INVENTARIO', orden: 9,
  items: [
    { label: 'Consulta completa', path: '/inventario/consulta-completa', icon: 'PackageSearch', roles: ['administrador', 'supervisor'], cap: 'inventario.ver_costos' },
  ],
}
