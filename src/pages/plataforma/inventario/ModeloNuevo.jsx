// Alta de un GRAN PRODUCTO (modelo): 1) datos del modelo y sus ejes de variante (color y/o talla), 2) colores y tallas, 3) vista previa de las variantes
// (cada combinación con su SKU, su código de barras y, si se quiere, su precio propio; si no, hereda el del modelo) y 4) crear todo en una sola operación.
// Después se da de alta el inventario por sucursal desde el expediente del modelo.
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ArrowLeft, Plus, X, Layers } from 'lucide-react'
import { rpc } from '../../../lib/api'
import { moneda } from '../../../lib/formato'
import { usePermiso } from '../../../lib/permisos'
import PageHeader from '../../../components/ui/PageHeader'
import FormField from '../../../components/ui/FormField'
import { generarVariantes, validarAlta, limpiarValor, ordenarTallas } from '../../../lib/plataforma/modelos'
import { useLectura, useProductos, useAccion, msgError, num } from './comun'

/** Captura de valores (colores o tallas): chips con sugerencias del catálogo y texto libre. */
export function ChipsValores({ etiqueta, valores, onChange, sugerencias, placeholder, testid }) {
  const [txt, setTxt] = useState('')
  const agregar = t => {
    const partes = String(t).split(/[,;\n]/).map(limpiarValor).filter(Boolean)
    const nuevos = partes.filter(p => !valores.some(v => v.toLowerCase() === p.toLowerCase()))
    if (nuevos.length) onChange([...valores, ...nuevos])
    setTxt('')
  }
  const libres = sugerencias.filter(s => !valores.some(v => v.toLowerCase() === s.toLowerCase()))
  return (
    <div className="field">
      <label>{etiqueta}</label>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
        {valores.map(v => <span key={v} className="bd v" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>{v}
          <button type="button" aria-label={`Quitar ${v}`} onClick={() => onChange(valores.filter(x => x !== v))} style={{ background: 'none', border: 0, cursor: 'pointer', padding: 0, lineHeight: 0 }}><X size={12} /></button></span>)}
        {!valores.length && <span style={{ color: 'var(--muted)', fontSize: 13 }}>Aún no hay valores.</span>}
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <input data-testid={testid} style={{ flex: 1, minWidth: 0 }} value={txt} placeholder={placeholder} onChange={e => setTxt(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); agregar(txt) } }} />
        <button type="button" className="btn o" onClick={() => agregar(txt)} disabled={!txt.trim()}><Plus size={14} /> Agregar</button>
      </div>
      {libres.length > 0 && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
        <span style={{ color: 'var(--muted)', fontSize: 12 }}>Sugeridos:</span>
        {libres.slice(0, 24).map(s => <button type="button" key={s} className="btn o sm" onClick={() => onChange([...valores, s])}>{s}</button>)}
      </div>}
    </div>
  )
}

export function useValoresVariante() {
  const r = useLectura('variante-valores', 'variante_valores', { sedeCol: false, sedeId: null, orden: [{ columna: 'orden' }, { columna: 'valor' }], limite: 500 })
  const colores = r.filas.filter(x => x.eje === 'color' && x.activo).map(x => x.valor)
  const tallas = ordenarTallas(r.filas.filter(x => x.eje === 'talla' && x.activo).map(x => x.valor))
  return { colores, tallas }
}

