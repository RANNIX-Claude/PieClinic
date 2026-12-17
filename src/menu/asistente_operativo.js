// INVENTARIO › Asistente operativo: precios, existencias, altas, clientes, proveedores, notas de ticket y usuarios con lenguaje natural (migraciones 440 y 480).
// Por ahora SOLO el Superadministrador (decisión del dueño, 2026-12-17); el administrador lo tendrá después.
export default {
  grupo: 'INVENTARIO', orden: 8,
  items: [
    { label: 'Asistente operativo', path: '/asistente-operativo', icon: 'Sparkles', roles: ['rannix'] },
  ],
}
