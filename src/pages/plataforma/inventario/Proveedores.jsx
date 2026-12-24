// Pantalla 24 · Catálogo de proveedores (comunes a toda la clínica). Grid, mosaico o analítica (tabla dinámica), alta, baja y exportación.
// Con permiso de costos cada proveedor trae sus cifras (prp_proveedores_resumen, migración 397): comprado en 12 meses,
// saldo por pagar y vencido, pagado, última compra y contratos vigentes. La vista elegida vive en la URL (?vista=mosaico|analitica).
// /proveedores/alta abre el alta y /proveedores/analitica la tabla dinámica: son las entradas del menú PROVEEDORES.
import { useMemo, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Plus, Truck, Wallet, AlertTriangle, FileSignature, ShoppingCart } from 'lucide-react'
import { usePermiso } from '../../../lib/permisos'
import { insertar } from '../../../lib/api'
import { telefono, moneda, fecha } from '../../../lib/formato'
import PageHeader from '../../../components/ui/PageHeader'
import KPICard from '../../../components/ui/KPICard'
import DataTable from '../../../components/ui/DataTable'
import Modal from '../../../components/ui/Modal'
import FormField from '../../../components/ui/FormField'
import StatusBadge from '../../../components/ui/StatusBadge'
import EmptyState from '../../../components/ui/EmptyState'
import LogoProveedor from '../../../components/ui/LogoProveedor'
import LogoProveedorCampo, { subirLogo, quitarArchivoLogo } from './LogoProveedorCampo'
import { useApp } from '../../../context/AppContext'
import Analitica from '../../../components/ui/Analitica'
import VistasConmutador from '../../../components/ui/VistasConmutador'
import { useTemasProveedores } from './analiticaProveedores'
import { useProveedores, useLectura, useAccion, msgError, CATEGORIAS_PROVEEDOR, condicionPago, num } from './comun'

export const RFC_RE = /^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$/
const CONDICIONES = [{ value: 'contado', label: 'Contado' }, { value: 'credito', label: 'Crédito' }, { value: 'anticipo', label: 'Anticipo' }]

