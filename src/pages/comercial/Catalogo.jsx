// Catálogo y precios (mockup 19): servicios y productos, tipos de precio (fijo / desde / por unidad / a valorar / gratis),
// vigencia con HISTÓRICO (el precio nunca se sobrescribe: cada cambio es una versión nueva), precio por sede e importación.
// Lee prp_servicios, prp_productos, prp_precios_historial, prp_inventario; escribe servicios, productos y precios.
import { origenTexto } from '../../lib/plataforma/productosCompra'
import { UNIDADES, MAX_CITAS, formularioDeRegla, reglaDeFormulario, reglaCitas, textoRegla } from '../../lib/comercial/citasSiguientes'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Plus, Eye, Pencil, Trash2, History } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { estadoCodigo } from '../../lib/textoProducto'
import FotoMini from '../../components/ui/FotoMini'
import MatrizSucursales from './componentes/MatrizSucursales'
import PiezasPorSucursal from './componentes/PiezasPorSucursal'
import AgregarProductoInventario from './componentes/AgregarProductoInventario'
import { fotoInventarioPorProducto } from '../../lib/plataforma/inventarioConFoto'
import { alcanceExistencia } from '../../lib/sedeActiva'
import { usePermiso } from '../../lib/permisos'
import { colCosto, columnasVisibles } from '../../lib/plataforma/visibilidadCostos'
import { actualizar, insertar, leer, leerPorIds } from '../../lib/api'
import { fecha, hoyISO, moneda } from '../../lib/formato'
import PageHeader from '../../components/ui/PageHeader'
import KPICard from '../../components/ui/KPICard'
import Tabs from '../../components/ui/Tabs'
import DataTable from '../../components/ui/DataTable'
import StatusBadge from '../../components/ui/StatusBadge'
import Modal from '../../components/ui/Modal'
import FormField from '../../components/ui/FormField'
import { nuevaVersionPrecio, situacionPrecio } from '../../lib/comercial/precios'
import { CATALOGO_LIGERO, useLeer, useLeerPorIds, AvisoError, ejecutar, textoError } from './componentes/comun'
import FichaProducto from '../plataforma/inventario/FichaProducto'
import SolicitudTraspaso from '../plataforma/inventario/SolicitudTraspaso'
import { CLAVE as CLAVE_INV } from '../plataforma/inventario/comun'
import { matrizExistencias } from '../../lib/plataforma/matrizExistencias'
import GaleriaProducto from '../plataforma/inventario/GaleriaProducto'
import LimpiarBusqueda, { teclaLimpiar } from '../../components/ui/LimpiarBusqueda'
import EscanerCamara from '../../components/ui/EscanerCamara'
import { ScanLine, X, List, LayoutGrid, Barcode, Camera, Table2 } from 'lucide-react'
import { rpc } from '../../lib/api'
import { supabase } from '../../lib/supabase'
import { urlFirmada, BUCKETS } from '../../lib/urlFirmada'
import { productoCoincideCodigo, normalizarCodigo } from '../../lib/plataforma/etiquetas'
import { filtrar as filtrarProductos, CRITERIOS_VACIOS, busquedaRapida, desdeURL, aURL, aplicados, ETIQUETAS } from '../../lib/comercial/criteriosProductos'
import { indexarCompras, calidadNotas } from '../../lib/comercial/comprasProducto'
import CalidadNotasCompra from './componentes/CalidadNotasCompra'
import MenuExportar from '../../components/ui/MenuExportar'
import CriteriosProductos from './componentes/CriteriosProductos'
import VistasProductos from './componentes/VistasProductos'
import ComboCatalogo from '../../components/ui/ComboCatalogo'
import { CAT_TALLA, CAT_COLOR } from '../../lib/catalogosClinica'
import { columna, useTablaOrdenable, ThCol, LimpiarTabla } from '../../components/ui/EncabezadoOrdenable'

const SIN = []
const TIPOS_PRECIO = [['fijo', 'Fijo'], ['desde', 'Desde'], ['por_unidad', 'Por unidad'], ['a_valorar', 'A valorar'], ['gratis', 'Gratis']]
const ETQ_TIPO = Object.fromEntries(TIPOS_PRECIO)
const COLS_HIST = [
  columna('desde', 'Vigente desde', p => p.vigente_desde, { texto: v => fecha(v) }),
  columna('hasta', 'Hasta', p => p.vigente_hasta ?? null, { texto: v => fecha(v) }),
  columna('sede', 'Sucursal', p => p.sede_nombre ?? 'Todas (lista)'),
  columna('tipo', 'Tipo', p => ETQ_TIPO[p.tipo_precio] ?? p.tipo_precio),
  columna('precio', 'Precio', p => p.precio == null ? null : Number(p.precio), { align: 'right' }),
  columna('motivo', 'Motivo', p => p.motivo),
  columna('cambio', 'Cambió', p => p.creado_por_nombre),
  columna('cambiado', 'Fecha de cambio', p => p.cambiado_en, { texto: v => fecha(v) }),
]
const COLS_IMPORT = [
  columna('cod', 'Código', f => f.cod),
  columna('nombre', 'Concepto', f => f.nombre),
  columna('monto', 'Precio', f => f.monto != null && Number.isFinite(f.monto) ? f.monto : null, { align: 'right' }),
  columna('desde', 'Desde', f => f.desde, { texto: v => fecha(v) }),
  columna('resultado', 'Resultado', f => f.error ?? 'OK'),
]
const IVA = [['exento', 'Exento'], ['16', '16 %'], ['tasa0', 'Tasa 0 %']]
const B_OFICIAL = [BUCKETS.catalogo, BUCKETS.documentos], B_INVENTARIO = [BUCKETS.invMovil]
const CATEGORIAS = ['Quiropodia', 'Ungueal', 'Pie en riesgo', 'Biomecánica', 'Domicilio', 'General']

/** modo: 'servicios' | 'productos' | 'inventario' | undefined (ambos, como antes). 'inventario' (/inventario/consulta) = los productos con piezas en la
 *  sucursal elegida arriba, o en «Todas», con las mismas vistas y columnas; en «Por sucursal» se solicitan traspasos. Los productos viven en su sección PRODUCTOS (/productos/catalogo). */
