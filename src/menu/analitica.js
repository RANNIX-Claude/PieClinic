export default {
  grupo: 'ANÁLISIS', orden: 5,
  items: [
    { label: 'Operación del día', path: '/operacion-dia', icon: 'Activity', roles: ['administrador', 'supervisor'] },
    { label: 'Tableros', path: '/analisis/tableros', icon: 'BarChart3', roles: ['administrador', 'rannix'] },   // dueños y superadministrador; el supervisor entra por RUTAS_SUPERVISOR
    { label: 'Resumen del dueño', path: '/analisis/dueno', icon: 'LayoutDashboard', roles: ['administrador'] },   // el supervisor entra por RUTAS_SUPERVISOR
    { label: 'Tablero ejecutivo', path: '/analisis/ejecutivo', icon: 'BarChart3', roles: ['administrador'] },
  ],
}