export default function Proveedores() {
  const nav = useNavigate()
  const [sp, setSp] = useSearchParams()
  const puedeEditar = usePermiso('proveedores.editar')
  const verCifras = usePermiso('inventario.ver_costos') && puedeEditar
  const { proveedores, cargando, error } = useProveedores()
  const res = useLectura('prov-resumen', 'prp_proveedores_resumen', { sedeCol: false, limite: 2000 }, verCifras)
  const { pathname } = useLocation()
  const enAnalitica = pathname.endsWith('/analitica')
  const vista = verCifras && (enAnalitica || sp.get('vista') === 'analitica') ? 'analitica' : sp.get('vista') === 'mosaico' ? 'mosaico' : 'grid'
  const setVista = v => (enAnalitica ? nav(`/proveedores${v === 'grid' ? '' : `?vista=${v}`}`) : setSp(x => { const y = new URLSearchParams(x); if (v === 'grid') y.delete('vista'); else y.set('vista', v); return y }, { replace: true }))
  const nuevo = puedeEditar && pathname.endsWith('/alta')
  const [cat, setCat] = useState('')
  const [est, setEst] = useState('')
  const [q, setQ] = useState('')
  const [ordenM, setOrdenM] = useState('nombre')
  const cifras = useMemo(() => Object.fromEntries(res.filas.map(r => [r.proveedor_id, r])), [res.filas])
  const todos = useMemo(() => proveedores.map(p => ({ ...p, ...(cifras[p.id] ? { r: cifras[p.id] } : {}) })), [proveedores, cifras])
  const filas = useMemo(() => {
    const f = todos.filter(p => (!cat || p.categoria === cat) && (!est || (est === 'activo') === p.activo)
      && (!q || `${p.nombre} ${p.razon_social ?? ''} ${p.rfc ?? ''} ${p.clave} ${p.contacto ?? ''}`.toLowerCase().includes(q.toLowerCase())))
    if (ordenM === 'comprado') return [...f].sort((a, b) => num(b.r?.comprado_12m) - num(a.r?.comprado_12m))
    if (ordenM === 'saldo') return [...f].sort((a, b) => num(b.r?.saldo_pagar) - num(a.r?.saldo_pagar))
    return f
  }, [todos, cat, est, q, ordenM])
  const k = useMemo(() => ({
    total: proveedores.length, activos: proveedores.filter(p => p.activo).length,
    insumos: proveedores.filter(p => ['insumos', 'material_clinico', 'plantillas_ortesis'].includes(p.categoria)).length,
    equipo: proveedores.filter(p => ['mantenimiento_equipo', 'equipo_instrumental'].includes(p.categoria)).length,
    comprado: res.filas.reduce((a, r) => a + num(r.comprado_12m), 0), saldo: res.filas.reduce((a, r) => a + num(r.saldo_pagar), 0),
    vencido: res.filas.reduce((a, r) => a + num(r.saldo_vencido), 0), conVencido: res.filas.filter(r => num(r.saldo_vencido) > 0).length,
    pagado: res.filas.reduce((a, r) => a + num(r.pagado_12m), 0),
    contratosPorVencer: res.filas.reduce((a, r) => a + num(r.contratos_por_vencer), 0),
  }), [proveedores, res.filas])
  const cols = [
    { key: 'logo', label: 'Logo', sortable: false, exportar: false, render: p => <LogoProveedor nombre={p.nombre} ruta={p.logo_path} lado={40} /> },
    { key: 'clave', label: 'Clave' },
    { key: 'nombre', label: 'Proveedor', valor: p => `${p.nombre} · ${p.rfc ?? 'sin RFC'}`, render: p => <><b>{p.nombre}</b><div style={{ fontSize: 11, color: 'var(--muted)' }}>{[p.razon_social, p.rfc ?? 'sin RFC'].filter(Boolean).join(' · ')}</div></> },
    { key: 'categoriaTxt', label: 'Categoría', filtro: true, valor: p => CATEGORIAS_PROVEEDOR[p.categoria] ?? p.categoria },
    { key: 'contacto', label: 'Contacto', valor: p => [p.contacto, p.telefono].filter(Boolean).join(' · '), render: p => (p.contacto || p.telefono ? <>{p.contacto ?? '—'}<div style={{ fontSize: 11, color: 'var(--muted)' }}>{telefono(p.telefono)}</div></> : '—') },
    { key: 'condiciones', label: 'Pago', valor: p => `${p.condiciones_pago}${p.dias_credito ? ` ${p.dias_credito} d` : ''}` },
    ...(verCifras ? [
      { key: 'comprado', label: 'Comprado 12 m', align: 'right', valor: p => num(p.r?.comprado_12m), render: p => moneda(p.r?.comprado_12m ?? 0) },
      { key: 'saldo', label: 'Por pagar', align: 'right', valor: p => num(p.r?.saldo_pagar), render: p => <><b>{moneda(p.r?.saldo_pagar ?? 0)}</b>{num(p.r?.saldo_vencido) > 0 && <div style={{ fontSize: 11, color: 'var(--red)' }}>{moneda(p.r.saldo_vencido)} vencido</div>}</> },
      { key: 'pagado', label: 'Pagado 12 m', align: 'right', valor: p => num(p.r?.pagado_12m), render: p => moneda(p.r?.pagado_12m ?? 0) },
      { key: 'ultima', label: 'Última compra', valor: p => p.r?.ultima_compra ?? '', render: p => (p.r?.ultima_compra ? fecha(p.r.ultima_compra) : '—') },
      { key: 'contratos', label: 'Contratos', align: 'right', valor: p => num(p.r?.contratos), render: p => (num(p.r?.contratos) ? `${p.r.contratos_vigentes} de ${p.r.contratos} vigentes` : '—') },
    ] : []),
    { key: 'estatus', label: 'Estatus', render: p => <StatusBadge estado={p.activo ? 'activo' : 'inactivo'} label={p.estatus} /> },
  ]
  const conmutador = <VistasConmutador vista={vista} onVista={setVista} vistas={verCifras ? undefined : ['grid', 'mosaico']} />
  return (
    <div className="pagina">
      <PageHeader titulo="Proveedores" subtitulo="Catálogo común a toda la clínica. Entra al expediente de cada proveedor: datos, contratos, documentos, compras, cuentas por pagar y pagos."
        acciones={puedeEditar && <button className="btn" onClick={() => nav('/proveedores/alta')}><Plus size={14} /> Nuevo proveedor</button>} />
      <div className="grid-kpis" style={{ marginBottom: 14 }}>
        <KPICard title="Proveedores" value={k.total} icon={Truck} subtitle={`${k.activos} activos · ${k.insumos} de insumos · ${k.equipo} de equipo`} loading={cargando} />
        {verCifras ? <>
          <KPICard title="Comprado (12 meses)" value={moneda(k.comprado)} icon={ShoppingCart} color="var(--accent)" subtitle={`pagado ${moneda(k.pagado)}`} loading={res.cargando} />
          <KPICard title="Saldo por pagar" value={moneda(k.saldo)} icon={Wallet} color="var(--gold)" loading={res.cargando} />
          <KPICard title="Vencido" value={moneda(k.vencido)} icon={AlertTriangle} color="var(--red)" subtitle={`${k.conVencido} proveedor(es)`} loading={res.cargando} />
          <KPICard title="Contratos por vencer (30 días)" value={k.contratosPorVencer} icon={FileSignature} color="var(--gold)" loading={res.cargando} />
        </> : <>
          <KPICard title="Activos" value={k.activos} subtitle={`${k.total - k.activos} inactivo(s)`} color="var(--green)" loading={cargando} />
          <KPICard title="Insumos y material" value={k.insumos} color="var(--accent)" loading={cargando} />
          <KPICard title="Equipo y mantenimiento" value={k.equipo} color="var(--gold)" loading={cargando} />
        </>}
      </div>
      {vista === 'analitica' ? <><div className="toolbar">{conmutador}</div><AnaliticaProveedores proveedores={proveedores} /></> : vista === 'grid' ? (
        <DataTable columnas={cols} filas={filas} cargando={cargando} error={msgError(error)} exportarNombre="proveedores" placeholderBusqueda="Buscar nombre, RFC o contacto…" onFila={p => nav(`/proveedores/${p.id}`)}
          acciones={<>
            <select value={est} onChange={e => setEst(e.target.value)}><option value="">Estatus: todos</option><option value="activo">Activos</option><option value="inactivo">Inactivos</option></select>
            {conmutador}</>}
          vacio={{ title: 'Sin proveedores', description: 'Da de alta a tus proveedores para registrar compras y cuentas por pagar.' }} />
      ) : (
        <>
          <div className="toolbar">
            <input placeholder="Buscar nombre, RFC o contacto…" value={q} onChange={e => setQ(e.target.value)} />
            <select value={cat} onChange={e => setCat(e.target.value)}><option value="">Categoría: todas</option>{Object.entries(CATEGORIAS_PROVEEDOR).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <select value={est} onChange={e => setEst(e.target.value)}><option value="">Estatus: todos</option><option value="activo">Activos</option><option value="inactivo">Inactivos</option></select>
            {verCifras && <select value={ordenM} onChange={e => setOrdenM(e.target.value)}><option value="nombre">Ordenar: nombre</option><option value="comprado">Ordenar: más comprado</option><option value="saldo">Ordenar: mayor saldo</option></select>}
            {conmutador}
          </div>
          {!filas.length ? <EmptyState title="Sin proveedores" description="Ningún proveedor coincide con el filtro." /> : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(280px,1fr))', gap: 12 }}>
              {filas.map(p => <TarjetaProveedor key={p.id} p={p} verCifras={verCifras} onAbrir={tab => nav(`/proveedores/${p.id}${tab ? `?tab=${tab}` : ''}`)} />)}
            </div>)}
        </>)}
      {nuevo && <ModalProveedor onClose={() => nav('/proveedores')} onCreado={id => nav(id ? `/proveedores/${id}` : '/proveedores')} />}
    </div>
  )
}