// Datos por producto: todo el catálogo o, en el inventario, solo los productos con piezas (ids; null = aún no se sabe cuáles).
function useDeProductos(clave, vista, opts, enInv, ids, activa = true) {
  const a = useLeer(clave, vista, opts, activa && !enInv)
  const b = useLeerPorIds(clave, vista, { columnas: opts.columnas }, enInv && activa ? ids : null)
  return enInv ? b : a
}
const VISTAS = ['tabla', 'mosaico', 'inventario', 'sucursales', 'qr']
export default function Catalogo({ modo }) {
  const enInv = modo === 'inventario'
  const nav = useNavigate()
  const [sp, setSp] = useSearchParams()
  // Criterios de consulta de productos: viven en la URL para poder compartir la consulta o regresar a ella.
  const criterios = useMemo(() => desdeURL(sp), [sp])
  const setCriterios = c => setSp(aURL(c), { replace: true })
  const { sedes, sedeActivaId, sedeActiva, perfil } = useApp()
  const alcance = alcanceExistencia(sedes, perfil?.sedes, enInv ? sedeActiva?.nombre : undefined)   // la base solo entrega las existencias de las sucursales de cada quien
  const qc = useQueryClient()
  const puedeEditar = usePermiso('catalogo.editar')
  const verCostos = usePermiso('inventario.ver_costos')   // recepción ve el precio de venta; costo y margen solo dueños y supervisor
  const [tab, setTab] = useState(modo === 'productos' || enInv ? 'productos' : 'servicios')
  const [filtro, setFiltro] = useState({ cat: sp.get('categoria') || '', tipo: '', estado: 'activo', sede: '' })
  const [edit, setEdit] = useState(null)       // { kind:'servicio'|'producto', fila }
  const [hist, setHist] = useState(null)
  const puedePiezas = usePermiso('inventario.autorizar')
  const [agregar, setAgregar] = useState(false)   // inventario: dar piezas a un producto que ya está en el catálogo
  const [ficha, setFicha] = useState(null)     // producto abierto en la ventana de detalle (todos la ven; editar/borrar solo administración)
  // Búsqueda por código: lector USB (escribe el código y Enter) o cámara. Busca por código de barras, SKU y clave alterna, en cualquier estatus.
  const [codigo, setCodigo] = useState('')
  const [entradaCodigo, setEntradaCodigo] = useState('')
  // Mientras se escribe, el mismo campo filtra la tabla por parte del nombre, código o SKU (200 ms después de la última tecla).
  const [rapida, setRapida] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setRapida(entradaCodigo.trim()), entradaCodigo.trim() ? 200 : 0)
    return () => clearTimeout(t)
  }, [entradaCodigo])
  const [camara, setCamara] = useState(false)
  // Forma de ver los productos: tabla, mosaico (con fotografía) o códigos de barras (clave 'qr', se conserva por lo guardado). Se recuerda en este equipo.
  const claveVista = enInv ? 'pf-inventario-vista' : 'pf-catalogo-vista'
  const [vista, setVistaEstado] = useState(() => localStorage.getItem(claveVista) || (enInv ? 'inventario' : 'tabla'))
  const setVista = v => { setVistaEstado(v); localStorage.setItem(claveVista, v) }
  // Se puede llegar con la vista y la búsqueda puestas (?vista=sucursales&buscar=SKU, desde la ficha o Traspasos): se aplican una vez y salen de la URL.
  useEffect(() => {
    if (!enInv || !(sp.has('vista') || sp.has('buscar'))) return
    if (VISTAS.includes(sp.get('vista'))) setVistaEstado(sp.get('vista'))
    setCodigo(''); setEntradaCodigo(sp.get('buscar') ?? ''); setFicha(null)
    const q = new URLSearchParams(sp); q.delete('vista'); q.delete('buscar'); setSp(q, { replace: true })
  }, [sp]) // eslint-disable-line react-hooks/exhaustive-deps
  const [pedir, setPedir] = useState({})   // consulta de inventario: { producto_id: piezas a solicitar a otra sucursal }
  const buscarCodigo = async txt => {
    const c = normalizarCodigo(txt)
    if (!c) return
    let hits = todos.filter(p => productoCoincideCodigo(p, c))   // en el inventario también se reconoce lo que no tiene piezas, para poder decirlo
    if (!hits.length && /\d/.test(c)) {
      const r = await rpc('producto_por_codigo', { p_codigo: c })
      const id = (Array.isArray(r.data) ? r.data[0] : r.data)?.id ?? (Array.isArray(r.data) ? r.data[0] : r.data)?.producto_id
      if (id) hits = todos.filter(p => p.id === id)
      if (id && !hits.length && enInv) hits = (await leerPorIds('prp_productos', [id])).data   // está en el catálogo, sin piezas
    }
    // No es un código exacto: si lo escrito aparece en algún nombre, modelo o código, se queda como búsqueda y la tabla muestra las coincidencias.
    // En el inventario, si no hay ninguna, la pantalla dice si existe en el catálogo sin piezas.
    if (!hits.length && (enInv || busquedaRapida(todos, txt).length)) { setCodigo(''); setEntradaCodigo(txt); setRapida(String(txt).trim()); return }
    setEntradaCodigo('')
    if (!hits.length) { setCodigo(''); toast.error(`No hay ningún producto con «${String(txt).trim()}»`); return }
    setCodigo(c)
    if (hits.length === 1) setFicha(hits[0])
  }
  const refrescar = () => qc.invalidateQueries({ queryKey: ['comercial'] })

  const serv = useLeer('cat-serv', 'prp_servicios', { sedeCol: false, orden: { columna: 'codigo' }, limite: 1000 }, !enInv)
  // Piezas de las sucursales de cada quien, sin los ceros: con todas cargadas pasaban de 5,000 renglones y el total salía corto. De la tabla: la vista prp_inventario tarda diez veces más.
  const inv = useLeer('cat-inv', 'inventario_sede', { sedeCol: false, columnas: 'producto_id,existencia,sede_id', filtros: { existencia: { neq: 0 } }, orden: { columna: 'id' }, limite: 20000 })
  const [red, setRed] = useState(null)   // piezas de TODO el grupo (vista «Por sucursal»)
  // El inventario baja SOLO los productos con piezas, no el catálogo entero (bajarlo para mostrar una cuarta parte tardaba más de 20 segundos).
  const idsInv = useMemo(() => (enInv && !inv.cargando && !inv.error ? [...new Set([...inv.filas, ...(red?.filas ?? [])].map(i => i.producto_id))].sort() : null), [enInv, inv.cargando, inv.error, inv.filas, red])
  const prodBase = useDeProductos('cat-prod', 'prp_productos', { sedeCol: false, orden: { columna: 'sku' }, limite: 5000 }, enInv, idsInv)
  // Tipo de producto (371/373): se lee directo de productos.tipo_producto_id para no depender de la versión de la vista prp_productos.
  const prodTipo = useDeProductos('cat-prod-tipo', 'productos', { sedeCol: false, columnas: 'id,tipo_producto_id', limite: 5000 }, enInv, idsInv, modo !== 'servicios')
  const tiposProd = useLeer('cat-tipos', 'tipos_producto', { sedeCol: false, columnas: 'id,nombre,activo,orden', orden: [{ columna: 'orden' }, { columna: 'nombre' }], limite: 500 }, modo !== 'servicios')
  // Zona del cuerpo (434): aparte, para que un ambiente sin la columna no rompa el tipo (la consulta falla y simplemente no hay zona).
  const prodZona = useDeProductos('cat-prod-zona', 'productos', { sedeCol: false, columnas: 'id,zona_cuerpo', limite: 10000 }, enInv, idsInv, modo !== 'servicios')
  const prodFilas = useMemo(() => {
    const zonaDe = Object.fromEntries(prodZona.filas.map(x => [x.id, x.zona_cuerpo]))
    const tipoDe = Object.fromEntries(prodTipo.filas.map(x => [x.id, x.tipo_producto_id]))
    const nombreTipo = Object.fromEntries(tiposProd.filas.map(t => [t.id, t.nombre]))
    return prodBase.filas.map(p => { const t = tipoDe[p.id] ?? p.tipo_producto_id ?? null; return { ...p, tipo_producto_id: t, tipo_producto: t ? nombreTipo[t] ?? p.tipo_producto ?? null : null, zona_cuerpo: zonaDe[p.id] ?? p.zona_cuerpo ?? null } })
  }, [prodBase, prodTipo, tiposProd, prodZona].map(q => (q.filas.length ? q.filas : SIN))) // eslint-disable-line react-hooks/exhaustive-deps
  const todos = prodFilas
  // En el inventario solo hacen falta los precios propios de la sucursal elegida, no el historial completo.
  const hp = useLeer('cat-hist', 'prp_precios_historial', { sedeCol: false, ...(enInv && { filtros: { situacion: 'vigente', item_tipo: 'producto', sede_id: sedeActivaId } }), orden: [{ columna: 'item_nombre' }, { columna: 'vigente_desde', asc: false }], limite: 3000 }, !enInv || !!sedeActivaId)
  // Levantamiento de las sucursales (inventario móvil): lo capturado por producto, aún sin aprobar. Solo lo ven quienes ven costos (administrador, supervisor).
  const [lev, setLev] = useState([])
  // Una vez al terminar de cargar los productos y otra cuando se refrescan (antes se pedía con cada tanda que llegaba).
  const listos = !prodBase.cargando && !prodBase.fetching
  useEffect(() => { if (listos && verCostos && modo !== 'servicios') rpc('invm_levantamiento', { p_sede: null, p_limite: 2000 }).then(r => setLev(r.data ?? [])) }, [verCostos, listos, modo])
  const levPorProd = useMemo(() => { const m = {}; for (const x of lev) (m[x.producto_id] ??= []).push(x); return m }, [lev])
  // Precio de venta de la sucursal activa (precio propio vigente; si no tiene, el de lista).
  const precioSede = useMemo(() => { const m = {}; if (sedeActivaId) for (const h of hp.filas) if (h.item_tipo === 'producto' && h.situacion === 'vigente' && h.sede_id === sedeActivaId) m[h.item_id] = Number(h.precio); return m }, [hp.filas, sedeActivaId])
  const precioDe = useMemo(() => p => Number(precioSede[p.id] ?? p.precio_lista) || null, [precioSede])
  // «Por sucursal» trabaja con las piezas de TODAS las sucursales: ahí también los filtros de existencia y las cifras de arriba son de todo el grupo.
  // (Con las de la sucursal propia, «Con existencia» escondía lo que solo hay en otra.)
  const [versionRed, setVersionRed] = useState(0)   // sube al cambiar piezas en el editor: la matriz se vuelve a leer
  useEffect(() => {
    if (vista !== 'sucursales') return
    let vivo = true
    rpc('inv_matriz_existencias').then(({ data, error }) => { if (vivo) setRed(error || !data ? { error: error ?? {} } : data) })
    return () => { vivo = false }
  }, [vista, versionRed])
  const deTodas = vista === 'sucursales' && !!red?.filas
  const alcanceVista = deTodas ? 'en todas las sucursales' : alcance
  // En el inventario, con una sucursal elegida arriba, las piezas son solo las de esa sucursal.
  const existencia = useMemo(() => { const m = {}; for (const i of deTodas ? red.filas : inv.filas) if (deTodas || !enInv || !sedeActivaId || i.sede_id === sedeActivaId) m[i.producto_id] = (m[i.producto_id] ?? 0) + Number(i.existencia); return m }, [inv.filas, deTodas, red, enInv, sedeActivaId])
  // INVENTARIO = subconjunto del catálogo: lo que tiene piezas (también en negativo, para que se vea y se corrija).
  const universo = useMemo(() => (enInv ? todos.filter(p => existencia[p.id]) : todos), [enInv, todos, existencia])
  const prod = { ...prodBase, filas: universo, cargando: prodBase.cargando || (enInv && inv.cargando) }
  // Foto de REFERENCIA del inventario inicial (560): vive en el producto (la de Centenario o, si ahí no hay, la de otra sucursal), aparte de la oficial.
  // Donde la base aún no tiene esas columnas se toma de las capturas que cada quien puede ver.
  const conFotos = modo !== 'servicios'
  const fotoProd = useLeer('cat-foto-inv', 'productos', { sedeCol: false, columnas: 'id,foto_inventario_path,foto_inventario_atras_path,foto_inventario_sede_id', filtros: { foto_inventario_path: { neq: '' } }, orden: { columna: 'id' }, limite: 20000 }, conFotos)
  const capt = useLeer('cat-fotos-capt', 'conteo_capturas', { sedeCol: false, columnas: 'producto_id,foto_path,foto_atras_path,sede_id,actualizado_en', filtros: { foto_path: { neq: '' } }, orden: [{ columna: 'actualizado_en', asc: false }, { columna: 'id' }], limite: 20000 }, conFotos && !!fotoProd.error)
  const cargandoFotos = fotoProd.cargando || (!!fotoProd.error && capt.cargando)
  const fotosInventario = useMemo(() => {
    const nombre = Object.fromEntries(sedes.map(s => [s.id, s.nombre]))
    if (!fotoProd.error) return Object.fromEntries(fotoProd.filas.map(f => [f.id, { path: f.foto_inventario_path, atras: f.foto_inventario_atras_path, sede: nombre[f.foto_inventario_sede_id] }]))
    const prodDe = Object.fromEntries(prodBase.filas.map(p => [p.id, p]))
    return Object.fromEntries(Object.entries(fotoInventarioPorProducto(capt.filas)).map(([id, f]) => [id, { ...f, sede: nombre[f.sede_id],
      atras: estadoCodigo(prodDe[id]?.codigo_barras, prodDe[id]?.sku).estado === 'valido' ? null : f.atras }]))   // el reverso, solo si hay que ver el código
  }, [!!fotoProd.error, fotoProd.filas.length ? fotoProd.filas : SIN, capt.filas.length ? capt.filas : SIN, sedes, prodBase.cargando ? SIN : prodBase.filas]) // eslint-disable-line react-hooks/exhaustive-deps
  const existenciaSede = useMemo(() => { const m = {}; if (sedeActivaId) for (const i of inv.filas) if (i.sede_id === sedeActivaId) m[i.producto_id] = (m[i.producto_id] ?? 0) + Number(i.existencia); return m }, [inv.filas, sedeActivaId])
  // PROVEEDOR ACTUAL de cada producto = el mayorista que se lo vende hoy a la clínica: el de la compra más reciente en proveedor_productos
  // (los anteriores quedan en el expediente). No confundir con la MARCA, que es el fabricante. Solo administrador y supervisor (regla de costos).
  const provProd = useLeer('cat-provprod', 'proveedor_productos', { sedeCol: false, columnas: 'producto_id,proveedor_id,ultima_compra,updated_at', limite: 20000 }, modo !== 'servicios' && verCostos)
  const deptos = useLeer('cat-deptos', 'departamentos', { sedeCol: false, columnas: 'id,nombre', limite: 500 }, modo !== 'servicios')
  const provs = useLeer('cat-provs', 'prp_proveedores', { sedeCol: false, columnas: 'id,nombre', limite: 3000 }, modo !== 'servicios' && verCostos)
  const proveedoresDe = useMemo(() => {
    const nom = Object.fromEntries(provs.filas.map(x => [x.id, x.nombre]))
    const ult = {}
    const clave = x => `${x.ultima_compra ?? ''}|${x.updated_at ?? ''}`
    for (const x of provProd.filas) if (nom[x.proveedor_id] && (!ult[x.producto_id] || clave(x) > clave(ult[x.producto_id]))) ult[x.producto_id] = x
    return Object.fromEntries(Object.entries(ult).map(([k, x]) => [k, nom[x.proveedor_id]]))
  }, [verCostos && !provProd.cargando ? provProd.filas : SIN, verCostos && !provs.cargando ? provs.filas : SIN]) // eslint-disable-line react-hooks/exhaustive-deps
  // COMPRAS: notas y facturas capturadas desde sus fotos (Cargar compras). Marca qué productos se han comprado de verdad, en qué nota
  // y a qué costo (comprasProducto.js). Costos: solo administrador y supervisor.
  const compDocs = useLeer('cat-compdocs', 'compras_documentos', { sedeCol: false, columnas: 'id,folio,serie,fecha,proveedor_id,proveedor_texto,subtotal,total,renglones_omitidos,archivo_path', limite: 10000 }, modo !== 'servicios' && verCostos)
  const compRen = useLeer('cat-compren', 'compras_renglones', { sedeCol: false, columnas: 'producto_id,documento_id,cantidad,costo_unitario,importe', limite: 10000 }, modo !== 'servicios' && verCostos)
  const precioRef = useLeer('cat-precioref', 'prp_productos_compra', { sedeCol: false, columnas: 'id,precio_compra,precio_origen,precio_fecha', orden: { columna: 'id' }, limite: 20000 }, modo !== 'servicios' && verCostos)   // 612
  const refDe = useMemo(() => Object.fromEntries(precioRef.filas.filter(r => Number(r.precio_compra) > 0).map(r => [r.id, r])), [precioRef.cargando ? SIN : precioRef.filas]) // eslint-disable-line react-hooks/exhaustive-deps
  const docsCompra = useMemo(() => {
    const nom = Object.fromEntries(provs.filas.map(x => [x.id, x.nombre]))
    return compDocs.filas.map(d => ({ ...d, proveedor: nom[d.proveedor_id] ?? d.proveedor_texto ?? '' }))
  }, [verCostos && !compDocs.cargando ? compDocs.filas : SIN, verCostos && !provs.cargando ? provs.filas : SIN]) // eslint-disable-line react-hooks/exhaustive-deps
  const comprasDe = useMemo(() => indexarCompras(compRen.filas, docsCompra), [verCostos && !compRen.cargando ? compRen.filas : SIN, docsCompra]) // eslint-disable-line react-hooks/exhaustive-deps
  const notasCompra = useMemo(() => calidadNotas(compRen.filas, docsCompra), [verCostos && !compRen.cargando ? compRen.filas : SIN, docsCompra]) // eslint-disable-line react-hooks/exhaustive-deps
  const [verNotas, setVerNotas] = useState(false)
  const deptoNom = useMemo(() => Object.fromEntries(deptos.filas.map(d => [d.id, d.nombre])), [deptos.cargando ? SIN : deptos.filas]) // eslint-disable-line react-hooks/exhaustive-deps
  const ctxCriterios = useMemo(() => ({ precio: p => precioSede[p.id] ?? p.precio_lista, existencia: p => existencia[p.id] ?? 0, existenciaSede: p => existenciaSede[p.id] ?? 0, proveedores: p => (proveedoresDe[p.id] ? [proveedoresDe[p.id]] : []), departamento: p => deptoNom[p.departamento_id] ?? '', compras: p => comprasDe.get(p.id)?.notas ?? [] }), [precioSede, existencia, existenciaSede, proveedoresDe, deptoNom, comprasDe])

  const programados = hp.filas.filter(p => p.situacion === 'programado').length
  // Cifras del catálogo: solo lo que tiene piezas en la sucursal elegida arriba (sin elegir, en las que puede ver; en «Por sucursal», en todo el grupo).
  const cifras = useMemo(() => {
    const m = deTodas || !sedeActivaId ? existencia : existenciaSede
    return { existencia: p => m[p.id] ?? 0, lista: !prodBase.cargando && !inv.cargando && !inv.error, alcance: deTodas ? alcanceVista : alcanceExistencia(sedes, perfil?.sedes, sedeActiva?.nombre) }
  }, [deTodas, sedeActivaId, existencia, existenciaSede, prodBase.cargando, inv.cargando, !!inv.error, alcanceVista, sedes, perfil?.sedes, sedeActiva?.nombre]) // eslint-disable-line react-hooks/exhaustive-deps
  const ultimoCambio = hp.filas.reduce((m, p) => (p.cambiado_en > m ? p.cambiado_en : m), '')
  const categorias = [...new Set(serv.filas.map(s => s.categoria))].sort()

  const servicios = serv.filas.filter(s => (!filtro.cat || s.categoria === filtro.cat) && (!filtro.tipo || s.tipo_precio === filtro.tipo) && (!filtro.estado || s.estado === filtro.estado) && (!filtro.sede || s.precio_por_sede))
  // Texto de los criterios aplicados (encabezado del PDF y hoja «Criterios» del Excel).
  const textoCriterios = () => (codigo ? `Código: ${codigo}` : [...(rapida ? [`Búsqueda: ${rapida}`] : []), ...aplicados(criterios).map(([k, v]) => `${ETIQUETAS[k] ?? k}: ${v === '' ? 'todos' : v}`)].join(' · '))
  const productos = useMemo(() => (codigo ? prod.filas.filter(p => productoCoincideCodigo(p, codigo)) : busquedaRapida(filtrarProductos(prod.filas, criterios, ctxCriterios), rapida)), [codigo, rapida, prod.filas, criterios, ctxCriterios])

  // Lo buscado existe pero los criterios lo esconden: se avisa en vez de solo decir que no hay.
  const ocultos = useMemo(() => (rapida && !codigo && !productos.length && !(vista === 'sucursales' && red === null) ? busquedaRapida(filtrarProductos(prod.filas, CRITERIOS_VACIOS, ctxCriterios), rapida).length : 0), [rapida, codigo, productos, prod.filas, ctxCriterios, vista, red])

  // Inventario: lo buscado está en el catálogo pero no tiene piezas en lo que se está viendo. El catálogo (ligero) solo se baja si hace falta.
  const buscarFuera = enInv && !!(codigo || rapida) && !productos.length && !ocultos && !prod.cargando && !(vista === 'sucursales' && red === null)
  const catalogo = useLeer(...CATALOGO_LIGERO, buscarFuera).filas
  const sinPiezas = useMemo(() => (!buscarFuera ? 0 : codigo ? catalogo.filter(p => productoCoincideCodigo(p, codigo)).length : busquedaRapida(catalogo, rapida).length), [buscarFuera, codigo, rapida, catalogo])
  // Renglones de la solicitud de traspaso, con lo que hay en cada sucursal.
  const lineasPedir = useMemo(() => {
    const ped = Object.entries(pedir).filter(([, c]) => Number(c) > 0)
    if (!enInv || !ped.length) return SIN
    const por = matrizExistencias(red?.sedes ?? sedes, red?.filas ?? inv.filas).porProducto
    const de = Object.fromEntries(todos.map(p => [p.id, p]))
    return ped.filter(([id]) => de[id]).map(([id, c]) => ({ producto_id: id, cantidad: Number(c), v: { sku: de[id].sku, nombre: de[id].nombre, color: de[id].color, talla: de[id].talla, porSede: por[id] ?? {} } }))
  }, [enInv, pedir, red, sedes, inv.filas, todos])

  const alternar = async (kind, f) => {
    const tabla = kind === 'servicio' ? 'servicios' : 'productos'
    const nuevo = f.estado === 'pausado' ? 'activo' : 'pausado'
    if (await ejecutar(actualizar(tabla, f.id, { estado: nuevo }), nuevo === 'pausado' ? 'Pausado' : 'Reactivado')) refrescar()
  }

  const colServ = [
    { key: 'codigo', label: 'Código' }, { key: 'nombre', label: 'Servicio' }, { key: 'categoria', label: 'Categoría', filtro: true },
    { key: 'tipo_precio', label: 'Tipo de precio', render: s => ETQ_TIPO[s.tipo_precio], valor: s => ETQ_TIPO[s.tipo_precio], filtro: true },
    { key: 'precio_lista', label: 'Precio vigente', align: 'right', render: s => (s.tipo_precio === 'a_valorar' ? '— (cotización)' : s.precio_lista == null ? 'Sin precio' : `${s.tipo_precio === 'desde' ? 'Desde ' : ''}${moneda(s.precio_lista)}${s.tipo_precio === 'por_unidad' && s.unidad_cobro ? ` / ${s.unidad_cobro}` : ''}`), valor: s => Number(s.precio_lista ?? 0) },
    { key: 'duracion_min', label: 'Min', align: 'right' }, { key: 'iva_tipo', label: 'IVA', render: s => IVA.find(i => i[0] === s.iva_tipo)?.[1], filtro: true },
    { key: 'requiere_seguimiento', label: 'Seguimiento', render: s => (s.requiere_seguimiento ? (reglaCitas(s) ? `Sí · ${textoRegla(reglaCitas(s))}` : s.regla_seguimiento?.curaciones ? `Sí · ${s.regla_seguimiento.curaciones} curaciones` : 'Sí') : 'No'), valor: s => (s.requiere_seguimiento ? 'Sí' : 'No') },
    { key: 'requiere_consentimiento', label: 'Consent.', render: s => (s.requiere_consentimiento ? 'Sí' : 'No') },
    { key: 'precio_por_sede', label: 'Precio por sede', render: s => (s.precio_por_sede ? `Sí (${s.sedes_con_precio_propio})` : 'No') },
    { key: 'estado', label: 'Estatus', render: s => <StatusBadge estado={s.estado} />, filtro: true },
    { key: 'acc', label: '', sortable: false, exportar: false, render: s => (
      <div style={{ display: 'flex', gap: 4 }}>{puedeEditar && <button className="btn o" onClick={() => setEdit({ kind: 'servicio', fila: s })}>Editar</button>}<button className="btn o" onClick={() => setHist({ tipo: 'servicio', id: s.id, nombre: s.nombre })}>Historial</button>
        {puedeEditar && <button className="btn o" onClick={() => alternar('servicio', s)}>{s.estado === 'pausado' ? 'Reactivar' : 'Pausar'}</button>}</div>) },
  ]
  const colProd = columnasVisibles([
    { key: 'sku', label: 'SKU (ID)' }, { key: 'codigo_barras', label: 'Código de barras', render: p => p.codigo_barras ?? '—', valor: p => [p.codigo_barras, p.clave_alterna].filter(Boolean).join(' ') }, { key: 'modelo', label: 'Modelo' }, { key: 'nombre', label: 'Producto', anchoMin: 320 },
    // Tres fotos: la oficial y las dos de referencia del inventario inicial (el reverso solo si no hay código de fábrica válido).
    { key: 'foto_oficial', label: 'Foto oficial', render: p => <FotoMini buckets={B_OFICIAL} ruta={p.imagen_path} alt={`Foto oficial: ${p.nombre}`} />, valor: p => (p.imagen_path ? 'Sí' : 'No') },
    { key: 'foto_inv', label: 'Inventario: frente', ayuda: 'Foto tomada al contar el inventario inicial: la de Centenario o, si ahí no hay, la de otra sucursal.', render: p => <FotoMini buckets={B_INVENTARIO} ruta={fotosInventario[p.id]?.path} alt={`Inventario inicial${fotosInventario[p.id]?.sede ? ` (${fotosInventario[p.id].sede})` : ''}: ${p.nombre}`} />, valor: p => (fotosInventario[p.id]?.path ? 'Sí' : 'No') },
    { key: 'foto_inv_atras', label: 'Inventario: reverso', ayuda: 'Solo en productos sin código de fábrica válido, para verlo en la foto.', render: p => <FotoMini buckets={B_INVENTARIO} ruta={fotosInventario[p.id]?.atras} alt={`Reverso: ${p.nombre}`} />, valor: p => (fotosInventario[p.id]?.atras ? 'Sí' : 'No') },
    // Color, talla y existencia comparten una celda para que quepan más productos por pantalla; el precio va en su columna para ordenar por él (pedidos del dueño, 2026-12-23).
    { key: 'color', label: 'Color', junto: 'datos' }, { key: 'talla', label: 'Talla', junto: 'datos' },
    { key: 'existencia', label: 'Existencia', corto: 'Exist.', junto: 'datos', align: 'right', render: p => { const pend = p.estado === 'provisional' ? (levPorProd[p.id] ?? []).reduce((t, x) => t + Number(x.cantidad), 0) : 0; return <>{existencia[p.id] ?? (inv.error ? '—' : 0)}{pend > 0 && <small title={`Capturado en ${levPorProd[p.id].map(x => x.sede).join(', ')}; entra al inventario al aprobar el conteo`} style={{ color: 'var(--bd-a-fg, #b45309)' }}> (+{pend} por aprobar)</small>}</> }, valor: p => existencia[p.id] ?? 0 },
    { key: 'precio_lista', label: 'Precio de venta', ayuda: sedeActiva ? `Precio vigente en ${sedeActiva.nombre}; si la sucursal no tiene precio propio, el de lista. Los productos sin precio quedan al final al ordenar.` : 'Precio de lista vigente. Los productos sin precio quedan al final al ordenar.', align: 'right', render: p => {
      const v = precioSede[p.id] ?? p.precio_lista
      const visto = levPorProd[p.id]?.find(x => x.precio_observado != null)
      return !(Number(v) > 0) && visto ? <span title="Precio que vio el inventarista; falta aprobarlo" style={{ fontStyle: 'italic', color: 'var(--muted)' }}>≈ {moneda(visto.precio_observado)} (visto)</span> : <>{moneda(v)}{precioSede[p.id] != null && <small style={{ color: 'var(--muted)' }}> propio</small>}</>
    }, valor: p => Number(precioSede[p.id] ?? p.precio_lista) || null },
    { key: 'tipo_producto', label: 'Tipo', anchoMin: 180, render: p => p.tipo_producto ?? <span style={{ color: 'var(--muted)' }}>Sin tipo</span>, valor: p => p.tipo_producto ?? '' },
    { key: 'zona_cuerpo', label: 'Zona del cuerpo', render: p => p.zona_cuerpo ?? <span style={{ color: 'var(--muted)' }}>—</span>, valor: p => p.zona_cuerpo ?? '' },
    { key: 'categoria', label: 'Línea', anchoMin: 130 }, { key: 'marca', label: 'Fabricante (marca)' },
    colCosto({ key: 'comprado', label: 'Comprado', render: p => { const c = comprasDe.get(p.id); return c ? <span style={{ color: 'var(--green)', fontWeight: 600 }}>Sí · {c.notas.length} nota{c.notas.length === 1 ? '' : 's'}</span> : <span style={{ color: 'var(--muted)' }}>No</span> }, valor: p => (comprasDe.get(p.id) ? `Sí` : 'No') }),
    colCosto({ key: 'nota_compra', label: 'Nota de compra', render: p => { const c = comprasDe.get(p.id); return c ? <span title={c.notas.map(n => `${n.ref} · ${n.fecha} · ${n.proveedor} · ${n.cantidad} pzas`).join('\n')}>{c.ultimaRef}{c.notas.length > 1 && <small style={{ color: 'var(--muted)' }}> +{c.notas.length - 1}</small>}<br /><small style={{ color: 'var(--muted)' }}>{c.ultimaFecha}</small></span> : '—' }, valor: p => (comprasDe.get(p.id)?.notas ?? []).map(n => n.ref).join(', ') }),
    colCosto({ key: 'costo_compra', label: 'Costo última compra', align: 'right', render: p => { const v = comprasDe.get(p.id)?.ultimoCosto; return v == null ? '—' : moneda(v) }, valor: p => Number(comprasDe.get(p.id)?.ultimoCosto ?? 0) }),
    colCosto({ key: 'precio_ref', label: 'Precio de compra (referencia)', align: 'right', render: p => { const r = refDe[p.id]; return r ? <span title={`${origenTexto(r.precio_origen)}${r.precio_fecha ? ` · ${fecha(r.precio_fecha)}` : ''}`}>{moneda(r.precio_compra)}</span> : <span style={{ color: 'var(--muted)' }}>Sin precio</span> }, valor: p => Number(refDe[p.id]?.precio_compra ?? 0) }),
    colCosto({ key: 'proveedor', label: 'Proveedor actual', render: p => proveedoresDe[p.id] ?? '—', valor: p => proveedoresDe[p.id] ?? '' }),
    colCosto({ key: 'costo_promedio', label: 'Costo prom.', align: 'right', render: p => moneda(p.costo_promedio), valor: p => Number(p.costo_promedio) }),
    colCosto({ key: 'margen_pct', label: 'Margen', align: 'right', render: p => (p.margen_pct == null ? '—' : `${Math.round(p.margen_pct)} %`), valor: p => Number(p.margen_pct ?? 0) }),
    { key: 'iva_tipo', label: 'IVA', render: p => IVA.find(i => i[0] === p.iva_tipo)?.[1] },
    { key: 'precio_por_sede', label: 'Precio por sede', render: p => (p.precio_por_sede ? 'Sí' : 'No') },
    { key: 'estado', label: 'Estatus', render: p => <StatusBadge estado={p.estado} /> },
    { key: 'acc', label: '', sortable: false, exportar: false, render: p => (
      <div style={{ display: 'flex', gap: 4 }} onClick={e => e.stopPropagation()}>
        <button className="btn o" title="Ver ficha del producto" aria-label="Ver" onClick={() => setFicha(p)}><Eye size={14} /></button>
        {puedeEditar && <button className="btn o" title="Editar" aria-label="Editar" onClick={() => setEdit({ kind: 'producto', fila: p })}><Pencil size={14} /></button>}
        <button className="btn o" title="Historial de precios" aria-label="Historial" onClick={() => setHist({ tipo: 'producto', id: p.id, nombre: p.nombre })}><History size={14} /></button>
        {puedeEditar && <button className="btn o" title="Borrar o dar de baja" aria-label="Borrar" style={{ color: 'var(--danger, #b91c1c)' }} onClick={() => setFicha({ ...p, _borrar: true })}><Trash2 size={14} /></button>}
      </div>) },
  ], verCostos)

  return (
    <div className="pagina">
      <PageHeader titulo={enInv ? 'Consulta de Inventario' : modo === 'productos' ? 'Catálogo de productos' : modo === 'servicios' ? 'Catálogo de servicios' : 'Catálogo y precios'}
        subtitulo={enInv ? `Inventario: productos con piezas ${alcanceVista.replace(/^solo /, '')}. Para pedir piezas a otra sucursal, usa la vista «Por sucursal».`
          : modo === 'productos' ? `Un solo catálogo para todas las sucursales · precio vigente, histórico de precios y existencia ${alcanceVista}`
          : modo === 'servicios' ? 'Servicios · tipos de precio, vigencia, histórico y precio por sucursal' : 'Servicios y productos · tipos de precio, vigencia, histórico y precio por sucursal'}
        acciones={enInv ? puedePiezas && <button className="btn" onClick={() => setAgregar(true)}><Plus size={14} /> Agregar producto</button> : puedeEditar && <>{modo !== 'productos' && <button className="btn" onClick={() => setEdit({ kind: 'servicio', fila: null })}><Plus size={14} /> Nuevo servicio</button>}{modo !== 'servicios' && <button className="btn" onClick={() => setEdit({ kind: 'producto', fila: null })}><Plus size={14} /> Nuevo producto</button>}</>} />
      {modo !== 'productos' && !enInv && <div className="grid-kpis" style={{ marginBottom: 12 }}>
        {modo !== 'productos' && <KPICard title="Servicios activos" value={serv.filas.filter(s => s.estado === 'activo').length} subtitle={`${serv.filas.filter(s => s.estado === 'pausado').length} pausados`} loading={serv.cargando} />}
        {modo !== 'servicios' && <KPICard title="Productos activos" value={prod.filas.filter(p => p.estado !== 'pausado').length} subtitle={`${prod.filas.filter(p => p.estado === 'sin_existencia').length} sin existencia`} color="var(--green)" loading={prod.cargando} />}
        {modo === 'productos' && <KPICard title="Productos sin precio de lista" value={prod.filas.filter(p => p.estado !== 'pausado' && !(Number(p.precio_lista) > 0)).length} subtitle="activos, pendientes de que administración fije precio" color="var(--red)" loading={prod.cargando} />}
        <KPICard title="Precios con vigencia futura" value={programados} color="var(--gold)" loading={hp.cargando} />
        <KPICard title="Último cambio de precios" value={ultimoCambio ? fecha(ultimoCambio) : '—'} loading={hp.cargando} />
      </div>}
      {!enInv && <Tabs value={tab} onChange={setTab} items={[{ id: 'servicios', label: 'Servicios', oculto: modo === 'productos' }, { id: 'productos', label: 'Productos', oculto: modo === 'servicios' }, { id: 'historico', label: 'Histórico de precios' }, { id: 'importar', label: 'Importar lista de precios', oculto: !puedeEditar }]} />}
      {tab === 'productos' && !codigo && <CriteriosProductos inventario={enInv} filas={prod.filas} filtradas={productos} criterios={criterios} onCambio={setCriterios} ctx={ctxCriterios} sedeNombre={sedeActiva?.nombre} alcance={alcanceVista} conProveedor={verCostos} notas={verCostos ? notasCompra : null} onVerNotas={verCostos ? () => setVerNotas(true) : null}
        cifras={enInv ? undefined : cifras} />}
      {verNotas && <CalidadNotasCompra notas={notasCompra} onClose={() => setVerNotas(false)} onElegir={id => { setVerNotas(false); setCriterios({ ...criterios, nota: id, estatus: '' }) }} />}
      {tab === 'servicios' && (
        <div className="toolbar" style={{ margin: '10px 0' }}>
          <select value={filtro.cat} onChange={e => setFiltro(f => ({ ...f, cat: e.target.value }))}><option value="">Categoría: todas</option>{categorias.map(c => <option key={c}>{c}</option>)}</select>
          {tab === 'servicios' && <select value={filtro.tipo} onChange={e => setFiltro(f => ({ ...f, tipo: e.target.value }))}><option value="">Tipo de precio: todos</option>{TIPOS_PRECIO.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}
          {tab === 'servicios' && <label style={{ fontSize: 13 }}><input type="checkbox" checked={!!filtro.sede} onChange={e => setFiltro(f => ({ ...f, sede: e.target.checked ? 'si' : '' }))} /> Solo con precio por sucursal</label>}
          <select value={filtro.estado} onChange={e => setFiltro(f => ({ ...f, estado: e.target.value }))}><option value="activo">Activos</option><option value="pausado">Pausados</option><option value="">Todos</option></select>
        </div>
      )}
      <div className="card" style={{ padding: 0, marginTop: tab === 'servicios' ? 0 : 10 }}>
        {tab === 'servicios' && (<><AvisoError error={serv.error} /><DataTable columnas={colServ} filas={servicios} cargando={serv.cargando} exportarNombre="servicios" vacio={{ title: 'Sin servicios', description: 'Crea el primero con «Nuevo servicio».' }} /></>)}
        {tab === 'productos' && (<><AvisoError error={prod.error ?? (enInv ? inv.error : null)} />
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
            <div style={{ position: 'relative' }}>
              <ScanLine size={15} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--muted)' }} />
              <input autoFocus={enInv} value={entradaCodigo} onChange={e => { setEntradaCodigo(e.target.value); if (codigo) setCodigo('') }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); buscarCodigo(entradaCodigo) } else if (e.key === 'Escape') { setEntradaCodigo(''); setCodigo('') } }}
                placeholder="Nombre, código de barras o SKU" aria-label="Buscar producto por nombre, código de barras o SKU" style={{ paddingLeft: 32, paddingRight: 36, width: 380, maxWidth: '100%' }} />
              <LimpiarBusqueda valor={entradaCodigo || codigo} onLimpiar={() => { setEntradaCodigo(''); setCodigo('') }} />
            </div>
            <button className="btn o" onClick={() => setCamara(v => !v)}><ScanLine size={14} style={{ verticalAlign: -3 }} /> {camara ? 'Cerrar cámara' : 'Escanear con cámara'}</button>
            {codigo && <span style={{ fontSize: 13, background: 'rgba(0,0,0,.06)', borderRadius: 14, padding: '4px 10px' }}>Código: <b>{codigo}</b> <button className="btn o sm" aria-label="Quitar código" onClick={() => setCodigo('')}><X size={12} /></button></span>}
            <div role="group" aria-label="Forma de ver los productos" style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
              {vista !== 'tabla' && vista !== 'sucursales' && <MenuExportar nombre={enInv ? 'inventario' : 'productos'} entidad="productos" criterios={textoCriterios} deshabilitado={!productos.length}
                obtener={() => { const cs = colProd.filter(c => c.exportar !== false && c.label); return { columnas: cs.map(c => c.label), filas: productos.map(p => cs.map(c => (c.valor ? c.valor(p) : p[c.key]))) } }} />}
              {[['tabla', 'Tabla', List], ['mosaico', 'Mosaico', LayoutGrid, 'Mosaico con la foto del producto'], ['inventario', 'Mosaico inventario', Camera, 'Mosaico con la foto que se tomó en el inventario inicial'], ['sucursales', 'Por sucursal', Table2, 'Existencia de cada producto en cada sucursal y su total'], ['qr', 'Códigos', Barcode]].map(([v, l, Ic, t]) => (
                <button key={v} type="button" className={`btn ${vista === v ? '' : 'o'} sm`} aria-pressed={vista === v} title={t ?? `Ver en ${l.toLowerCase()}`} onClick={() => setVista(v)}><Ic size={13} style={{ verticalAlign: -2 }} /> {l}</button>))}
            </div>
          </div>
          {camara && <div className="card" style={{ marginBottom: 10 }}><div style={{ fontSize: 13 }}>Apunta la cámara al código de barras del producto.</div>
            <EscanerCamara onError={m => { toast.error(m); setCamara(false) }} onCodigo={txt => { setCamara(false); buscarCodigo(txt) }} /></div>}
          {ocultos > 0 && <div style={{ margin: '0 12px 10px', padding: '8px 12px', borderRadius: 8, background: '#fffbeb', color: '#92400e', fontSize: 13, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span>Hay {ocultos} producto{ocultos === 1 ? '' : 's'} con «{rapida}», pero los filtros de arriba {ocultos === 1 ? 'lo oculta' : 'los oculta'}n.</span>
            <button type="button" className="btn o sm" onClick={() => setCriterios({ ...CRITERIOS_VACIOS })}>Quitar filtros y verlos</button></div>}
          {sinPiezas > 0 && <div style={{ margin: '0 12px 10px', padding: '8px 12px', borderRadius: 8, background: '#fffbeb', color: '#92400e', fontSize: 13, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span>«{codigo || rapida}» está en el catálogo ({sinPiezas} producto{sinPiezas === 1 ? '' : 's'}), pero sin piezas {alcanceVista.replace(/^solo /, '')}.</span>
            {vista !== 'sucursales' && <button type="button" className="btn o sm" onClick={() => setVista('sucursales')}>Buscar en todas las sucursales</button>}</div>}
          {vista === 'sucursales' && <MatrizSucursales red={red} productos={productos} sedesPropias={sedes} invPropio={inv.filas} cargando={prod.cargando || inv.cargando} criterios={textoCriterios()} onAbrir={p => setFicha(p)} precioDe={precioDe} sedeActivaId={enInv ? sedeActivaId : null} pedir={pedir} setPedir={enInv ? setPedir : undefined} />}
          {vista === 'sucursales' ? null : vista !== 'tabla' ? <>{vista === 'inventario' && <AvisoError error={fotoProd.error ? capt.error : null} />}<VistasProductos vista={vista} productos={productos} fotosInventario={fotosInventario} cargando={prod.cargando || (vista === 'inventario' && cargandoFotos)} precio={ctxCriterios.precio} existencia={ctxCriterios.existencia} alcance={alcance} onAbrir={p => setFicha(p)} /></> : <DataTable buscador={false} columnas={colProd} filas={productos} cargando={prod.cargando} exportarNombre={enInv ? 'inventario' : 'productos'} criterios={textoCriterios()} onFila={p => setFicha(p)}
            vacio={prod.filas.length ? { title: 'Ningún producto cumple los criterios', description: codigo ? `No hay productos con el código ${codigo}.` : rapida ? `Nada coincide con «${rapida}»${aplicados(criterios).length ? ' dentro de los criterios elegidos arriba' : ' entre los productos activos'}.` : 'Quita o cambia algún criterio de arriba (las listas solo ofrecen valores que sí tienen productos).' } : enInv ? { title: 'Sin piezas en inventario', description: `No hay productos con piezas ${alcance.replace(/^solo /, '')}.` } : { title: 'Sin productos', description: 'Crea el primero con «Nuevo producto».' }} />}</>)}
        {tab === 'historico' && (<><AvisoError error={hp.error} /><DataTable cargando={hp.cargando} filas={hp.filas.filter(p => !modo || p.item_tipo === (modo === 'productos' ? 'producto' : 'servicio'))} exportarNombre="historico-precios" vacio={{ title: 'Sin histórico', description: 'Cada cambio de precio queda guardado con quién, cuándo y por qué.' }}
          columnas={[{ key: 'item_nombre', label: 'Concepto' }, { key: 'item_tipo', label: 'Tipo', filtro: true }, { key: 'vigente_desde', label: 'Vigente desde', render: p => fecha(p.vigente_desde) }, { key: 'vigente_hasta', label: 'Vigente hasta', render: p => (p.vigente_hasta ? fecha(p.vigente_hasta) : 'vigente') },
            { key: 'sede_nombre', label: 'Sucursal', render: p => p.sede_nombre ?? 'Todas (lista)', valor: p => p.sede_nombre ?? 'Todas (lista)', filtro: true }, { key: 'tipo_precio', label: 'Tipo de precio', render: p => ETQ_TIPO[p.tipo_precio] },
            { key: 'precio', label: 'Precio', align: 'right', render: p => moneda(p.precio), valor: p => Number(p.precio) }, { key: 'motivo', label: 'Motivo' }, { key: 'creado_por_nombre', label: 'Cambió' }, { key: 'cambiado_en', label: 'Fecha de cambio', render: p => fecha(p.cambiado_en) },
            { key: 'situacion', label: 'Situación', render: p => <StatusBadge estado={p.situacion} variante={p.situacion === 'vigente' ? 'v' : p.situacion === 'programado' ? 'a' : 'n'} />, filtro: true }]} /></>)}
        {tab === 'importar' && <ImportarPrecios servicios={serv.filas} productos={prod.filas} onListo={refrescar} />}
      </div>
      {lineasPedir.length > 0 && <SolicitudTraspaso lineas={lineasPedir} sedes={sedes} sedesRed={red?.sedes} sedeActivaId={sedeActivaId} onLimpiar={() => setPedir({})}
        onListo={() => { setPedir({}); qc.invalidateQueries({ queryKey: [CLAVE_INV] }); toast.success('Solicitud enviada: la autoriza la supervisora o un propietario; sigue su avance en Traspasos'); nav('/traspasos') }} />}
      {edit && <EditorItem tiposProducto={tiposProd.filas} kind={edit.kind} fila={edit.fila} lev={edit.kind === 'producto' ? levPorProd[edit.fila?.id] : null} sedes={sedes} categorias={categorias} onClose={() => setEdit(null)} onListo={() => { refrescar(); setVersionRed(v => v + 1) }} />}
      {agregar && <AgregarProductoInventario onClose={() => setAgregar(false)} onListo={() => { refrescar(); setVersionRed(v => v + 1) }} />}
      {hist && <Historial item={hist} onClose={() => setHist(null)} />}
      {ficha && <FichaProducto producto={ficha} borrarAlAbrir={!!ficha._borrar} onClose={() => setFicha(null)} onEditar={p => { setFicha(null); setEdit({ kind: 'producto', fila: p }) }} onCambio={refrescar} />}
    </div>
  )
}

