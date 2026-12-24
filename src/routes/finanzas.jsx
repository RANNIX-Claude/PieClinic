// Rutas del área FINANZAS (dashboard, resumen semanal, ingresos, gastos, EDR, conciliación, fondo, CxP/CxC, reportes, bitácora, cierres).
import { lazy } from 'react'
import { rolesCon } from '../lib/permisos'

export default [
  { path: '/dashboard', element: lazy(() => import('../pages/finanzas/Dashboard.jsx')), roles: rolesCon('dashboard.ver'), titulo: 'Dashboard', cap: 'dashboard.ver' },
  { path: '/resumen-semanal', element: lazy(() => import('../pages/finanzas/ResumenSemanal.jsx')), roles: rolesCon('finanzas.ver'), titulo: 'Resumen semanal', cap: 'finanzas.ver' },
  { path: '/ingresos', element: lazy(() => import('../pages/finanzas/Ingresos.jsx')), roles: rolesCon('finanzas.ver'), titulo: 'Ingresos', cap: 'finanzas.ver' },
  { path: '/gastos', element: lazy(() => import('../pages/finanzas/Gastos.jsx')), roles: rolesCon('fondo.operar'), titulo: 'Gastos', cap: 'fondo.operar' },
  { path: '/gastos/analitica', element: lazy(() => import('../pages/finanzas/Gastos.jsx')), roles: rolesCon('finanzas.ver'), titulo: 'Analítica de gastos', cap: 'finanzas.ver' },
  { path: '/gastos/fijos', element: lazy(() => import('../pages/finanzas/GastosFijos.jsx')), roles: rolesCon('finanzas.ver'), titulo: 'Gastos fijos', cap: 'finanzas.ver' },
  { path: '/gastos/conceptos', element: lazy(() => import('../pages/finanzas/ConceptosGasto.jsx')), roles: rolesCon('finanzas.ver'), titulo: 'Conceptos de gasto', cap: 'finanzas.ver' },
  { path: '/estados-financieros', element: lazy(() => import('../pages/finanzas/EstadosFinancieros.jsx')), roles: rolesCon('finanzas.ver'), titulo: 'Estados financieros', cap: 'finanzas.ver' },
  { path: '/egresos-proveedores', element: lazy(() => import('../pages/finanzas/EgresosProveedores.jsx')), roles: rolesCon('finanzas.ver'), titulo: 'Egresos a proveedores', cap: 'finanzas.ver' },
  { path: '/estado-resultados', element: lazy(() => import('../pages/finanzas/EDR.jsx')), roles: rolesCon('finanzas.ver'), titulo: 'Estado de resultados', cap: 'finanzas.ver' },
  { path: '/conciliacion', element: lazy(() => import('../pages/finanzas/Conciliacion.jsx')), roles: rolesCon('finanzas.ver'), titulo: 'Conciliación bancaria', cap: 'finanzas.ver' },
  { path: '/fondo-revolvente', element: lazy(() => import('../pages/finanzas/FondoRevolvente.jsx')), roles: rolesCon('fondo.operar'), titulo: 'Fondo revolvente', cap: 'fondo.operar' },
  { path: '/cuentas', element: lazy(() => import('../pages/finanzas/CuentasPagarCobrar.jsx')), roles: rolesCon('finanzas.ver'), titulo: 'Cuentas por pagar y por cobrar', cap: 'finanzas.ver' },
  { path: '/cierres', element: lazy(() => import('../pages/finanzas/Cierres.jsx')), roles: rolesCon('finanzas.ver'), titulo: 'Cierre de periodos', cap: 'finanzas.ver' },
  { path: '/reportes', element: lazy(() => import('../pages/finanzas/Reportes.jsx')), roles: rolesCon('reportes.ver'), titulo: 'Reportes', cap: 'reportes.ver' },
  { path: '/bitacora', element: lazy(() => import('../pages/finanzas/Bitacora.jsx')), roles: rolesCon('bitacora.ver'), titulo: 'Bitácora', cap: 'bitacora.ver' },
]
