// Sección GASTOS (parte administrativa; pedido del dueño, 2026-12-24): captura, gastos fijos, conceptos, analítica y estados financieros.
// Como FINANZAS, por ahora solo la ve el Superadministrador (GRUPOS_SOLO_SUPERADMIN en lib/registro.js).
export default {
  grupo: 'GASTOS', orden: 10,
  items: [
    { label: 'Gastos: consulta y captura', path: '/gastos', end: true, icon: 'TrendingDown', roles: ['administrador', 'recepcion'] },
    { label: 'Gastos fijos (renta, luz…)', path: '/gastos/fijos', icon: 'CalendarRange', roles: ['administrador'] },
    { label: 'Conceptos de gasto', path: '/gastos/conceptos', icon: 'Tags', roles: ['administrador'] },
    { label: 'Analítica de gastos', path: '/gastos/analitica', icon: 'BarChart3', roles: ['administrador'] },
    { label: 'Fondo revolvente', path: '/fondo-revolvente', icon: 'Wallet', roles: ['administrador', 'recepcion'] },
    { label: 'Egresos a proveedores', path: '/egresos-proveedores', icon: 'Receipt', roles: ['administrador'] },
    { label: 'Estado de resultados del mes', path: '/estado-resultados', icon: 'FileBarChart2', roles: ['administrador'] },
    { label: 'Estados financieros', path: '/estados-financieros', icon: 'Landmark', roles: ['administrador'] },
  ],
}
