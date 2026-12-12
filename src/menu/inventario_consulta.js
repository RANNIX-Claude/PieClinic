// Inventario (dic-2026): consulta completa para propietarios y supervisora; el podólogo sigue sus solicitudes de traspaso
// (operario y encargada ya tienen «Traspasos» en el menú de inventario).
export default {
  grupo: 'INVENTARIO', orden: 9,
  items: [
    { label: 'Consulta completa', path: '/inventario/consulta-completa', icon: 'PackageSearch', roles: ['administrador', 'supervisor'], cap: 'inventario.ver_costos' },
    { label: 'Mis solicitudes de traspaso', path: '/traspasos?mias=1', icon: 'ArrowRightLeft', roles: ['podologo'] },   // ?mias: la supervisora entra a /traspasos por RUTAS_SUPERVISOR y no debe verla duplicada
  ],
}
