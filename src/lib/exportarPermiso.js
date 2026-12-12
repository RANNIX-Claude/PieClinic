// Quién puede exportar tablas (Excel, CSV, PDF). Decisión del dueño (2026-12-12): Operario y Podólogo NO exportan;
// sí exportan Administrador (propietarios y superadministrador), Supervisor y Encargado de sucursal.
// 'recepcion' es el nombre histórico de Operario (renombrado por la migración 350).
export const ROLES_SIN_EXPORTAR = Object.freeze(['operario', 'recepcion', 'podologo'])
export const puedeExportar = rol => !!rol && !ROLES_SIN_EXPORTAR.includes(rol)