/**
 * Ventana de edición de UN producto, para abrirla desde otras pantallas (p. ej. Inventario inicial): carga el producto, su levantamiento
 * de sucursal (si es provisional, «Dar de alta en …»), las líneas y los tipos, y muestra el mismo editor del catálogo (datos, talla, color, precio).
 */
export function EditorProducto({ productoId, onClose, onListo }) {
  const { sedes } = useApp()
  const [fila, setFila] = useState(null)
  const [lev, setLev] = useState(null)
  const [error, setError] = useState(null)
  const lineas = useLeer('cat-lineas-prod', 'prp_productos', { sedeCol: false, columnas: 'categoria', limite: 10000 })
  const tipos = useLeer('cat-tipos', 'tipos_producto', { sedeCol: false, columnas: 'id,nombre,activo,orden', orden: [{ columna: 'orden' }, { columna: 'nombre' }], limite: 500 })
  useEffect(() => {
    let vivo = true
    leer('prp_productos', { sedeCol: false, filtros: { id: productoId }, limite: 1 }).then(r => { if (!vivo) return; if (r.error || !r.data?.[0]) setError(textoError(r.error) || 'Producto no encontrado'); else setFila(r.data[0]) })
    rpc('invm_levantamiento', { p_sede: null, p_limite: 2000 }).then(r => vivo && setLev((r.data ?? []).filter(x => x.producto_id === productoId)))
    return () => { vivo = false }
  }, [productoId])
  const categorias = useMemo(() => [...new Set(lineas.filas.map(x => x.categoria).filter(c => c && c !== 'Por clasificar'))].sort((a, b) => a.localeCompare(b, 'es')), [lineas.filas])
  if (error) return <Modal open onClose={onClose} title="Producto"><div className="hint">{error}</div></Modal>
  if (!fila || lev == null) return <Modal open onClose={onClose} title="Producto"><div className="hint">Cargando…</div></Modal>
  return <EditorItem kind="producto" fila={fila} lev={lev} sedes={sedes} categorias={categorias} tiposProducto={tipos.filas} onClose={onClose} onListo={onListo} />
}

