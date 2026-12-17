// Sección KIT TRACE (dic-2026): cada kit de insumos lleva folio y QR, se rastrea armado → enviado → recibido → usado → cobrado y se cuenta por folio.
// El rol «recepcion» agrupa operario y encargado (rolBase). El supervisor entra por RUTAS_SUPERVISOR; el podólogo solo recibe, usa y busca.
const OPERAN = ['administrador', 'supervisor', 'recepcion']
const REVISAN = ['administrador', 'supervisor']
export default {
  grupo: 'KIT TRACE', orden: 11,
  items: [
    { label: 'Uso en cubículo', path: '/kit/uso', icon: 'ScanLine', roles: ['administrador', 'recepcion', 'podologo'] },
    { label: 'Recepción', path: '/kit/recepcion', icon: 'PackageCheck', roles: [...OPERAN, 'podologo'] },
    { label: 'Lotes y etiquetas', path: '/kit/lotes', icon: 'QrCode', roles: OPERAN },
    { label: 'Envío por escaneo', path: '/kit/envio', icon: 'Truck', roles: OPERAN },
    { label: 'Arqueo por folio', path: '/kit/arqueo', icon: 'ClipboardCheck', roles: REVISAN },
    { label: 'Tablero del dueño', path: '/kit/tablero', icon: 'Gauge', roles: REVISAN },
    { label: 'Buscar por folio', path: '/kit/buscar', icon: 'Search', roles: [...OPERAN, 'podologo'] },
  ],
}
