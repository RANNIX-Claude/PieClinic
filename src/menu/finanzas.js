export default {
  grupo: 'FINANZAS', orden: 10,
  items: [
    { label: 'Ingresos', path: '/ingresos', icon: 'TrendingUp', roles: ['administrador'] },
    { label: 'Conciliación bancaria', path: '/conciliacion', icon: 'Landmark', roles: ['administrador'] },
    { label: 'Cuentas por pagar y cobrar', path: '/cuentas', icon: 'Scale', roles: ['administrador'] },
    { label: 'Cierre de periodos', path: '/cierres', icon: 'ClipboardCheck', roles: ['administrador'] },
  ],
}