function Historial({ item, onClose }) {
  const h = useLeer('hist-item', 'prp_precios_historial', { sedeCol: false, filtros: { item_id: item.id }, orden: { columna: 'vigente_desde', asc: false }, limite: 200 })
  const t = useTablaOrdenable(h.filas, COLS_HIST)
  return (
    <Modal open onClose={onClose} size="wide" title={`Histórico de precios · ${item.nombre}`} footer={<button className="btn o" onClick={onClose}>Cerrar</button>}>
      <AvisoError error={h.error} />
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 6 }}><LimpiarTabla tabla={t.tabla} /></div>
      <table><thead><tr>{COLS_HIST.map(c => <ThCol key={c.key} t={t} k={c.key} className={c.align === 'right' ? 'num' : undefined} />)}</tr></thead>
        <tbody>{t.visibles.map(p => <tr key={p.id}><td>{fecha(p.vigente_desde)}</td><td>{p.vigente_hasta ? fecha(p.vigente_hasta) : <b>vigente</b>}</td><td>{p.sede_nombre ?? 'Todas (lista)'}</td><td>{ETQ_TIPO[p.tipo_precio]}</td><td className="num">{moneda(p.precio)}</td><td>{p.motivo}</td><td>{p.creado_por_nombre}</td><td>{fecha(p.cambiado_en)}</td></tr>)}
          {!h.cargando && !t.visibles.length && <tr><td colSpan={8} className="text-muted">{h.filas.length ? 'Sin resultados con los filtros de columna.' : 'Sin versiones de precio.'}</td></tr>}</tbody></table>
    </Modal>
  )
}