export default function ModeloNuevo() {
  const nav = useNavigate()
  const puede = usePermiso('modelos.editar')
  const { correr, ocupado } = useAccion()
  const { productos } = useProductos()
  const { colores: sugColores, tallas: sugTallas } = useValoresVariante()
  const lineas = useMemo(() => [...new Set(productos.map(p => p.categoria).filter(Boolean))].sort(), [productos])
  const marcas = useMemo(() => [...new Set(productos.map(p => (p.marca ?? '').trim()).filter(Boolean))].sort(), [productos])
  const [f, setF] = useState({ codigo: '', nombre: '', marca: '', categoria: '', descripcion: '', precioBase: '', iva: '16', ejeColor: true, ejeTalla: true, barras: 'interno' })
  const [colores, setColores] = useState([])
  const [tallas, setTallas] = useState([])
  const [ed, setEd] = useState({})   // { clave: { sku?, codigo_barras?, precio? } } lo que el usuario cambió en la vista previa
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))

  const skusExistentes = useMemo(() => new Set(productos.map(p => p.sku)), [productos])
  const previa = useMemo(() => generarVariantes({ codigo: f.codigo, ejeColor: f.ejeColor, ejeTalla: f.ejeTalla, colores, tallas, existentes: skusExistentes }), [f.codigo, f.ejeColor, f.ejeTalla, colores, tallas, skusExistentes])
  const variantes = previa.map(v => ({ ...v, sku: ed[v.clave]?.sku ?? v.sku, codigo_barras: ed[v.clave]?.codigo_barras ?? '', precio: ed[v.clave]?.precio ?? '' }))
  const problemas = validarAlta({ codigo: f.codigo, nombre: f.nombre, ejeColor: f.ejeColor, ejeTalla: f.ejeTalla, precioBase: f.precioBase }, variantes)
  const cambiar = (clave, k, v) => setEd(x => ({ ...x, [clave]: { ...x[clave], [k]: v } }))

  if (!puede) return <div className="pagina"><div className="card">El alta de modelos y variantes es de administración y supervisión.</div></div>

  const crear = async () => {
    if (problemas.length) return toast.error(problemas[0])
    const r = await correr(() => rpc('modelo_crear', {
      p_datos: { codigo: f.codigo, nombre: f.nombre, marca: f.marca || null, categoria: f.categoria || null, descripcion: f.descripcion || null,
        precio_base: f.precioBase === '' ? null : num(f.precioBase), iva_tipo: f.iva, eje_color: f.ejeColor, eje_talla: f.ejeTalla },
      p_variantes: variantes.map(v => ({ color: v.color, talla: v.talla, sku: v.sku, codigo_barras: v.codigo_barras || null, precio: v.precio === '' ? null : num(v.precio) })),
      p_barras: f.barras,
    }), null)
    if (r) { toast.success(`Modelo ${f.codigo} creado con ${r.variantes} variante${r.variantes === 1 ? '' : 's'}. Ahora da de alta su inventario por sucursal.`); nav(`/inventario/modelos/${r.modelo_id}?tab=inventario`) }
  }

  return (
    <div className="pagina">
      <PageHeader titulo="Nuevo gran producto" subtitulo="Modelo con variantes de color y talla: cada combinación tendrá su SKU, su código de barras y su existencia por sucursal"
        acciones={<button className="btn o" onClick={() => nav('/inventario/modelos')}><ArrowLeft size={14} /> Modelos</button>} />
      <div className="card" style={{ marginBottom: 12 }}>
        <h3 style={{ marginBottom: 8 }}>1 · Datos del modelo</h3>
        <div className="grid2">
          <FormField label="ID del modelo" required value={f.codigo} onChange={e => set('codigo', e.target.value)} placeholder="Ej. CONFORT-100" data-testid="modelo-codigo" />
          <FormField label="Nombre del modelo" required value={f.nombre} onChange={e => set('nombre', e.target.value)} placeholder="Ej. Zapato ortopédico Confort" data-testid="modelo-nombre" />
          <div className="field"><label>Marca</label><input list="lista-marcas" value={f.marca} onChange={e => set('marca', e.target.value)} data-testid="modelo-marca" /><datalist id="lista-marcas">{marcas.map(m => <option key={m} value={m} />)}</datalist></div>
          <div className="field"><label>Línea (categoría)</label><input list="lista-lineas" value={f.categoria} onChange={e => set('categoria', e.target.value)} placeholder="Ej. Calzado ortopédico" data-testid="modelo-linea" /><datalist id="lista-lineas">{lineas.map(m => <option key={m} value={m} />)}</datalist></div>
          <FormField label="Precio base de venta (IVA incluido)" type="number" min="0" value={f.precioBase} onChange={e => set('precioBase', e.target.value)} data-testid="modelo-precio" />
          <FormField label="IVA" as="select" value={f.iva} onChange={e => set('iva', e.target.value)} options={[{ value: '16', label: '16 %' }, { value: 'exento', label: 'Exento' }, { value: 'tasa0', label: 'Tasa 0' }]} />
        </div>
        <FormField label="Descripción (opcional)" value={f.descripcion} onChange={e => set('descripcion', e.target.value)} />
        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginTop: 4 }}>
          <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={f.ejeColor} onChange={e => set('ejeColor', e.target.checked)} data-testid="eje-color" /> Varía por <b>color</b></label>
          <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={f.ejeTalla} onChange={e => set('ejeTalla', e.target.checked)} data-testid="eje-talla" /> Varía por <b>talla</b></label>
          <span style={{ color: 'var(--muted)', fontSize: 12 }}>Los ejes no se cambian después de crear el modelo.</span>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 12 }}>
        <h3 style={{ marginBottom: 8 }}>2 · Colores y tallas</h3>
        <div className="grid2">
          {f.ejeColor && <ChipsValores etiqueta="Colores" valores={colores} onChange={setColores} sugerencias={sugColores} placeholder="Escribe un color y Enter" testid="colores-input" />}
          {f.ejeTalla && <ChipsValores etiqueta="Tallas" valores={tallas} onChange={setTallas} sugerencias={sugTallas} placeholder="Escribe una talla y Enter (26, 26.5, CH…)" testid="tallas-input" />}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 12 }}>
        <h3 style={{ marginBottom: 4 }}><Layers size={16} style={{ verticalAlign: -3 }} /> 3 · Variantes que se van a crear ({variantes.length})</h3>
        <div style={{ color: 'var(--muted)', fontSize: 13, marginBottom: 8 }}>Puedes ajustar el SKU, capturar el código de barras del fabricante o ponerle precio propio a una variante; lo que dejes vacío se genera o se hereda del precio base ({f.precioBase === '' ? 'sin precio base' : moneda(num(f.precioBase))}).</div>
        <div style={{ display: 'flex', gap: 14, marginBottom: 8, flexWrap: 'wrap' }}>
          <label style={{ fontSize: 13 }}><input type="radio" checked={f.barras === 'interno'} onChange={() => set('barras', 'interno')} /> Generar un código de barras interno a las que no capturé</label>
          <label style={{ fontSize: 13 }}><input type="radio" checked={f.barras === 'ninguno'} onChange={() => set('barras', 'ninguno')} /> Dejarlas sin código por ahora</label>
        </div>
        <div className="tabla-wrap"><table data-testid="previa-variantes">
          <thead><tr>{f.ejeColor && <th>Color</th>}{f.ejeTalla && <th>Talla</th>}<th>SKU</th><th>Código de barras</th><th style={{ textAlign: 'right' }}>Precio propio</th></tr></thead>
          <tbody>
            {variantes.map(v => (
              <tr key={v.clave}>
                {f.ejeColor && <td>{v.color}</td>}{f.ejeTalla && <td><b>{v.talla}</b></td>}
                <td><input style={{ width: 170 }} value={v.sku} onChange={e => cambiar(v.clave, 'sku', e.target.value)} aria-label={`SKU ${v.color ?? ''} ${v.talla ?? ''}`} /></td>
                <td><input style={{ width: 170 }} value={v.codigo_barras} placeholder={f.barras === 'interno' ? 'automático' : 'sin código'} onChange={e => cambiar(v.clave, 'codigo_barras', e.target.value)} aria-label={`Código ${v.color ?? ''} ${v.talla ?? ''}`} /></td>
                <td style={{ textAlign: 'right' }}><input type="number" min="0" style={{ width: 110, textAlign: 'right' }} value={v.precio} placeholder="hereda" onChange={e => cambiar(v.clave, 'precio', e.target.value)} aria-label={`Precio ${v.color ?? ''} ${v.talla ?? ''}`} /></td>
              </tr>))}
            {!variantes.length && <tr><td colSpan={5} style={{ color: 'var(--muted)' }}>Agrega al menos un color o una talla para ver las variantes.</td></tr>}
          </tbody></table></div>
      </div>

      {problemas.length > 0 && variantes.length > 0 && <div style={{ color: 'var(--gold)', fontSize: 13, marginBottom: 8 }}>{problemas.join(' ')}</div>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn" disabled={ocupado || problemas.length > 0} onClick={crear} data-testid="modelo-crear">{ocupado ? 'Creando…' : `Crear modelo y ${variantes.length} variante${variantes.length === 1 ? '' : 's'}`}</button>
        <button className="btn o" disabled={ocupado} onClick={() => nav('/inventario/modelos')}>Cancelar</button>
      </div>
      {msgError(null)}
    </div>
  )
}
