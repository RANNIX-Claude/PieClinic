import { ROLES_MENSAJERIA as roles } from '../lib/permisos'

export default {
  grupo: 'MENSAJERÍA', orden: 1,
  items: [
    { label: 'Chat', path: '/mensajeria/chat', icon: 'MessageSquare', roles, cap: 'comunicacion.usar' },
    { label: 'Mensajes internos', path: '/mensajeria/mensajes', icon: 'Mail', roles, cap: 'comunicacion.usar' },
    { label: 'Pantallas con falla', path: '/mensajeria/fallas', icon: 'MonitorX', roles, cap: 'comunicacion.usar' },
  ],
}