// ── Editor de servicio / producto ────────────────────────────────────────────────────────────────────
// Copia la foto capturada en el celular (bucket de inventario móvil) a la galería del producto como imagen principal.
// Es de cortesía: si algo falla, el alta ya quedó hecha y solo se avisa.
async function copiarFotoALaGaleria(x) {
  try {
    const prod = x.producto_id ?? x.producto?.id
    if (!x.foto_path || !prod) return false
    const org = String(x.foto_path).split('/')[0]
    const ya = await supabase.from('producto_imagenes').select('id').eq('producto_id', prod).limit(1)
    if (ya.data?.length) return false   // ya tiene galería: no se le pisa
    let hecho = 0
    for (const [origen, principal] of [[x.foto_path, true], [x.foto_atras_path, false]]) {
      if (!origen) continue
      const d = await supabase.storage.from(BUCKETS.invMovil).download(origen)
      if (d.error) throw d.error
      const path = `${org}/productos/${prod}/movil-${Date.now()}-${hecho}.jpg`
      const up = await supabase.storage.from(BUCKETS.catalogo).upload(path, d.data, { contentType: d.data.type || 'image/jpeg', upsert: false })
      if (up.error) throw up.error
      const r = await insertar('producto_imagenes', { producto_id: prod, path, orden: hecho, principal })
      if (r.error) { await supabase.storage.from(BUCKETS.catalogo).remove([path]); throw r.error }
      hecho++
    }
    return hecho > 0
  } catch (e) { toast('Dado de alta, pero no se pudo copiar la foto a la galería: súbela en «Imágenes del producto».'); return false }
}

