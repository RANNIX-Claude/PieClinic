// Rutas del área COMERCIAL: agenda, citas, lista de espera, caja, facturación, catálogo, paquetes y portal público del paciente.
// Las rutas con `publica: true` NO requieren sesión (App.jsx las renderiza fuera del marco): solo usan las RPC portal_* (anon).
import { lazy } from 'react'
import { rolesCon } from '../lib/permisos'

const A = 'administrador', P = 'podologo', R = 'recepcion'
export default [
  { path: '/clientes', element: lazy(() => import('../pages/comercial/Clientes.jsx')), roles: rolesCon('pacientes.ver'), titulo: 'Clientes', cap: 'pacientes.ver' },
  { path: '/clientes/:id', element: lazy(() => import('../pages/comercial/Clientes.jsx')), roles: rolesCon('pacientes.ver'), titulo: 'Historia del cliente', cap: 'pacientes.ver' },
  { path: '/agenda', element: lazy(() => import('../pages/comercial/Agenda.jsx')), roles: rolesCon('agenda.ver'), titulo: 'Agenda', cap: 'agenda.ver' },
  { path: '/agenda/nueva', element: lazy(() => import('../pages/comercial/CitaNueva.jsx')), roles: rolesCon('agenda.editar'), titulo: 'Nueva cita', cap: 'agenda.editar' },
  { path: '/agenda/horarios', element: lazy(() => import('../pages/comercial/Horarios.jsx')), roles: [A, P, R], titulo: 'Horarios y bloqueos', cap: 'agenda.ver' },
  { path: '/mi-agenda', element: lazy(() => import('../pages/comercial/MiAgenda.jsx')), roles: [A, P, R], titulo: 'Mi agenda', cap: 'agenda.ver' },
  { path: '/lista-espera', element: lazy(() => import('../pages/comercial/ListaEspera.jsx')), roles: rolesCon('lista_espera.gestionar'), titulo: 'Lista de espera', cap: 'lista_espera.gestionar' },
  { path: '/recordatorios', element: lazy(() => import('../pages/comercial/Recordatorios.jsx')), roles: [A, R], titulo: 'Recordatorios', cap: 'lista_espera.gestionar' },
  { path: '/caja', element: lazy(() => import('../pages/comercial/Caja.jsx')), roles: rolesCon('ventas.cobrar'), titulo: 'Caja y tickets', cap: 'ventas.ver' },
  // Notas de venta del día (migración 450): calendario, reporte de una sucursal y fecha, y reporte del mes. Podólogo no entra.
  { path: '/notas-venta', element: lazy(() => import('../pages/comercial/notasVenta/NotasVenta.jsx')), roles: [A, R, 'supervisor'], titulo: 'Notas de venta del día', cap: 'ventas.ver' },
  { path: '/notas-venta/importar', element: lazy(() => import('../pages/comercial/notasVenta/ImportarNotas.jsx')), roles: [A, R, 'supervisor'], titulo: 'Importar fotos de notas', cap: 'ventas.ver' },
  { path: '/notas-venta/mes', element: lazy(() => import('../pages/comercial/notasVenta/ReporteMes.jsx')), roles: [A, R, 'supervisor'], titulo: 'Reporte de ventas del mes', cap: 'ventas.ver' },
  { path: '/notas-venta/:id', element: lazy(() => import('../pages/comercial/notasVenta/ReporteDia.jsx')), roles: [A, R, 'supervisor'], titulo: 'Notas de venta', cap: 'ventas.ver' },
  { path: '/facturacion', element: lazy(() => import('../pages/comercial/Facturacion.jsx')), roles: rolesCon('facturas.ver'), titulo: 'Facturación', cap: 'facturas.ver' },
  { path: '/catalogo', element: lazy(() => import('../pages/comercial/CatalogoServicios.jsx')), roles: rolesCon('catalogo.ver'), titulo: 'Catálogo de servicios', cap: 'catalogo.ver' },
  { path: '/productos/catalogo', element: lazy(() => import('../pages/comercial/CatalogoProductos.jsx')), roles: rolesCon('catalogo.ver'), titulo: 'Catálogo de productos', cap: 'catalogo.ver' },
  { path: '/catalogo/caracteristicas', element: lazy(() => import('../pages/comercial/Caracteristicas.jsx')), roles: rolesCon('catalogo.ver'), titulo: 'Características y adaptaciones', cap: 'catalogo.ver' },
  { path: '/paquetes', element: lazy(() => import('../pages/comercial/Paquetes.jsx')), roles: rolesCon('catalogo.ver'), titulo: 'Paquetes y membresías', cap: 'catalogo.ver' },
  { path: '/promociones', element: lazy(() => import('../pages/comercial/Promociones.jsx')), roles: ['administrador'], titulo: 'Promociones', cap: 'configuracion.editar' },
  // Portal público del paciente (sin sesión)
  { path: '/reservar/:clinica', element: lazy(() => import('../pages/portal/PortalReservar.jsx')), publica: true, titulo: 'Reserva tu cita' },
  { path: '/promociones/:clinica', element: lazy(() => import('../pages/portal/PortalPromociones.jsx')), publica: true, titulo: 'Promociones' },
  { path: '/cita/:token', element: lazy(() => import('../pages/portal/PortalCita.jsx')), publica: true, titulo: 'Tu cita' },
  { path: '/sala/:token', element: lazy(() => import('../pages/portal/PortalSala.jsx')), publica: true, titulo: 'Videoconsulta' },
]
