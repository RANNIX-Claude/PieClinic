// Sección RECURSOS HUMANOS (antes EQUIPO; pedido del dueño, 2026-12-24): personal, entrada y salida, nómina, documentación y analítica.
export default {
  grupo: 'RECURSOS HUMANOS', orden: 10,
  items: [
    { label: 'Personal: consulta', path: '/rh', end: true, icon: 'UserCog', roles: ['administrador'] },
    { label: 'Alta de empleado', path: '/rh/nuevo', icon: 'UserCheck', roles: ['administrador'], cap: 'rh.editar' },
    { label: 'Entrada y salida', path: '/rh/asistencia', icon: 'Clock', roles: ['administrador'] },
    { label: 'Nómina', path: '/rh/nomina', icon: 'Wallet', roles: ['administrador'] },
    { label: 'Documentación', path: '/rh/documentacion', icon: 'Folder', roles: ['administrador'] },
    { label: 'Analítica de personal', path: '/rh/analitica', icon: 'BarChart3', roles: ['administrador'] },
    { label: 'Asignación de personal', path: '/rh/asignacion', icon: 'ArrowRightLeft', roles: ['administrador'], cap: 'personal.asignar' },
    { label: 'Rotación de personal', path: '/rh/rotacion', icon: 'CalendarDays', roles: ['administrador', 'supervisor'], cap: 'personal.asignar' },
    { label: 'Mi sucursal', path: '/mi-sucursal', icon: 'Store', roles: ['podologo'], cap: 'sucursal.ver' },
    { label: 'Validación de asistencia', path: '/rh/validacion', icon: 'ClipboardCheck', roles: ['administrador'] },
    { label: 'Ubicación de sucursales', path: '/rh/ubicacion', icon: 'MapPin', roles: ['administrador'] },
    { label: 'Reloj checador', path: '/mi-jornada', icon: 'LogIn', roles: ['podologo', 'operario', 'encargado', 'supervisor', 'inventarista'], cap: 'jornada.registrar' },
    { label: 'Mis recibos', path: '/mis-recibos', icon: 'FileText', roles: ['podologo', 'recepcion'] },
    { label: 'Comisiones', path: '/comisiones', icon: 'Percent', roles: ['administrador', 'podologo'] },
    { label: 'Mantenimiento', path: '/mantenimiento', icon: 'Wrench', roles: ['administrador', 'podologo', 'recepcion'] },
  ],
}
