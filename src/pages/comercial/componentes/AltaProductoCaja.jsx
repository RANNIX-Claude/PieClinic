// «Agregar artículo» de Caja. Primero ofrece los parecidos que YA están en el catálogo (con foto, precio y piezas): si es uno de ellos, solo se dice
// cuántas piezas hay y se agrega al ticket. Si de verdad no existe, se da de alta eligiendo de listas (tipo, línea, marca, talla, color); a mano solo
// van nombre, modelo, código y cantidades. Si el producto no tiene foto, se le puede tomar aquí (producto_foto_caja, migración 562). Con código escaneado se conserva; si no, el sistema asigna uno interno. (RPC producto_alta_en_caja, migración 561)
import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { rpc } from '../../../lib/api'
import Modal from '../../../components/ui/Modal'
import FormField from '../../../components/ui/FormField'
import ComboCatalogo from '../../../components/ui/ComboCatalogo'
import { CAT_TALLA, CAT_COLOR } from '../../../lib/catalogosClinica'
import { faltaAltaCaja, parecidosAlta, SIN_TIPO, valoresDe } from '../../../lib/comercial/altaCaja'
import { sugerirTipo } from '../../../lib/comercial/criteriosProductos'
import { subirFotoMovil } from '../../../lib/plataforma/fotoInventarioMovil'
import { useApp } from '../../../context/AppContext'
import FotoArticulo from './FotoArticulo'
import { useLeer } from './comun'
import ResultadoProducto from './ResultadoProducto'

const VACIO = { nombre: '', codigo: '', tipo: '', categoria: '', marca: '', modelo: '', color: '', talla: '', costo: '', precio: '', iva: '16', piezas: '1' }
const parecidoACodigo = t => /^[A-Za-z0-9-]{6,}$/.test(String(t ?? '').trim()) && /\d/.test(t)
const sinMigracion = e => e.code === 'PGRST202' || /could not find the function/i.test(e.message ?? '')
const opciones = l => l.map(v => ({ value: v, label: v }))

/**
 * inicial = lo que se tecleó o escaneó. productos = catálogo a la venta. existenciaDe(p) → piezas aquí, o null si no se sabe.
 * onCreado(producto) recibe { id, sku, codigo_barras, nombre, iva_tipo, precio }; onElegir(producto) = ya hay piezas aquí, solo va al ticket.
 */
