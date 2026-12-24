// Complemento de inventario en la web (celular): la captura vive en components/inventarioMovil/Complemento.jsx, que también usa la app instalable /inv/.
import { useQueryClient } from '@tanstack/react-query'
import { useApp } from '../../../context/AppContext'
import PageHeader from '../../../components/ui/PageHeader'
import Complemento from '../../../components/inventarioMovil/Complemento.jsx'

export default function ComplementoInventario() {
  const { sedeActivaId } = useApp()
  const qc = useQueryClient()
  return (
    <div className="pagina">
      <PageHeader titulo="Complemento de inventario" subtitulo="Agrega lo que faltó dar de alta en una sucursal" />
      <Complemento sedeInicial={sedeActivaId} onAplicado={() => qc.invalidateQueries()} />
    </div>
  )
}
