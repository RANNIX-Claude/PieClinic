// 44 · Usuarios y roles. Clon de IRP Usuarios.jsx adaptado: alta por invitación de un solo uso (P-119), permisos por sede,
// parámetros de seguridad visibles y matriz de capacidades (solo lectura). Migración 056.
// SUPERADMINISTRADOR (rannix_staff): además da de alta usuarios DIRECTO (con contraseña, sin correo ni invitación), edita sus datos
// personales y puede eliminarlos (función de servidor usuarios-admin, acciones crear / editar_datos / eliminar). Migración 480 deja el rastro.
import { useState } from 'react'
import toast from 'react-hot-toast'
import { useQueryClient } from '@tanstack/react-query'
import { UserPlus, UserCheck, ShieldCheck, Copy, Mail, Trash2, Wand2 } from 'lucide-react'
import { useApp } from '../../../context/AppContext'
import { usePermiso, esSuperadmin, CAPACIDADES, ROLES, ROLES_ASIGNABLES, FUNCIONES, CAPS_SUPERVISOR } from '../../../lib/permisos'
import { leer, rpc } from '../../../lib/api'
import { fechaHora, fecha } from '../../../lib/formato'
import PageHeader from '../../../components/ui/PageHeader'
import Tabs from '../../../components/ui/Tabs'
import DataTable from '../../../components/ui/DataTable'
import Modal from '../../../components/ui/Modal'
import FormField from '../../../components/ui/FormField'
import StatusBadge from '../../../components/ui/StatusBadge'
import { useConfirmacion } from '../../../components/ui/ConfirmDialog'
import { useDatos, errMsg, invocar, EstadoConsulta } from './comun'

const FORM_VACIO = { email: '', nombre: '', apellidos: '', telefono: '', clave: '', rol: 'operario', sedes: [], funciones: [] }
/** Contraseña temporal legible (sin 0/O/1/l/I). */
const generarClave = () => { const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; const v = crypto.getRandomValues(new Uint32Array(12)); return Array.from(v, n => a[n % a.length]).join('') }
const ROL_COLOR = { administrador: 'm', podologo: 'b', operario: 'v', encargado: 'v', inventarista: 'a' }
const ROLES_INVITABLES = [...ROLES_ASIGNABLES, 'inventarista']   // «inventarista» = solo cuenta inventario en UNA sucursal (app /inv/)

function SedeUnica({ sedes, valor, onChange }) {
  return <FormField label="Sucursal que va a contar" required as="select" value={valor[0] ?? ''} onChange={e => onChange(e.target.value ? [e.target.value] : [])} options={[{ value: '', label: 'Elige una sucursal…' }, ...sedes.map(s => ({ value: s.id, label: s.nombre }))]} />
}
const SelSedes = ({ rol, ...p }) => (rol === 'inventarista' ? <SedeUnica {...p} /> : <SelectorSedes {...p} />)

