// Grupo PROMOCIONES del menú: sección propia, como AUDITORÍA. Va entre ADMIN y UTILERÍAS (ver lib/registro.js → GRUPOS_ORDEN).
// Por ahora SOLO el Superadministrador (decisión del dueño, 2026-12-23: aún no se anuncia a los administradores). Aquí se crea y consulta las campañas; las habilitadas salen impresas en el ticket (docs/PROMOCIONES_TICKET.md).
export default {
  grupo: 'PROMOCIONES',
  orden: 11,
  items: [
    { label: 'Promociones', path: '/promociones', icon: 'Megaphone', roles: ['rannix'] },
  ],
}