function AnaliticaProveedores({ proveedores }) {
  return <Analitica temas={useTemasProveedores({ proveedores })} nombre="proveedores" />
}

function TarjetaProveedor({ p, verCifras, onAbrir }) {
  const r = p.r
  const venc = num(r?.saldo_vencido) > 0
  const mini = (etq, val, color, tab) => (
    <button type="button" className="prov-mini" onClick={e => { e.stopPropagation(); onAbrir(tab) }} title={`Ver ${etq.toLowerCase()}`}
      style={{ textAlign: 'left', background: 'var(--bg-soft, #f6f7f9)', border: '1px solid var(--border)', borderRadius: 8, padding: '6px 8px', cursor: 'pointer' }}>
      <div style={{ fontSize: 10.5, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.03em' }}>{etq}</div>
      <div style={{ fontSize: 13.5, fontWeight: 700, color }}>{val}</div>
    </button>)
  return (
    <div className="card" style={{ cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 8, borderTop: venc ? '3px solid var(--red)' : undefined }} onClick={() => onAbrir()}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <LogoProveedor nombre={p.nombre} ruta={p.logo_path} lado={48} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}><b style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.nombre}</b><StatusBadge estado={p.activo ? 'activo' : 'inactivo'} label={p.estatus} /></div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>{p.clave} · {CATEGORIAS_PROVEEDOR[p.categoria] ?? p.categoria} · {p.rfc ?? 'sin RFC'}</div>
        </div>
      </div>
      <div style={{ fontSize: 12.5 }}>{[p.contacto, p.telefono && telefono(p.telefono), p.email].filter(Boolean).join(' · ') || <span style={{ color: 'var(--muted)' }}>Sin datos de contacto</span>}</div>
      <div style={{ fontSize: 12, color: 'var(--muted)' }}>{p.condiciones_pago}{p.dias_credito ? ` · ${p.dias_credito} días de crédito` : ''}{p.dias_entrega ? ` · entrega ${p.dias_entrega}` : ''}</div>
      {verCifras && r && <>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
          {mini('Comprado 12 m', moneda(r.comprado_12m), undefined, 'compras')}
          {mini('Por pagar', moneda(r.saldo_pagar), venc ? 'var(--red)' : undefined, 'cxp')}
          {mini('Pagado 12 m', moneda(r.pagado_12m), 'var(--green)', 'pagos')}
          {mini('Contratos', num(r.contratos) ? `${r.contratos_vigentes}/${r.contratos} vigentes` : 'sin contrato', num(r.contratos_por_vencer) ? 'var(--gold)' : undefined, 'contratos')}
        </div>
        <div style={{ fontSize: 11.5, color: 'var(--muted)', display: 'flex', justifyContent: 'space-between' }}>
          <span>Última compra: {r.ultima_compra ? fecha(r.ultima_compra) : '—'}</span><span>Último pago: {r.ultimo_pago ? fecha(r.ultimo_pago) : '—'}</span>
        </div>
        {venc && <div style={{ fontSize: 12, color: 'var(--red)', fontWeight: 600 }}>{moneda(r.saldo_vencido)} vencido</div>}
      </>}
    </div>)
}

