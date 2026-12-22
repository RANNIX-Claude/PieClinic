// Rutas de MENSAJERÍA: chat, mensajes internos y pantallas con falla. Todos los roles de la clínica; la autoridad real son las funciones de la migración 530.
import { lazy } from 'react'
import { ROLES_MENSAJERIA as roles } from '../lib/permisos'

const cap = 'comunicacion.usar'
export default [
  { path: '/mensajeria', element: lazy(() => import('../pages/comunicacion/Chat.jsx')), roles, titulo: 'Mensajería', cap },
  { path: '/mensajeria/chat', element: lazy(() => import('../pages/comunicacion/Chat.jsx')), roles, titulo: 'Chat', cap },
  { path: '/mensajeria/mensajes', element: lazy(() => import('../pages/comunicacion/Mensajes.jsx')), roles, titulo: 'Mensajes internos', cap },
  { path: '/mensajeria/fallas', element: lazy(() => import('../pages/comunicacion/Fallas.jsx')), roles, titulo: 'Pantallas con falla', cap },
]
