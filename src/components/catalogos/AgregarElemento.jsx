// Utilerías › Catálogos: «Agregar» un elemento a un catálogo sin salir de la pantalla. La configuración de cada catálogo (tabla o RPC y campos)
// vive en `agregar` de lib/utilerias/catalogos.js. La seguridad real es la de la base (RLS / RPC): esto solo arma el formulario.
import { useState } from 'react'
import toast from 'react-hot-toast'
import { useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { insertar, rpc, leer } from '../../lib/api'
import { useDatos, errMsg } from '../../pages/plataforma/admin/comun'

const vacio = campos => Object.fromEntries(campos.map(c => [c.k, c.tipo === 'check' ? !!c.def : '']))

export default function AgregarElemento({ cat }) {
  const qc = useQueryClient()
  const cfg = cat.agregar
  const [abierto, setAbierto] = useState(false)
  const [v, setV] = useState(() => vacio(cfg.campos))
  const [guardando, setGuardando] = useState(false)
  const lista = cfg.campos.find(c => c.tipo === 'servicio')
  const servicios = useDatos(['cat-agregar-serv'], () => leer('prp_servicios', { sedeCol: false, orden: [{ columna: 'nombre' }], limite: 500 }), { enabled: abierto && !!lista })
  const set = (k, val) => setV(x => ({ ...x, [k]: val }))
  const faltan = cfg.campos.filter(c => c.req && (v[c.k] === '' || v[c.k] == null)).map(c => c.label)

  async function guardar(e) {
    e.preventDefault()
    if (faltan.length) return toast.error(`Falta: ${faltan.join(', ')}`)
    setGuardando(true)
    try {
      const limpio = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'string' ? x.trim() : x]).filter(([, x]) => x !== ''))
      const r = cfg.rpc ? await rpc(cfg.rpc, cfg.args(limpio)) : await insertar(cfg.tabla, [{ ...limpio, ...(cfg.fijos ?? {}) }])
      if (r.error) throw r.error
      if (r.data?.ok === false) throw new Error(r.data.mensaje ?? r.data.motivo ?? 'No se pudo guardar')
      toast.success(`${cfg.etiqueta} agregado`)
      setV(vacio(cfg.campos)); setAbierto(false)
      qc.invalidateQueries({ queryKey: ['cat-vista'] }); qc.invalidateQueries({ queryKey: ['cat-conteos'] })
    } catch (err) { toast.error(`No se pudo agregar: ${errMsg(err)}`) } finally { setGuardando(false) }
  }

  if (!abierto) return <button type="button" className="btn sm" onClick={() => setAbierto(true)}><Plus size={12} style={{ verticalAlign: -2 }} /> Agregar {cfg.etiqueta}</button>
  return (
    <form onSubmit={guardar} className="card" style={{ marginTop: 10, flexBasis: '100%' }}>
      <div style={{ fontWeight: 800, marginBottom: 8 }}>Agregar {cfg.etiqueta}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
        {cfg.campos.map(c => (
          <label key={c.k} style={{ fontSize: 12.5, display: 'flex', flexDirection: c.tipo === 'check' ? 'row' : 'column', gap: 4, alignItems: c.tipo === 'check' ? 'center' : 'stretch' }}>
            {c.tipo === 'check'
              ? <><input type="checkbox" checked={!!v[c.k]} onChange={e => set(c.k, e.target.checked)} /> {c.label}</>
              : <>
                <span>{c.label}{c.req ? ' *' : ''}</span>
                {c.tipo === 'servicio'
                  ? <select value={v[c.k]} onChange={e => set(c.k, e.target.value)}><option value="">— Elige el servicio —</option>{(servicios.data?.data ?? []).map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select>
                  : <input type={c.tipo === 'num' ? 'number' : 'text'} step={c.tipo === 'num' ? '0.01' : undefined} value={v[c.k]} maxLength={c.max} onChange={e => set(c.k, c.mayus ? e.target.value.toUpperCase() : e.target.value)} placeholder={c.ayuda} />}
              </>}
          </label>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <button type="submit" className="btn" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</button>
        <button type="button" className="btn o" onClick={() => setAbierto(false)}>Cancelar</button>
      </div>
    </form>
  )
}