/** Alta (sin id) o edición (con `proveedor`) de los datos generales. */
export function ModalProveedor({ proveedor, onClose, onCreado, onGuardar }) {
  const { correr, ocupado } = useAccion()
  const { organizacion } = useApp()
  const [logo, setLogo] = useState(undefined)   // undefined = sin cambio · null = quitar · Blob = nuevo
  const [f, setF] = useState({
    clave: '', nombre: '', razon_social: '', rfc: '', categoria: 'insumos', es_laboratorio: false, activo: true, telefono: '', email: '', contacto: '',
    condiciones_pago: 'contado', dias_credito: 0, dias_entrega: '', notas: '', whatsapp_grupo: '', whatsapp_contacto: '', anticipo_pct: '', pedidos_tipos: [], ...(proveedor ? Object.fromEntries(Object.entries(proveedor).map(([k, v]) => [k, v ?? (typeof v === 'boolean' ? v : '')])) : {}), ...(proveedor ? { condiciones_pago: condicionPago(proveedor.condiciones_pago) } : {}),
  })
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  const rfc = f.rfc.trim().toUpperCase()
  const err = { nombre: !f.nombre.trim() ? 'Obligatorio' : null, clave: !f.clave.trim() ? 'Obligatoria' : null, rfc: rfc && !RFC_RE.test(rfc) ? 'RFC con formato inválido' : null }
  const guardar = async () => {
    const datos = {
      clave: f.clave.trim().toUpperCase(), nombre: f.nombre.trim(), razon_social: f.razon_social || null, rfc: rfc || null, categoria: f.categoria, es_laboratorio: !!f.es_laboratorio, activo: !!f.activo,
      telefono: f.telefono || null, email: f.email || null, contacto: f.contacto || null, condiciones_pago: f.condiciones_pago || 'contado', dias_credito: Number(f.dias_credito) || 0, dias_entrega: f.dias_entrega || null, notas: f.notas || null,
      whatsapp_grupo: f.whatsapp_grupo || null, whatsapp_contacto: f.whatsapp_contacto || null, anticipo_pct: f.anticipo_pct === '' || f.anticipo_pct == null ? null : Number(f.anticipo_pct), pedidos_tipos: f.pedidos_tipos ?? [],
    }
    // El logo se sube aquí; si el registro no se guarda, se retira el archivo nuevo, y si se guarda, el anterior
    const conLogo = async guardarDatos => {
      if (logo === undefined) return guardarDatos(datos)
      const nueva = logo ? await subirLogo(organizacion.id, logo) : null
      const r = await guardarDatos({ ...datos, logo_path: nueva })
      const guardado = !r?.error && !!r?.data   // sin permiso, la base no marca error: simplemente no devuelve el renglón
      await quitarArchivoLogo(guardado ? proveedor?.logo_path : nueva)
      return r
    }
    if (proveedor) { const ok = await correr(() => conLogo(onGuardar), 'Proveedor actualizado'); if (ok) onClose() } else {
      const r = await correr(() => conLogo(d => insertar('proveedores', d)), 'Proveedor creado'); if (r) onCreado?.(r[0]?.id)
    }
  }
  return (
    <Modal open onClose={onClose} title={proveedor ? 'Editar datos del proveedor' : 'Nuevo proveedor'} size="wide" cerrarAlClicFuera={false}
      footer={<><button className="btn o" onClick={onClose}>Cancelar</button><button className="btn" disabled={ocupado || Object.values(err).some(Boolean)} onClick={guardar}>Guardar</button></>}>
      <LogoProveedorCampo nombre={f.nombre} rutaActual={proveedor?.logo_path} valor={logo} onCambio={setLogo} />
      <div className="grid2">
        <FormField label="Clave" required value={f.clave} onChange={e => set('clave', e.target.value)} error={f.clave !== '' || proveedor ? err.clave : undefined} disabled={!!proveedor} hint="Corta y única (ej. PODO)" />
        <FormField label="Nombre comercial" required value={f.nombre} onChange={e => set('nombre', e.target.value)} />
        <FormField label="Razón social" value={f.razon_social} onChange={e => set('razon_social', e.target.value)} />
        <FormField label="RFC" value={f.rfc} onChange={e => set('rfc', e.target.value.toUpperCase())} error={err.rfc} />
        <FormField label="Categoría" as="select" value={f.categoria} onChange={e => set('categoria', e.target.value)} options={Object.entries(CATEGORIAS_PROVEEDOR).map(([value, label]) => ({ value, label }))} />
        <FormField label="Estatus" as="select" value={f.activo ? '1' : '0'} onChange={e => set('activo', e.target.value === '1')} options={[{ value: '1', label: 'Activo' }, { value: '0', label: 'Inactivo' }]} />
        <FormField label="Teléfono" value={f.telefono} onChange={e => set('telefono', e.target.value)} />
        <FormField label="Correo" type="email" value={f.email} onChange={e => set('email', e.target.value)} />
        <FormField label="Contacto" value={f.contacto} onChange={e => set('contacto', e.target.value)} />
        <FormField label="Condiciones de pago" as="select" value={f.condiciones_pago} onChange={e => set('condiciones_pago', e.target.value)} options={CONDICIONES} />
        <FormField label="Días de crédito" type="number" min="0" value={f.dias_credito} onChange={e => set('dias_credito', e.target.value)} />
        <FormField label="Tiempo de entrega" value={f.dias_entrega} onChange={e => set('dias_entrega', e.target.value)} placeholder="2-3 días hábiles" />
      </div>
      <div className="grid2">
        <FormField label="Grupo de WhatsApp para pedidos especiales" value={f.whatsapp_grupo} onChange={e => set('whatsapp_grupo', e.target.value)} placeholder="Nombre del grupo donde está el proveedor" hint="Ahí se copia la petición del pedido (simulado hoy)" />
        <FormField label="Contacto de WhatsApp (teléfono)" value={f.whatsapp_contacto} onChange={e => set('whatsapp_contacto', e.target.value)} />
        <FormField label="Anticipo % en pedidos especiales" type="number" min="0" max="100" value={f.anticipo_pct} onChange={e => set('anticipo_pct', e.target.value)} placeholder="vacío = el de la clínica (50)" />
        <FormField label="Tipos de pedido que surte" hint="Vacío = cualquiera"><div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 13 }}>{[['zapato', 'Zapatos'], ['plantilla', 'Plantillas'], ['aditamento', 'Aditamentos'], ['otro', 'Otros']].map(([v, l]) => <label key={v}><input type="checkbox" checked={(f.pedidos_tipos ?? []).includes(v)} onChange={e => set('pedidos_tipos', e.target.checked ? [...(f.pedidos_tipos ?? []), v] : (f.pedidos_tipos ?? []).filter(x => x !== v))} /> {l}</label>)}</div></FormField>
      </div>
      <label style={{ fontSize: 13, display: 'flex', gap: 6, margin: '4px 0 8px' }}><input type="checkbox" checked={!!f.es_laboratorio} onChange={e => set('es_laboratorio', e.target.checked)} /> Es laboratorio externo de plantillas ortopédicas</label>
      <FormField label="Notas" as="textarea" value={f.notas} onChange={e => set('notas', e.target.value)} />
    </Modal>
  )
}
