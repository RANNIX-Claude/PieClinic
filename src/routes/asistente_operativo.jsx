// Asistente operativo de inventario (lenguaje natural con confirmación; migración 440). Propietarios, supervisión y encargados de sucursal:
// cada operación la vuelve a validar la base (asistente_* revisa rol y sucursal).
import { lazy } from 'react'

export default [
  { path: '/asistente-operativo', element: lazy(() => import('../pages/plataforma/asistente/AsistenteOperativo.jsx')), roles: ['administrador', 'supervisor', 'encargado'], titulo: 'Asistente operativo' },
]
