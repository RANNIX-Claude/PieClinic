// Pantalla 39 · Recursos humanos y nómina (clon de RH.jsx de IRP). Solo Administración.
import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Plus } from 'lucide-react'
import PageHeader from '../../../components/ui/PageHeader'
import Tabs from '../../../components/ui/Tabs'
import { usePermiso } from '../../../lib/permisos'
import { AvisoSoloLectura } from './comun'
import TabEmpleados from './rh/TabEmpleados'
import TabReclutamiento from './rh/TabReclutamiento'
import TabAsistencia from './rh/TabAsistencia'
import TabHorarios from './rh/TabHorarios'
import TabIncidencias from './rh/TabIncidencias'
import TabVacaciones from './rh/TabVacaciones'
import TabNomina from './rh/TabNomina'
import Recibos from './rh/Recibos'
import TabDocumentacion from './rh/TabDocumentacion'
import AnaliticaRH from './rh/analiticaRH'

const TABS = [['empleados', 'Personal'], ['asistencia', 'Entrada y salida'], ['nomina', 'Nómina'], ['documentacion', 'Documentación'], ['analitica', 'Analítica'], ['horarios', 'Horarios'], ['incidencias', 'Incidencias'], ['vacaciones', 'Vacaciones'], ['recibos', 'Recibos firmados'], ['reclutamiento', 'Reclutamiento']]
const CON_RUTA = ['asistencia', 'nomina', 'documentacion', 'analitica']   // tienen su propia opción en el menú

export default function RH() {
  const editar = usePermiso('rh.editar')
  const ruta = useLocation().pathname.split('/').pop()
  const [sp] = useSearchParams()
  const alta = ruta === 'nuevo'   // «Alta de empleado» del menú: abre el formulario de contratación (solo propietarios)
  const nav = useNavigate()
  const tab = CON_RUTA.includes(ruta) ? ruta : alta ? 'empleados' : TABS.some(([id]) => id === sp.get('tab')) ? sp.get('tab') : 'empleados'
  const [nuevo, setNuevo] = useState(alta)
  useEffect(() => { setNuevo(alta) }, [alta])
  const cambiar = t => nav(CON_RUTA.includes(t) ? `/rh/${t}` : t === 'empleados' ? '/rh' : `/rh?tab=${t}`)
  return (
    <div className="pagina">
      <PageHeader titulo="Recursos humanos" subtitulo="Personal y expediente · Entrada y salida · Nómina · Documentación · Analítica"
        acciones={tab === 'empleados' && editar && <button className="btn" onClick={() => setNuevo(true)}><Plus size={14} style={{ verticalAlign: -3 }} /> Nuevo empleado</button>} />
      <AvisoSoloLectura />
      <Tabs value={tab} onChange={cambiar} items={TABS.map(([id, label]) => ({ id, label }))} />
      {tab === 'empleados' && <TabEmpleados nuevo={nuevo && editar} onNuevoCerrado={() => { setNuevo(false); if (alta) nav('/rh', { replace: true }) }} />}
      {tab === 'reclutamiento' && <TabReclutamiento />}
      {tab === 'asistencia' && <TabAsistencia />}
      {tab === 'horarios' && <TabHorarios />}
      {tab === 'incidencias' && <TabIncidencias />}
      {tab === 'vacaciones' && <TabVacaciones />}
      {tab === 'nomina' && <TabNomina />}
      {tab === 'recibos' && <Recibos />}
      {tab === 'documentacion' && <TabDocumentacion />}
      {tab === 'analitica' && <AnaliticaRH />}
    </div>
  )
}