function EditorItem({ kind, fila, lev, sedes, categorias, tiposProducto = [], onClose, onListo }) {
  const esServ = kind === 'servicio'
  const tabla = esServ ? 'servicios' : 'productos'
  const [id, setId] = useState(fila?.id ?? null)
  const [f, setF] = useState(() => fila ? { ...fila, aliasTxt: (fila.alias ?? []).join(', '), ...(esServ ? formularioDeRegla(fila.regla_seguimiento) : {}) } : esServ
    ? { codigo: '', nombre: '', categoria: 'Quiropodia', tipo_precio: 'fijo', duracion_min: 30, iva_tipo: 'exento', requiere_seguimiento: false, requiere_consentimiento: false, admite_videoconsulta: false, admite_domicilio: false, visible_portal: false, estado: 'activo', aliasTxt: '', ...formularioDeRegla(null) }
    : { sku: '', nombre: '', categoria: 'Cuidado en casa', tipo: 'venta', iva_tipo: '16', estado: 'activo', visible_portal: false, maneja_lote: false, maneja_caducidad: false })
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  const [precio, setPrecio] = useState(() => { const visto = lev?.find(x => x.precio_observado != null); return { monto: visto ? String(visto.precio_observado) : '', desde: hoyISO(), motivo: visto ? 'Alta inicial' : 'Ajuste', sede: '' } })   // con levantamiento: precio visto sugerido
  const [guardando, setGuardando] = useState(false)
  const puedePiezas = usePermiso('inventario.autorizar')   // solo Administración cambia piezas por sucursal (563; la base lo vuelve a revisar)
  const [piezasSinGuardar, setPiezasSinGuardar] = useState(false)
  const servCitas = useLeer('servicios-activos', 'prp_servicios', { sedeCol: false, filtros: { estado: 'activo' }, orden: { columna: 'nombre' } }, esServ)
  const precios = useLeer('precios-item', 'precios', { sedeCol: false, filtros: esServ ? { servicio_id: id } : { producto_id: id }, orden: { columna: 'vigente_desde', asc: false }, limite: 200 }, !!id)
  // El precio que vio el inventarista solo se sugiere si es POSTERIOR al precio vigente: si Administración ya fijó el precio después
  // de la captura, el campo queda vacío (antes volvía a ofrecer el precio viejo y parecía que el cambio no se había guardado).
  useEffect(() => {
    if (!lev?.length || !precios.filas.length) return
    const ultimaCaptura = Math.max(...lev.filter(x => x.precio_observado != null).map(x => new Date(x.hora).getTime()))
    const vig = precios.filas.find(p => p.sede_id == null && situacionPrecio(p) === 'vigente')
    if (vig && new Date(vig.created_at).getTime() > ultimaCaptura) setPrecio(p => (p.motivo === 'Alta inicial' ? { ...p, monto: '', motivo: 'Ajuste' } : p))
  }, [precios.filas.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const vigenteLista = precios.filas.find(p => !p.sede_id && situacionPrecio(p) === 'vigente')

  const guardarItem = async () => {
    if (!f.nombre.trim() || !(esServ ? f.codigo.trim() : f.sku.trim())) return toast.error('Código/SKU y nombre son obligatorios')
    const comunes = { nombre: f.nombre.trim(), categoria: f.categoria, iva_tipo: f.iva_tipo, estado: f.estado, visible_portal: !!f.visible_portal, clave_sat: f.clave_sat || null, unidad_sat: f.unidad_sat || null, renglon_edr: f.renglon_edr || null, precio_por_sede: !!f.precio_por_sede }
    const seg = esServ ? reglaDeFormulario(f, fila?.regla_seguimiento) : {}
    if (seg.error) return toast.error(seg.error)
    const datos = esServ ? { ...comunes, codigo: f.codigo.trim(), alias: f.aliasTxt.split(',').map(s => s.trim()).filter(Boolean), tipo_precio: f.tipo_precio, unidad_cobro: f.unidad_cobro || null, duracion_min: Number(f.duracion_min),
        requiere_seguimiento: !!f.requiere_seguimiento, regla_seguimiento: seg.regla, revision_dias_min: f.revision_dias_min ? Number(f.revision_dias_min) : null, revision_dias_max: f.revision_dias_max ? Number(f.revision_dias_max) : null,
        requiere_consentimiento: !!f.requiere_consentimiento, garantia_dias: f.garantia_dias !== '' && f.garantia_dias != null ? Number(f.garantia_dias) : null, admite_videoconsulta: !!f.admite_videoconsulta, admite_domicilio: !!f.admite_domicilio,
        recargo_domicilio: f.recargo_domicilio ? Number(f.recargo_domicilio) : null, descripcion_publica: f.descripcion_publica || null, anticipo_monto_fijo: f.anticipo_monto_fijo !== '' && f.anticipo_monto_fijo != null ? Number(f.anticipo_monto_fijo) : null, es_curacion_incluida: !!f.es_curacion_incluida, valoracion_acreditable: !!f.valoracion_acreditable, admite_caracteristicas: !!f.admite_caracteristicas }
      : { ...comunes, sku: f.sku.trim(), codigo_barras: f.codigo_barras || null, marca: f.marca || null, modelo: f.modelo || null, talla: f.talla || null, color: f.color || null, tipo_producto_id: f.tipo_producto_id || null, presentacion: f.presentacion || null, tipo: f.tipo, maneja_lote: !!f.maneja_lote, maneja_caducidad: !!f.maneja_caducidad }
    setGuardando(true)
    const r = await (id ? actualizar(tabla, id, datos) : insertar(tabla, datos)).catch(e => ({ error: e }))
    setGuardando(false)
    if (r.error) return toast.error(textoError(r.error))
    toast.success(id ? 'Guardado' : 'Creado: ahora define su precio')
    if (piezasSinGuardar) toast('Las piezas por sucursal siguen sin guardar: usa «Guardar piezas».', { icon: '⚠️' })
    if (!id) setId(r.data[0].id)
    onListo()
  }

  async function altaDesdeLevantamiento(x) {
    const monto = Number(precio.monto)
    if (!(monto > 0)) return toast.error('Captura primero el precio de venta (con IVA incluido).')
    if (!f.categoria || f.categoria === 'Por clasificar') return toast.error('Elige la Línea / categoría del producto antes de darlo de alta.')
    setGuardando(true)
    const r = await rpc('invm_alta_producto', { p_captura: x.id, p_precio: monto, p_categoria: f.categoria, p_nombre: f.nombre })
    setGuardando(false)
    if (r.error) return toast.error(textoError(r.error))
    const foto = await copiarFotoALaGaleria(x)
    toast.success(`Dado de alta: ${Number(x.cantidad)} pzas en ${x.sede}` + (foto ? ' · las fotos quedaron en la galería' : '')); onListo(); onClose()
  }
  const guardarPrecio = async (programado) => {
    if (!id) return toast.error('Guarda primero el servicio o producto')
    if (precio.monto === '' || !(Number(precio.monto) >= 0)) return toast.error('Captura el precio (con IVA incluido)')
    const desde = programado ? precio.desde : (precio.desde > hoyISO() ? hoyISO() : precio.desde)
    if (programado && desde <= hoyISO()) return toast.error('Para programar elige una fecha futura')
    const mismos = precios.filas.filter(p => (p.sede_id ?? null) === (precio.sede || null))
    // Ya hay una versión que empieza ese mismo día (p. ej. se cambió el precio hoy y se vuelve a cambiar): se CORRIGE esa versión
    // (precio_corregir_mismo_dia, migración 438) en vez de fallar con «vigencia traslapada». Las versiones pasadas no se tocan.
    const delDia = mismos.find(p => p.vigente_desde === desde)
    if (delDia) {
      const r = await rpc('precio_corregir_mismo_dia', { p_precio_id: delDia.id, p_precio: Number(precio.monto), p_motivo: precio.motivo || 'Corrección del mismo día' })
      if (r.error) return toast.error(textoError(r.error))
      toast.success(r.data?.sin_cambio ? `El precio ya era ${moneda(Number(precio.monto))}` : `Precio corregido: ${moneda(Number(delDia.precio))} → ${moneda(Number(precio.monto))} (desde ${desde.split('-').reverse().join('/')})`)
      setPrecio(p => ({ ...p, monto: '' })); precios.refetch(); onListo()
      return
    }
    const v = nuevaVersionPrecio(mismos, { vigente_desde: desde, precio: precio.monto, sede_id: precio.sede || null, tipo_precio: esServ ? f.tipo_precio : 'fijo', motivo: precio.motivo || 'Ajuste' })
    if (!v.ok) return toast.error(v.error)
    const fila = { item_tipo: esServ ? 'servicio' : 'producto', ...(esServ ? { servicio_id: id } : { producto_id: id }), sede_id: v.nueva.sede_id, vigente_desde: v.nueva.vigente_desde, precio: v.nueva.precio, tipo_precio: v.nueva.tipo_precio, motivo: v.nueva.motivo }
    if (await ejecutar(insertar('precios', fila), programado ? 'Cambio de precio programado' : 'Nueva versión de precio guardada (el anterior queda en el histórico)')) { setPrecio(p => ({ ...p, monto: '' })); precios.refetch(); onListo() }
  }

  return (
    <Modal open onClose={onClose} size="wide" title={`${fila ? 'Editar' : 'Nuevo'} ${esServ ? 'servicio' : 'producto'}${fila ? ` · ${fila.codigo ?? fila.sku}` : ''}`}
      footer={<><button className="btn o" onClick={onClose}>Cerrar</button><button className="btn" disabled={guardando} onClick={guardarItem}>Guardar {esServ ? 'servicio' : 'producto'}</button></>}>
      <div className="grid2" style={{ gap: 16, alignItems: 'start' }}>
        <div>
          <div className="grid2">
            <FormField label={esServ ? 'Código' : 'SKU'} required value={(esServ ? f.codigo : f.sku) ?? ''} disabled={!!fila} onChange={e => set(esServ ? 'codigo' : 'sku', e.target.value)} />
            <FormField label="Categoría" value={f.categoria ?? ''} onChange={e => set('categoria', e.target.value)} list="cat-list" />
            <datalist id="cat-list">{[...new Set([...CATEGORIAS, ...categorias])].map(c => <option key={c} value={c} />)}</datalist>
          </div>
          <FormField label="Nombre canónico" required value={f.nombre} onChange={e => set('nombre', e.target.value)} />
          {esServ ? (<>
            <FormField label="Alias / sinónimos (separados por coma)" value={f.aliasTxt} onChange={e => set('aliasTxt', e.target.value)} />
            <div className="field"><label>Tipo de precio</label><div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 13 }}>{TIPOS_PRECIO.map(([v, l]) => <label key={v}><input type="radio" name="tp" checked={f.tipo_precio === v} onChange={() => set('tipo_precio', v)} /> {l}</label>)}</div></div>
            {f.tipo_precio === 'por_unidad' && <FormField label="Unidad de cobro" value={f.unidad_cobro ?? ''} onChange={e => set('unidad_cobro', e.target.value)} placeholder="por uña" />}
            <div className="grid3">
              <FormField label="Duración (min)" type="number" min="5" value={f.duracion_min} onChange={e => set('duracion_min', e.target.value)} />
              <FormField label="IVA" as="select" value={f.iva_tipo} onChange={e => set('iva_tipo', e.target.value)} options={IVA.map(([value, label]) => ({ value, label }))} />
              <FormField label="Garantía (días)" type="number" min="0" value={f.garantia_dias ?? ''} onChange={e => set('garantia_dias', e.target.value)} />
            </div>
            <label style={{ fontSize: 13 }}><input type="checkbox" checked={!!f.requiere_seguimiento} onChange={e => set('requiere_seguimiento', e.target.checked)} /> Requiere seguimiento</label>
            {f.requiere_seguimiento && <div style={{ marginTop: 6 }}>
              <div className="grid3">
                <FormField label="Citas siguientes al cobrar" type="number" min="0" max={MAX_CITAS} value={f.seg_citas} onChange={e => set('seg_citas', e.target.value)} hint="Caja pide agendarlas. Vacío: no pide" />
                <FormField label="Cada" type="number" min="1" value={f.seg_cada} onChange={e => set('seg_cada', e.target.value)} />
                <FormField label="Periodo" as="select" value={f.seg_unidad} onChange={e => set('seg_unidad', e.target.value)} options={UNIDADES.map(([value, label]) => ({ value, label }))} />
              </div>
              <FormField label="Servicio de esas citas" as="select" placeholder="Este mismo servicio" value={f.seg_servicio} onChange={e => set('seg_servicio', e.target.value)} options={servCitas.filas.filter(s => s.id !== id && !/^ABIERTO-/.test(s.codigo ?? '')).map(s => ({ value: s.id, label: s.nombre }))} />
              <label style={{ fontSize: 13, display: 'block', marginBottom: 8 }}><input type="checkbox" checked={!!f.seg_sin_costo} onChange={e => set('seg_sin_costo', e.target.checked)} /> Esas citas no se cobran (van incluidas en este servicio)</label>
              <FormField label="Revisión (días mín–máx)" value={`${f.revision_dias_min ?? ''}${f.revision_dias_max ? '-' + f.revision_dias_max : ''}`} onChange={e => { const [a, b] = e.target.value.split('-'); set('revision_dias_min', a); set('revision_dias_max', b) }} /></div>}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, fontSize: 13, margin: '8px 0' }}>
              {[['requiere_consentimiento', 'Requiere consentimiento'], ['admite_videoconsulta', 'Admite videoconsulta'], ['admite_domicilio', 'Admite domicilio'], ['visible_portal', 'Visible en el portal'], ['precio_por_sede', 'Precio por sucursal'], ['es_curacion_incluida', 'Curación incluida ($0)'], ['valoracion_acreditable', 'Valoración acreditable'], ['admite_caracteristicas', 'Admite características (producto especial a la medida)']].map(([k, l]) =>
                <label key={k}><input type="checkbox" checked={!!f[k]} onChange={e => set(k, e.target.checked)} /> {l}</label>)}
            </div>
            <div className="grid2"><FormField label="Recargo domicilio" type="number" min="0" value={f.recargo_domicilio ?? ''} onChange={e => set('recargo_domicilio', e.target.value)} /><FormField label="Anticipo fijo (opcional)" type="number" min="0" value={f.anticipo_monto_fijo ?? ''} onChange={e => set('anticipo_monto_fijo', e.target.value)} hint="Si se deja vacío: 30 % del precio" /></div>
            <FormField label="Descripción pública (portal)" as="textarea" rows={2} value={f.descripcion_publica ?? ''} onChange={e => set('descripcion_publica', e.target.value)} />
          </>) : (<>
            <FormField label="Tipo de producto" as="select" value={f.tipo_producto_id ?? ''} onChange={e => set('tipo_producto_id', e.target.value)}
              placeholder={tiposProducto.length ? '— Sin tipo —' : '— Sin tipos dados de alta (Productos › Tipos de producto) —'}
              options={[...tiposProducto.filter(t => t.activo !== false || t.id === f.tipo_producto_id).map(t => ({ value: t.id, label: t.nombre }))]} />
            <div className="grid2"><FormField label="Fabricante (marca)" value={f.marca ?? ''} onChange={e => set('marca', e.target.value)} /><FormField label="Código de barras" value={f.codigo_barras ?? ''} onChange={e => set('codigo_barras', e.target.value)} /></div>
            <div className="grid3"><FormField label="Modelo" value={f.modelo ?? ''} onChange={e => set('modelo', e.target.value)} />
              <ComboCatalogo catalogo={CAT_TALLA} label="Talla" value={f.talla ?? ''} onChange={e => set('talla', e.target.value)} />
              <ComboCatalogo catalogo={CAT_COLOR} label="Color" value={f.color ?? ''} onChange={e => set('color', e.target.value)} /></div>
            <div className="grid3"><FormField label="Tipo" as="select" value={f.tipo} onChange={e => set('tipo', e.target.value)} options={[{ value: 'venta', label: 'Venta' }, { value: 'insumo_clinico', label: 'Insumo clínico' }, { value: 'por_encargo', label: 'Por encargo' }]} />
              <FormField label="IVA" as="select" value={f.iva_tipo} onChange={e => set('iva_tipo', e.target.value)} options={IVA.map(([value, label]) => ({ value, label }))} /><FormField label="Presentación" value={f.presentacion ?? ''} onChange={e => set('presentacion', e.target.value)} /></div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, fontSize: 13 }}>{[['maneja_lote', 'Maneja lote'], ['maneja_caducidad', 'Maneja caducidad'], ['visible_portal', 'Visible en portal'], ['precio_por_sede', 'Precio por sucursal']].map(([k, l]) => <label key={k}><input type="checkbox" checked={!!f[k]} onChange={e => set(k, e.target.checked)} /> {l}</label>)}</div>
          </>)}
          <div className="grid2" style={{ marginTop: 8 }}><FormField label="Clave SAT" value={f.clave_sat ?? ''} onChange={e => set('clave_sat', e.target.value)} hint="Sugerencia a validar con el contador" /><FormField label="Unidad SAT" value={f.unidad_sat ?? ''} onChange={e => set('unidad_sat', e.target.value)} /></div>
          <FormField label="Estatus" as="select" value={f.estado} onChange={e => set('estado', e.target.value)} options={esServ ? [{ value: 'activo', label: 'Activo' }, { value: 'pausado', label: 'Pausado' }] : [{ value: 'activo', label: 'Activo' }, { value: 'sin_existencia', label: 'Sin existencia' }, { value: 'pausado', label: 'Pausado' }]} />
          {!esServ && (
            <div className="card" style={{ marginTop: 12 }}>
              <h4 style={{ marginBottom: 6 }}>Imágenes del producto</h4>
              {!id ? <div className="text-muted" style={{ fontSize: 13 }}>Guarda el producto para agregar su imagen principal y las adicionales.</div>
                : <GaleriaProducto producto={{ id, nombre: f.nombre, imagen_path: fila?.imagen_path }} editable alto={220} onCambio={onListo} />}
            </div>
          )}
        </div>
        <div>
          {!!lev?.length && (
            <div className="card" style={{ marginBottom: 12, borderLeft: '4px solid #F07A1A' }}>
              <h4 style={{ marginBottom: 6 }}>Levantamiento de sucursal · por aprobar</h4>
              {lev.map(x => (
                <div key={x.id} style={{ fontSize: 13, display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', padding: '4px 0' }}>
                  <span><b>{x.sede}</b> · {Number(x.cantidad)} pzas{x.precio_observado != null ? ` × ${moneda(x.precio_observado)} = ${moneda(x.importe)}` : ''} · {x.persona} · {new Date(x.hora).toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                  {fila?.estado === 'provisional' && <button className="btn sm" disabled={guardando} onClick={() => altaDesdeLevantamiento(x)}>Dar de alta en {x.sede}</button>}
                  {x.foto_path && <button className="btn o sm" onClick={async () => { const u = await urlFirmada(BUCKETS.invMovil, x.foto_path, 300); if (u) window.open(u, '_blank', 'noopener') }}>Ver foto</button>}
                  {x.foto_atras_path && <button className="btn o sm" style={{ marginLeft: 6 }} onClick={async () => { const u = await urlFirmada(BUCKETS.invMovil, x.foto_atras_path, 300); if (u) window.open(u, '_blank', 'noopener') }}>Ver foto de atrás</button>}
                </div>))}
              <div className="hint" style={{ fontSize: 12, marginTop: 6 }}>Con «Dar de alta» el producto queda activo con el precio que captures abajo (sugerido: lo que vio el inventarista) y sus piezas entran al inventario de esa sucursal, así ya se puede vender en Caja. Pon antes la <b>Línea/categoría</b> a la izquierda. Después no cambia nada al aprobar el conteo en <Link to="/conteo-inicial">Conteo inicial</Link>.</div>
            </div>)}
          {!esServ && id && puedePiezas && <PiezasPorSucursal productoId={id} provisional={f.estado === 'provisional'} onListo={onListo} onPendiente={setPiezasSinGuardar} />}
          <div className="card" style={{ marginBottom: 12 }}>
            <h4 style={{ marginBottom: 6 }}>Precio (IVA incluido)</h4>
            {!id ? <div className="text-muted" style={{ fontSize: 13 }}>Guarda el {esServ ? 'servicio' : 'producto'} para definir su precio.</div> : (<>
              <div style={{ fontSize: 13, marginBottom: 6 }}>Vigente hoy: <b>{vigenteLista ? moneda(vigenteLista.precio) : 'sin precio'}</b>{vigenteLista ? ` desde ${fecha(vigenteLista.vigente_desde)}` : ''}</div>
              <div className="grid2">
                <FormField label="Nuevo precio" type="number" min="0" step="0.01" value={precio.monto} onChange={e => setPrecio(p => ({ ...p, monto: e.target.value }))} />
                <FormField label="Vigente desde" type="date" value={precio.desde} onChange={e => setPrecio(p => ({ ...p, desde: e.target.value }))} />
              </div>
              <div className="grid2">
                <FormField label="Sucursal" as="select" value={precio.sede} onChange={e => setPrecio(p => ({ ...p, sede: e.target.value }))} placeholder="Todas (lista)" options={sedes.map(s => ({ value: s.id, label: s.nombre }))} />
                <FormField label="Motivo" as="select" value={precio.motivo} onChange={e => setPrecio(p => ({ ...p, motivo: e.target.value }))} options={['Alta inicial', 'Ajuste', 'Promoción', 'Precio por sede', 'Inflación'].map(m => ({ value: m, label: m }))} />
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}><button className="btn" onClick={() => guardarPrecio(false)}>Guardar cambio de precio</button><button className="btn o" onClick={() => guardarPrecio(true)}>Programar cambio futuro</button></div>
              <div className="text-muted" style={{ fontSize: 12, marginTop: 6 }}>Crea un registro nuevo en el histórico; lo ya cobrado o agendado conserva su precio (P-068).</div>
            </>)}
          </div>
          {id && (
            <div className="card">
              <h4 style={{ marginBottom: 6 }}>Versiones y precio por sucursal</h4>
              <table style={{ fontSize: 12.5 }}><thead><tr><th>Sucursal</th><th className="num">Precio</th><th>Vigencia</th><th /></tr></thead>
                <tbody>{precios.filas.map(p => <tr key={p.id}><td>{p.sede_id ? sedes.find(s => s.id === p.sede_id)?.nombre ?? '—' : 'Todas (lista)'}</td><td className="num">{moneda(p.precio)}</td><td>{fecha(p.vigente_desde)} → {p.vigente_hasta ? fecha(p.vigente_hasta) : 'sin fin'}</td><td><StatusBadge estado={situacionPrecio(p)} variante={situacionPrecio(p) === 'vigente' ? 'v' : situacionPrecio(p) === 'programado' ? 'a' : 'n'} /></td></tr>)}
                  {!precios.filas.length && <tr><td colSpan={4} className="text-muted">Sin precios.</td></tr>}</tbody></table>
              <div className="text-muted" style={{ fontSize: 12, marginTop: 4 }}>Las sucursales sin precio propio heredan el de lista.</div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}

// ── Importar lista de precios (CSV pegado) ───────────────────────────────────────────────────────────
function ImportarPrecios({ servicios, productos, onListo }) {
  const [texto, setTexto] = useState('')
  const [filas, setFilas] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const t = useTablaOrdenable(filas, COLS_IMPORT)
  const revisar = async () => {
    const todos = await leer('precios', { sedeCol: false, limite: 10000 })
    const out = texto.split(/\r?\n/).map(l => l.trim()).filter(Boolean).filter(l => !/^codigo|^sku/i.test(l)).map((l, i) => {
      const [cod, monto, desde, motivo] = l.split(/[,;\t]/).map(s => s.trim())
      const s = servicios.find(x => x.codigo === cod), p = productos.find(x => x.sku === cod)
      const item = s ?? p
      if (!item) return { i, cod, error: 'Código no encontrado' }
      const previos = todos.data.filter(x => (s ? x.servicio_id === s.id : x.producto_id === p.id) && !x.sede_id)
      const v = nuevaVersionPrecio(previos, { vigente_desde: desde || hoyISO(), precio: monto, motivo: motivo || 'Ajuste', tipo_precio: s?.tipo_precio ?? 'fijo' })
      return { i, cod, nombre: item.nombre, monto: Number(monto), desde: desde || hoyISO(), motivo: motivo || 'Ajuste', es: s ? 'servicio' : 'producto', id: item.id, error: v.ok ? null : v.error, tipo_precio: s?.tipo_precio ?? 'fijo' }
    })
    setFilas(out)
  }
  const importar = async () => {
    const ok = filas.filter(f => !f.error)
    setOcupado(true)
    let n = 0
    for (const f of ok) {
      const r = await insertar('precios', { item_tipo: f.es, ...(f.es === 'servicio' ? { servicio_id: f.id } : { producto_id: f.id }), vigente_desde: f.desde, precio: f.monto, tipo_precio: f.tipo_precio, motivo: f.motivo })
      if (r.error) toast.error(`${f.cod}: ${textoError(r.error)}`); else n++
    }
    setOcupado(false); toast.success(`${n} precios importados`); setFilas(null); setTexto(''); onListo()
  }
  return (
    <div style={{ padding: 14 }}>
      <div className="text-muted" style={{ fontSize: 12.5, marginBottom: 6 }}>Pega una lista con columnas <code>código o SKU, precio, vigente desde (AAAA-MM-DD, opcional), motivo (opcional)</code>. Cada fila crea una versión nueva de precio de lista; nada se sobrescribe.</div>
      <textarea rows={7} style={{ width: '100%', fontFamily: 'monospace' }} value={texto} onChange={e => { setTexto(e.target.value); setFilas(null) }} placeholder={'SV-001, 420, 2026-11-01, Ajuste anual\nPF-CR-020, 260'} />
      <div style={{ margin: '8px 0', display: 'flex', gap: 8 }}><button className="btn o" disabled={!texto.trim()} onClick={revisar}>Revisar</button>{filas && <button className="btn" disabled={ocupado || !filas.some(f => !f.error)} onClick={importar}>Importar {filas.filter(f => !f.error).length} válidos</button>}</div>
      {filas && <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 6 }}><LimpiarTabla tabla={t.tabla} /></div>}
      {filas && <table><thead><tr>{COLS_IMPORT.map(c => <ThCol key={c.key} t={t} k={c.key} className={c.align === 'right' ? 'num' : undefined} />)}</tr></thead><tbody>{t.visibles.map(f => <tr key={f.i}><td>{f.cod}</td><td>{f.nombre ?? '—'}</td><td className="num">{f.monto != null ? moneda(f.monto) : '—'}</td><td>{f.desde ? fecha(f.desde) : '—'}</td><td>{f.error ? <span className="text-red">{f.error}</span> : <span className="text-green">OK</span>}</td></tr>)}</tbody></table>}
    </div>
  )
}
