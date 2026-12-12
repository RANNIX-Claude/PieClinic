// Sección TRASPASOS (decisión del dueño, 2026-12-12): separada de INVENTARIO aunque lo afecte.
// Proceso: alguien SOLICITA → se AUTORIZA → la sucursal que tiene el producto (Centenario como central o cualquier otra) lo SURTE e imprime el vale
// → lo ENVÍA → la que pidió lo RECIBE y firma de recibido → se actualiza el inventario. Si no llega completo, la partida queda EN CONFLICTO
// hasta que se aclara y Administración hace el ajuste. Cada traspaso tiene folio, fecha, quién lo pidió, de dónde a dónde y el detalle de productos.
// El supervisor entra por su rol en cada opción; podólogo y operario ven en /traspasos solo SUS solicitudes.
const OPERAN = ['administrador', 'recepcion', 'supervisor']
export default {
  grupo: 'TRASPASOS', orden: 10,
  items: [
    { label: 'Traspasos', path: '/traspasos', icon: 'ArrowRightLeft', roles: OPERAN },
    { label: 'Mis solicitudes', path: '/traspasos?mias=1', icon: 'ArrowRightLeft', roles: ['podologo'] },
    { label: 'Solicitudes por autorizar', path: '/traspasos?vista=solicitudes', icon: 'ShieldCheck', roles: ['administrador', 'supervisor'] },
    { label: 'Por surtir y enviar', path: '/traspasos?vista=surtir', icon: 'ClipboardCheck', roles: OPERAN },
    { label: 'En tránsito', path: '/traspasos?vista=transito', icon: 'Truck', roles: OPERAN },
    { label: 'En conflicto', path: '/traspasos/conflictos', icon: 'AlertTriangle', roles: OPERAN },
    { label: 'Productos traspasados', path: '/traspasos/partidas', icon: 'PackageCheck', roles: OPERAN },
    { label: 'Traspasos cerrados', path: '/traspasos?vista=cerrados', icon: 'History', roles: OPERAN },
  ],
}
