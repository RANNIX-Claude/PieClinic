// Rutas de KIT TRACE (migraciones 490–493). La autoridad real es la base (RPC piefirme.kit_* + RLS); los roles de aquí solo ocultan lo que no corresponde.
//   armar/enviar: administrador, supervisor, encargado, operario · recibir: + podólogo · usar en cubículo: administrador, encargado, podólogo
//   arqueo y tablero: administrador y supervisor · recetas y tipos de kit: solo administrador (dentro de Lotes).
import { lazy } from 'react'

const ARMAN = ['administrador', 'supervisor', 'recepcion']
const RECIBEN = [...ARMAN, 'podologo']
const REVISAN = ['administrador', 'supervisor']

export default [
  { path: '/kit/lotes', element: lazy(() => import('../pages/plataforma/kit/KitLotes.jsx')), roles: ARMAN, titulo: 'Kit Trace · Lotes' },
  { path: '/kit/envio', element: lazy(() => import('../pages/plataforma/kit/KitEnvio.jsx')), roles: ARMAN, titulo: 'Kit Trace · Envío' },
  { path: '/kit/recepcion', element: lazy(() => import('../pages/plataforma/kit/KitRecepcion.jsx')), roles: RECIBEN, titulo: 'Kit Trace · Recepción' },
  { path: '/kit/uso', element: lazy(() => import('../pages/plataforma/kit/KitUso.jsx')), roles: ['administrador', 'recepcion', 'podologo'], titulo: 'Kit Trace · Uso en cubículo' },
  { path: '/kit/arqueo', element: lazy(() => import('../pages/plataforma/kit/KitArqueo.jsx')), roles: REVISAN, titulo: 'Kit Trace · Arqueo' },
  { path: '/kit/tablero', element: lazy(() => import('../pages/plataforma/kit/KitTablero.jsx')), roles: REVISAN, titulo: 'Kit Trace · Tablero' },
  { path: '/kit/buscar', element: lazy(() => import('../pages/plataforma/kit/KitBuscar.jsx')), roles: RECIBEN, titulo: 'Kit Trace · Buscar por folio' },
]