function SelectorSedes({ sedes, valor, onChange }) {
  const todas = valor.length === 0
  return (
    <div className="field">
      <label>Sedes con acceso</label>
      <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-start', textAlign: 'left', gap: 8, fontSize: 13, fontWeight: 400 }}><input type="checkbox" style={{ width: 18, height: 18, flex: 'none', margin: 0 }} checked={todas} onChange={() => onChange([])} /> Todas las sedes de la clínica</label>
      {!todas || sedes.length ? sedes.map(s => (
        <label key={s.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-start', textAlign: 'left', gap: 8, fontSize: 13, fontWeight: 400, marginLeft: 16 }}>
          <input type="checkbox" style={{ width: 18, height: 18, flex: 'none', margin: 0 }} checked={valor.includes(s.id)} onChange={e => onChange(e.target.checked ? [...valor, s.id] : valor.filter(x => x !== s.id))} /> {s.nombre}
        </label>
      )) : null}
      <span className="hint">Sin ninguna marcada = todas las sedes. Marca una o varias para restringir.</span>
    </div>
  )
}

export default function Usuarios() {
  const { sedes, organizacion, perfil } = useApp()
  const puedeGestionar = usePermiso('usuarios.gestionar')
  const qc = useQueryClient()
  const { confirmar, dialogo } = useConfirmacion()
  const [tab, setTab] = useState('usuarios')
  const [modal, setModal] = useState(null) // 'invitar' | 'crear' | { editar: perfil }
  const [form, setForm] = useState(FORM_VACIO)
  const [creado, setCreado] = useState(null)   // { email, clave } tras el alta directa: se muestra una sola vez
  const superadmin = esSuperadmin()
  const [ocupado, setOcupado] = useState(false)
  const [enlace, setEnlace] = useState(null)

  const perfiles = useDatos(['usr-perfiles'], () => leer('perfiles', { sedeCol: false, orden: { columna: 'nombre' }, limite: 500 }))
  const invitaciones = useDatos(['usr-invitaciones'], () => leer('prp_invitaciones', { sedeCol: false, orden: { columna: 'created_at', asc: false }, limite: 200 }))
  const refrescar = () => { qc.invalidateQueries({ queryKey: ['usr-perfiles'] }); qc.invalidateQueries({ queryKey: ['usr-invitaciones'] }) }
  const nombreSedes = ids => (!ids?.length ? 'Todas' : ids.map(i => sedes.find(s => s.id === i)?.nombre ?? '—').join(', '))

  async function accion(accion, datos, exito) {
    setOcupado(true)
    const r = await invocar('usuarios-admin', { accion, ...datos })
    setOcupado(false)
    if (r.error) { toast.error(r.error, { duration: 6000 }); return null }
    toast.success(exito); refrescar(); return r.data
  }

  async function invitar() {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email)) return toast.error('Correo inválido')
    if (form.rol === 'inventarista' && form.sedes.length !== 1) return toast.error('El inventarista necesita exactamente una sucursal.')
    const d = await accion('invitar', { email: form.email.trim().toLowerCase(), nombre: form.nombre.trim() || null, rol: form.rol, sedes: form.sedes }, 'Invitación creada')
    if (d) { setEnlace(d.enlace ?? null); if (!d.enlace) { setModal(null) } setForm(FORM_VACIO) }
  }
  async function crearDirecto() {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) return toast.error('Correo inválido')
    if (!form.nombre.trim()) return toast.error('Falta el nombre')
    if (form.rol === 'inventarista' && form.sedes.length !== 1) return toast.error('El inventarista necesita exactamente una sucursal.')
    if (form.clave && form.clave.length < 6) return toast.error('La contraseña debe tener al menos 6 caracteres')
    const d = await accion('crear', { email: form.email.trim().toLowerCase(), nombre: form.nombre.trim(), apellidos: form.apellidos.trim() || null, telefono: form.telefono.trim() || null, rol: form.rol, sedes: form.sedes, funciones: form.funciones ?? [], clave: form.clave || undefined }, 'Usuario creado')
    if (d) { setCreado({ email: d.email, nombre: d.nombre, clave: d.clave ?? form.clave }); setForm(FORM_VACIO) }
  }
  async function guardarDatos(p) {
    const d = await accion('editar_datos', { usuario_id: p.id, nombre: form.nombre, apellidos: form.apellidos ?? '', telefono: form.telefono ?? '', cedula: form.cedula ?? '', email: form.email }, 'Datos actualizados')
    if (d) setModal({ editar: { ...p, ...d } })
  }
  async function eliminar(p) {
    if (!(await confirmar({ titulo: 'Eliminar usuario', mensaje: `Se borrará la cuenta de ${p.nombre} (${p.email}) y ya no podrá entrar. Si ya tiene historial (ventas, bitácora…) la base no lo permitirá y habrá que desactivarlo. Esto no se puede deshacer.`, peligro: true, textoConfirmar: 'Eliminar para siempre' }))) return
    await accion('eliminar', { usuario_id: p.id }, 'Usuario eliminado')
  }
  async function cambiar(p) {
    const d = await accion('cambiar_rol', { usuario_id: p.id, rol: form.rol }, 'Rol actualizado')
    const s = await accion('cambiar_sedes', { usuario_id: p.id, sedes: form.sedes }, 'Sedes actualizadas')
    const f = await accion('cambiar_funciones', { usuario_id: p.id, funciones: form.funciones ?? [] }, 'Funciones actualizadas')
    if (d || s || f) setModal(null)
  }
  async function cambiarClave(p) {
    const clave = form.clave ?? ''
    if (clave.length < 6) return toast.error('La contraseña debe tener al menos 6 caracteres')
    if (clave !== form.clave2) return toast.error('Las dos contraseñas no coinciden')
    if (!(await confirmar({ titulo: 'Cambiar contraseña', mensaje: `Se cambiará la contraseña de ${p.nombre} (${p.email}). Pásasela por un medio seguro.`, textoConfirmar: 'Cambiar contraseña' }))) return
    const d = await accion('restablecer_clave', { usuario_id: p.id, clave }, 'Contraseña cambiada')
    if (d) setForm(f => ({ ...f, clave: '', clave2: '' }))
  }
  async function alternar(p) {
    const des = p.activo
    if (!(await confirmar({ titulo: des ? 'Desactivar usuario' : 'Activar usuario', mensaje: des ? `${p.nombre} dejará de poder entrar. Su historial se conserva.` : `${p.nombre} podrá volver a entrar.`, peligro: des, textoConfirmar: des ? 'Desactivar' : 'Activar' }))) return
    await accion(des ? 'desactivar' : 'activar', { usuario_id: p.id }, des ? 'Usuario desactivado' : 'Usuario activado')
  }
  async function revocar(i) {
    const r = await rpc('invitacion_revocar', { p_invitacion: i.id })
    r.error ? toast.error(errMsg(r.error)) : (toast.success('Invitación revocada'), refrescar())
  }

  const seg = organizacion?.parametros?.seguridad ?? {}
  const caps = Object.entries(CAPACIDADES)

  return (
    <div className="pagina">
      <PageHeader titulo="Usuarios y roles" subtitulo={superadmin ? 'Crea usuarios directo (con contraseña, sin correo) o por invitación; edita sus datos, rol, sedes y funciones; desactiva o elimina. Una cuenta pertenece a una sola clínica.' : 'Alta por invitación de un solo uso: la persona crea su propia contraseña. Una cuenta pertenece a una sola clínica.'}
        acciones={<>
          {superadmin && <button className="btn" disabled={!puedeGestionar} onClick={() => { setForm({ ...FORM_VACIO, clave: generarClave() }); setCreado(null); setModal('crear') }}><UserCheck size={14} style={{ verticalAlign: -2 }} /> Crear usuario</button>}
          <button className={superadmin ? 'btn o' : 'btn'} disabled={!puedeGestionar} onClick={() => { setForm(FORM_VACIO); setEnlace(null); setModal('invitar') }}><UserPlus size={14} style={{ verticalAlign: -2 }} /> Invitar por enlace</button>
        </>} />
      <Tabs value={tab} onChange={setTab} items={[
        { id: 'usuarios', label: 'Usuarios', badge: perfiles.data?.data?.length },
        { id: 'invitaciones', label: 'Invitaciones', badge: (invitaciones.data?.data ?? []).filter(i => i.estado === 'pendiente').length || undefined },
        { id: 'seguridad', label: 'Seguridad' }, { id: 'matriz', label: 'Matriz de capacidades' }]} />

      <div style={{ marginTop: 12 }}>
        {tab === 'usuarios' && (<>
          <EstadoConsulta q={perfiles} />
          {!perfiles.isLoading && !perfiles.isError && (
            <DataTable exportarNombre="usuarios" placeholderBusqueda="Buscar nombre o correo…" filas={perfiles.data?.data ?? []}
              vacio={{ title: 'Sin usuarios', description: 'Invita al primer usuario.' }}
              columnas={[
                { key: 'nombre', label: 'Nombre', valor: p => `${p.nombre} ${p.apellidos ?? ''}`.trim() },
                { key: 'email', label: 'Correo' },
                { key: 'rol', label: 'Rol', filtro: true, valor: p => ROLES[p.rol] ?? p.rol, render: p => <span className={`bd ${ROL_COLOR[p.rol] ?? 'n'}`}>{ROLES[p.rol] ?? p.rol}</span> },
                { key: 'sedes', label: 'Sedes', valor: p => nombreSedes(p.sedes) },
                { key: 'activo', label: 'Estado', filtro: true, valor: p => (p.activo ? 'Activo' : 'Inactivo'), render: p => <StatusBadge estado={p.activo ? 'activo' : 'inactivo'} /> },
                { key: 'ultimo_acceso', label: 'Último acceso', valor: p => p.ultimo_acceso, render: p => (p.ultimo_acceso ? fechaHora(p.ultimo_acceso) : 'Nunca') },
                { key: 'created_at', label: 'Alta', valor: p => p.created_at, render: p => fecha(p.created_at) },
                { key: 'acc', label: '', sortable: false, exportar: false, render: p => (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button className="btn o sm" disabled={!puedeGestionar} onClick={() => { setForm({ email: p.email ?? '', nombre: p.nombre ?? '', apellidos: p.apellidos ?? '', telefono: p.telefono ?? '', cedula: p.cedula ?? '', rol: p.rol, sedes: p.sedes ?? [], funciones: p.funciones ?? [] }); setModal({ editar: p }) }}>Editar</button>
                    {p.id !== perfil?.id && <button className={`btn sm ${p.activo ? 'red' : 'o'}`} disabled={!puedeGestionar || ocupado} onClick={() => alternar(p)}>{p.activo ? 'Desactivar' : 'Activar'}</button>}
                    {superadmin && p.id !== perfil?.id && <button className="btn red sm" title="Eliminar usuario" disabled={!puedeGestionar || ocupado} onClick={() => eliminar(p)}><Trash2 size={12} style={{ verticalAlign: -2 }} /></button>}
                  </div>) },
              ]} />
          )}
        </>)}

        {tab === 'invitaciones' && (<>
          <EstadoConsulta q={invitaciones} />
          {!invitaciones.isLoading && !invitaciones.isError && (
            <DataTable exportarNombre="invitaciones" filas={invitaciones.data?.data ?? []} vacio={{ title: 'Sin invitaciones', description: 'Las invitaciones pendientes y aceptadas aparecen aquí.', icon: Mail }}
              columnas={[
                { key: 'email', label: 'Correo' }, { key: 'nombre', label: 'Nombre' },
                { key: 'rol', label: 'Rol', filtro: true, valor: i => ROLES[i.rol] ?? i.rol },
                { key: 'sedes', label: 'Sedes', valor: i => nombreSedes(i.sedes) },
                { key: 'estado', label: 'Estado', filtro: true, render: i => <StatusBadge estado={i.estado === 'pendiente' ? 'pendiente' : i.estado === 'aceptada' ? 'ok' : i.estado === 'revocada' ? 'cancelada' : 'vencida'} label={i.estado} /> },
                { key: 'expira_en', label: 'Vence', valor: i => i.expira_en, render: i => fecha(i.expira_en) },
                { key: 'acc', label: '', sortable: false, exportar: false, render: i => i.estado === 'pendiente' || i.estado === 'expirada' ? (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button className="btn o sm" disabled={!puedeGestionar || ocupado} onClick={async () => { const d = await accion('reenviar', { invitacion_id: i.id, email: i.email }, 'Invitación reenviada'); if (d?.enlace) { setEnlace(d.enlace); setModal('invitar') } }}>Reenviar</button>
                    {i.estado === 'pendiente' && <button className="btn red sm" disabled={!puedeGestionar} onClick={() => revocar(i)}>Revocar</button>}
                  </div>) : null },
              ]} />
          )}
        </>)}

        {tab === 'seguridad' && (
          <div className="card">
            <h3 style={{ marginTop: 0 }}><ShieldCheck size={16} style={{ verticalAlign: -3 }} /> Parámetros de seguridad</h3>
            <div style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 8 }}>Valores de la clínica (se cambian en Configuración → Parámetros). La aplicación los aplica en el inicio de sesión.</div>
            <div className="grid2">
              {[
                ['Sesión', `${seg.sesion_min ?? 60} min de inactividad`],
                ['Intentos fallidos antes del bloqueo', seg.intentos_fallidos_max ?? 3],
                ['Tiempo de bloqueo', `${seg.bloqueo_min ?? 15} min`],
                ['Verificación en dos pasos (administradores)', seg.dos_fa_administradores === false ? 'No exigida' : 'Exigida'],
                ['Inicio de sesión con Google', seg.login_google ? 'Habilitado' : 'Deshabilitado'],
              ].map(([k, v]) => <div key={k} className="field"><label>{k}</label><div style={{ fontWeight: 600 }}>{v}</div></div>)}
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>Los parámetros se guardan en la clínica; el bloqueo por intentos y el 2FA dependen de la configuración de autenticación del proyecto (pendiente de confirmar contra Supabase real).</div>
          </div>
        )}

        {tab === 'matriz' && (
          <div className="card" style={{ padding: 0 }}>
            <div style={{ padding: '10px 14px', fontSize: 12.5, color: 'var(--muted)' }}>Solo lectura. La autoridad real es el RLS de la base; esta matriz es la que usa la interfaz (MATRIZ_ROLES.md).</div>
            <div className="tabla-wrap">
              <table>
                <thead><tr><th>Capacidad</th>{ROLES_ASIGNABLES.map(r => <th key={r} style={{ textAlign: 'center' }}>{ROLES[r]}</th>)}<th style={{ textAlign: 'center' }}>Escritura</th></tr></thead>
                <tbody>{caps.filter(([k]) => k !== 'rannix.panel').map(([k, c]) => (
                  <tr key={k}><td><code>{k}</code></td>{ROLES_ASIGNABLES.map(r => <td key={r} style={{ textAlign: 'center' }}>{(r === 'supervisor' ? CAPS_SUPERVISOR.has(k) : c.roles.includes(r)) ? '✓' : '—'}</td>)}<td style={{ textAlign: 'center' }}>{c.escritura ? 'Sí' : 'No'}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      <Modal open={modal === 'crear'} onClose={() => { setModal(null); setCreado(null) }} title={creado ? 'Usuario creado' : 'Crear usuario'} size="sm"
        footer={creado ? <button className="btn" onClick={() => { setModal(null); setCreado(null) }}>Listo</button> : <><button className="btn o" onClick={() => setModal(null)}>Cancelar</button><button className="btn" disabled={ocupado} onClick={crearDirecto}>{ocupado ? 'Creando…' : 'Crear usuario'}</button></>}>
        {creado ? (
          <div>
            <p style={{ fontSize: 13 }}><b>{creado.nombre}</b> ya puede entrar. Pásale estos datos por un medio seguro: la contraseña <b>no se vuelve a mostrar</b>.</p>
            <div className="card" style={{ padding: 10, fontSize: 13, lineHeight: 1.7 }}>
              Correo: <b>{creado.email}</b><br />Contraseña: <b style={{ fontFamily: 'monospace', fontSize: 15 }}>{creado.clave}</b>
            </div>
            <button className="btn o sm" style={{ marginTop: 8 }} onClick={() => { navigator.clipboard?.writeText(`Correo: ${creado.email}\nContraseña: ${creado.clave}`); toast.success('Datos copiados') }}><Copy size={12} style={{ verticalAlign: -2 }} /> Copiar datos de acceso</button>
          </div>
        ) : (
          <>
            <FormField label="Nombre" required value={form.nombre} onChange={e => setForm({ ...form, nombre: e.target.value })} />
            <FormField label="Apellidos" value={form.apellidos} onChange={e => setForm({ ...form, apellidos: e.target.value })} />
            <FormField label="Correo (será su usuario)" required type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} />
            <FormField label="Teléfono" value={form.telefono} onChange={e => setForm({ ...form, telefono: e.target.value })} />
            <FormField label="Rol" as="select" value={form.rol} onChange={e => setForm({ ...form, rol: e.target.value })} options={ROLES_INVITABLES.map(r => ({ value: r, label: ROLES[r] }))} />
            <SelSedes rol={form.rol} sedes={sedes ?? []} valor={form.sedes} onChange={s => setForm({ ...form, sedes: s })} />
            <div className="field">
              <label>Funciones habilitadas</label>
              {Object.entries(FUNCIONES).map(([k, etiqueta]) => (
                <label key={k} style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-start', textAlign: 'left', gap: 8, fontSize: 13, fontWeight: 400 }}>
                  <input type="checkbox" style={{ width: 18, height: 18, flex: 'none', margin: 0 }} checked={(form.funciones ?? []).includes(k)}
                    onChange={e => setForm({ ...form, funciones: e.target.checked ? [...(form.funciones ?? []), k] : (form.funciones ?? []).filter(x => x !== k) })} /> {etiqueta}
                </label>
              ))}
            </div>
            <div className="field">
              <label>Contraseña inicial</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input style={{ flex: 1, fontFamily: 'monospace' }} value={form.clave} onChange={e => setForm({ ...form, clave: e.target.value })} autoComplete="off" />
                <button type="button" className="btn o sm" onClick={() => setForm({ ...form, clave: generarClave() })}><Wand2 size={12} style={{ verticalAlign: -2 }} /> Generar</button>
              </div>
              <span className="hint">Mínimo 6 caracteres. Si la dejas vacía se genera una. No se envía por correo: se te muestra al crear.</span>
            </div>
          </>
        )}
      </Modal>

      <Modal open={modal === 'invitar'} onClose={() => setModal(null)} title="Invitar usuario" size="sm"
        footer={enlace ? <button className="btn" onClick={() => setModal(null)}>Listo</button> : <><button className="btn o" onClick={() => setModal(null)}>Cancelar</button><button className="btn" disabled={ocupado} onClick={invitar}>{ocupado ? 'Enviando…' : 'Crear invitación'}</button></>}>
        {enlace ? (
          <div>
            <p style={{ fontSize: 13 }}>Invitación lista. Comparte este enlace con la persona (se muestra una sola vez y vence en 7 días):</p>
            <div className="card" style={{ padding: 8, wordBreak: 'break-all', fontSize: 12 }}>{enlace}</div>
            <button className="btn o sm" style={{ marginTop: 8 }} onClick={() => { navigator.clipboard?.writeText(enlace); toast.success('Enlace copiado') }}><Copy size={12} style={{ verticalAlign: -2 }} /> Copiar enlace</button>
          </div>
        ) : (
          <>
            <FormField label="Correo" required value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} type="email" />
            <FormField label="Nombre (opcional)" value={form.nombre} onChange={e => setForm({ ...form, nombre: e.target.value })} />
            <FormField label="Rol" as="select" value={form.rol} onChange={e => setForm({ ...form, rol: e.target.value })} options={ROLES_INVITABLES.map(r => ({ value: r, label: ROLES[r] }))} />
            <SelSedes rol={form.rol} sedes={sedes ?? []} valor={form.sedes} onChange={s => setForm({ ...form, sedes: s })} />
          </>
        )}
      </Modal>

      <Modal open={!!modal?.editar} onClose={() => setModal(null)} title={`Editar · ${modal?.editar?.nombre ?? ''}`} size="sm"
        footer={<><button className="btn o" onClick={() => setModal(null)}>Cancelar</button><button className="btn" disabled={ocupado} onClick={() => cambiar(modal.editar)}>Guardar</button></>}>
        {superadmin && (
          <div className="field" style={{ borderBottom: '1px solid var(--border)', paddingBottom: 12 }}>
            <label>Datos personales</label>
            <FormField label="Nombre" required value={form.nombre ?? ''} onChange={e => setForm({ ...form, nombre: e.target.value })} />
            <FormField label="Apellidos" value={form.apellidos ?? ''} onChange={e => setForm({ ...form, apellidos: e.target.value })} />
            <FormField label="Correo (usuario de acceso)" type="email" value={form.email ?? ''} onChange={e => setForm({ ...form, email: e.target.value })} />
            <FormField label="Teléfono" value={form.telefono ?? ''} onChange={e => setForm({ ...form, telefono: e.target.value })} />
            <FormField label="Cédula profesional" value={form.cedula ?? ''} onChange={e => setForm({ ...form, cedula: e.target.value })} />
            <button type="button" className="btn o" disabled={ocupado} onClick={() => guardarDatos(modal.editar)}>Guardar datos personales</button>
          </div>
        )}
        <FormField label="Rol" as="select" value={form.rol} onChange={e => setForm({ ...form, rol: e.target.value })} options={ROLES_INVITABLES.map(r => ({ value: r, label: ROLES[r] }))} />
        <SelSedes rol={form.rol} sedes={sedes ?? []} valor={form.sedes} onChange={s => setForm({ ...form, sedes: s })} />
        <div className="field">
          <label>Funciones habilitadas</label>
          {Object.entries(FUNCIONES).map(([k, etiqueta]) => (
            <label key={k} style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-start', textAlign: 'left', gap: 8, fontSize: 13, fontWeight: 400 }}>
              <input type="checkbox" style={{ width: 18, height: 18, flex: 'none', margin: 0 }} checked={(form.funciones ?? []).includes(k)}
                onChange={e => setForm({ ...form, funciones: e.target.checked ? [...(form.funciones ?? []), k] : (form.funciones ?? []).filter(x => x !== k) })} /> {etiqueta}
            </label>
          ))}
          <span className="hint">Además de su rol. Quien cobra se firma con su PIN personal.</span>
        </div>
        <div className="field" style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
          <label>Cambiar contraseña</label>
          <input type="password" autoComplete="new-password" placeholder="Nueva contraseña (mínimo 6)" value={form.clave ?? ''} onChange={e => setForm({ ...form, clave: e.target.value })} style={{ marginBottom: 8 }} />
          <input type="password" autoComplete="new-password" placeholder="Repite la nueva contraseña" value={form.clave2 ?? ''} onChange={e => setForm({ ...form, clave2: e.target.value })} style={{ marginBottom: 8 }} />
          <button type="button" className="btn o" disabled={ocupado || !(form.clave ?? '')} onClick={() => cambiarClave(modal.editar)}>Cambiar contraseña</button>
          <span className="hint">Sirve para cuentas con correo que no recibe mensajes (como las de prueba). No se muestra ni se guarda en la bitácora.</span>
        </div>
        <div style={{ fontSize: 12, color: 'var(--muted)' }}>El cambio de rol y de sedes queda en la bitácora. Un administrador no puede quitarse a sí mismo el rol.</div>
      </Modal>
      {dialogo}
    </div>
  )
}