export default function AltaProductoCaja({ inicial = '', sedeId, sedeNombre, productos = [], existenciaDe = () => null, precioSede = {}, fotoDe = {}, otras = {}, onCerrar, onCreado, onElegir }) {
  const [f, setF] = useState(() => { const t = String(inicial ?? '').trim(), cod = parecidoACodigo(t); return { ...VACIO, nombre: cod ? '' : t, codigo: cod ? t : '' } })
  const { organizacion } = useApp()
  const [existente, setExistente] = useState(null)
  const [foto, setFoto] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const tiposQ = useLeer('caja-tipos-producto', 'tipos_producto', { sedeCol: false, columnas: 'id,nombre,palabras_clave,orden,activo', filtros: { activo: true }, orden: { columna: 'nombre' }, limite: 500 })
  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }))
  const lineas = useMemo(() => valoresDe(productos, 'categoria', ['Por clasificar']), [productos])
  const marcas = useMemo(() => valoresDe(productos, 'marca'), [productos])
  const parecidos = useMemo(() => parecidosAlta(productos, f, existenciaDe), [productos, f.nombre, f.codigo])   // eslint-disable-line react-hooks/exhaustive-deps
  const sugerido = useMemo(() => (f.nombre.trim().length > 2 ? sugerirTipo({ nombre: f.nombre }, tiposQ.filas)?.tipo.id ?? '' : ''), [f.nombre, tiposQ.filas])
  const completo = { ...f, tipo: f.tipo || sugerido }   // el tipo se propone solo por el nombre; se puede cambiar
  const yaHay = !!existente && (Number(existenciaDe(existente) ?? 0) > 0 || existente.tipo === 'por_encargo')   // solo falta la foto: no se tocan piezas
  const falta = yaHay ? null : faltaAltaCaja(completo, !!existente)
  const aqui = sedeNombre ?? 'esta sucursal'
  const fila = p => <ResultadoProducto producto={p} precio={precioSede[p.id] ?? p.precio_lista} existencia={existenciaDe(p)} fotoInventario={fotoDe[p.id]} otras={otras[p.id]} />
  const elegir = p => {
    const conFoto = p.imagen_path || fotoDe[p.id]
    if (conFoto && (Number(existenciaDe(p) ?? 0) > 0 || p.tipo === 'por_encargo')) return onElegir(p)
    if (!(Number(precioSede[p.id] ?? p.precio_lista) > 0)) return toast.error('Ese producto no tiene precio de venta: pide a Administración que lo capture')
    setExistente(p); setFoto(null); setF(x => ({ ...x, piezas: '' }))
  }
  // La foto va al final y aparte: si falla, el artículo ya quedó y la venta sigue.
  const guardarFoto = async id => {
    if (!foto) return
    try {
      const ruta = await subirFotoMovil(foto, { org: organizacion.id, sede: sedeId, carpeta: 'caja' })
      const { error } = await rpc('producto_foto_caja', { p_sede: sedeId, p_producto: id, p_path: ruta })
      if (error) throw new Error(sinMigracion(error) ? 'esta base aún no permite guardarla' : error.message)
    } catch (err) { toast.error(`El artículo quedó, pero la foto no se guardó: ${err.message}`, { duration: 7000 }) }
  }

  const guardar = async e => {
    e.preventDefault()
    if (falta) return toast.error(falta)
    setOcupado(true)
    try {
      if (yaHay) { await guardarFoto(existente.id); return onElegir(existente, !!foto) }
      const datos = existente ? { p_sede: sedeId, p_cantidad: Number(f.piezas), p_producto: existente.id } : {
        p_sede: sedeId, p_cantidad: Number(f.piezas), p_nombre: f.nombre.trim(), p_categoria: f.categoria, p_precio: Number(f.precio), p_marca: f.marca || null, p_modelo: f.modelo.trim() || null, p_color: f.color || null,
        p_talla: f.talla || null, p_costo: f.costo === '' ? 0 : Number(f.costo), p_iva_tipo: f.iva, p_codigo: f.codigo.trim() || null, p_tipo_producto: completo.tipo === SIN_TIPO ? null : completo.tipo,
      }
      let { data, error } = await rpc('producto_alta_en_caja', datos)
      if (error && sinMigracion(error)) {   // base sin la 561: el alta nueva sigue como antes (sin guardar el tipo); dar existencia a uno del catálogo no se puede todavía
        if (existente) throw new Error('Ya está en el catálogo, pero esta base aún no permite registrar sus piezas desde Caja. Pide a Administración que las registre.')
        const { p_tipo_producto: _, ...antes } = datos
        ;({ data, error } = await rpc('producto_alta_en_caja', antes))
      }
      if (error) throw new Error(error.message || String(error))
      toast.success(existente ? `Existencia registrada: ${f.piezas} en ${aqui}` : f.codigo.trim() ? 'Producto dado de alta' : `Producto dado de alta · código interno ${data.codigo_barras}`)
      await guardarFoto(data.id)
      onCreado(data)
    } catch (err) { toast.error(err.message) } finally { setOcupado(false) }
  }

  return (
    <Modal open onClose={onCerrar} title="Agregar artículo" cerrarAlClicFuera={false}>
      <form onSubmit={guardar} className="cj-alta">
        {existente ? (<>
          <div className="cj-alta-todo cj-alta-elegido">{fila(existente)}</div>
          <div className="cj-alta-todo cj-alta-nota">{yaHay ? 'Ya tiene piezas aquí, pero no tiene foto. Puedes ponérsela ahora o agregarlo así al ticket.' : `Ya está en el catálogo: no se crea otro. Cuenta las piezas que tienes en ${aqui} y quedan registradas a tu nombre.`}</div>
          {!yaHay && <FormField label={`Piezas que hay en ${aqui}`} required autoFocus type="number" min="1" step="1" value={f.piezas} onChange={set('piezas')} hint="Todas las que tienes, no solo las que vas a vender" />}
          {!(existente.imagen_path || fotoDe[existente.id]) && <FotoArticulo archivo={foto} onArchivo={setFoto} disabled={ocupado} />}
        </>) : (<>
          <div className="cj-alta-todo"><FormField label="Nombre del producto" required autoFocus value={f.nombre} onChange={set('nombre')} placeholder="Ej. Silla de ruedas plegable" /></div>
          <FormField label="Código de barras (si trae)" value={f.codigo} onChange={set('codigo')} onKeyDown={e => e.key === 'Enter' && e.preventDefault()} hint="Sin código, el sistema le asigna uno" />
          <FormField label="Modelo (si trae)" value={f.modelo} onChange={set('modelo')} />
          {parecidos.filas.length > 0 && (
            <div className="cj-alta-todo cj-alta-parecidos" data-testid="alta-parecidos">
              <b>{parecidos.exacto ? 'Ese código ya está en el catálogo. Tócalo para agregarlo' : '¿Es alguno de estos? Ya están en el catálogo'}</b>
              {parecidos.filas.map(p => <button key={p.id} type="button" className="cj-fila-btn" onClick={() => elegir(p)}>{fila(p)}</button>)}
              {parecidos.total > parecidos.filas.length && <small>Hay {parecidos.total - parecidos.filas.length} más: escribe otra palabra para afinar.</small>}
            </div>)}
          <div className="cj-alta-todo cj-alta-nota">Si no es ninguno, elige sus datos de las listas:</div>
          <FormField label="Tipo de producto" required as="select" value={completo.tipo} onChange={set('tipo')} placeholder="Elige…" options={[...tiposQ.filas.map(t => ({ value: t.id, label: t.nombre })), { value: SIN_TIPO, label: 'No está en la lista' }]} />
          <FormField label="Línea" required as="select" value={f.categoria} onChange={set('categoria')} placeholder="Elige…" options={opciones(lineas)} />
          <FormField label="Marca" as="select" value={f.marca} onChange={set('marca')} placeholder="Sin marca o no está en la lista" options={opciones(marcas)} />
          <ComboCatalogo catalogo={CAT_TALLA} label="Talla" value={f.talla} onChange={set('talla')} />
          <ComboCatalogo catalogo={CAT_COLOR} label="Color" value={f.color} onChange={set('color')} />
          <FormField label="IVA" as="select" value={f.iva} onChange={set('iva')} options={[{ value: '16', label: '16 %' }, { value: 'exento', label: 'Exento' }, { value: 'tasa0', label: 'Tasa 0' }]} />
          <FormField label="Precio de venta" required type="number" min="0.01" step="0.01" value={f.precio} onChange={set('precio')} />
          <FormField label="Costo (opcional)" type="number" min="0" step="0.01" value={f.costo} onChange={set('costo')} />
          <FormField label={`Piezas que hay en ${aqui}`} required type="number" min="1" step="1" value={f.piezas} onChange={set('piezas')} hint="Entran al inventario" />
          <FotoArticulo archivo={foto} onArchivo={setFoto} disabled={ocupado} />
        </>)}
        <div className="cj-alta-todo cj-alta-pie">
          {falta && <span>{falta}</span>}
          <button type="button" className="btn o" disabled={ocupado} onClick={existente ? () => { setExistente(null); setFoto(null); setF(x => ({ ...x, piezas: '1' })) } : onCerrar}>{existente ? 'No es este' : 'Cancelar'}</button>
          <button type="submit" className="btn" disabled={ocupado || !!falta || parecidos.exacto && !existente}>{ocupado ? 'Guardando…' : yaHay ? (foto ? 'Guardar foto y agregar al ticket' : 'Agregar al ticket') : existente ? 'Registrar piezas y agregar al ticket' : 'Dar de alta y agregar al ticket'}</button>
        </div>
      </form>
    </Modal>
  )
}
