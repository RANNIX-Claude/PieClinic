import { useMemo, useState, useEffect } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { ChevronDown, ChevronRight, Star, Search, X } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { menuParaRol } from '../../lib/registro'
import { resolverIcono } from '../../lib/iconos'

/** Menú de un rol, generado desde src/menu/*.js. Compartido por Sidebar (escritorio) y MobileShell (cajón «Más»). */
export function useMenu() {
  const { rol, liberacion, esResponsable } = useApp()
  return useMemo(() => menuParaRol(rol, liberacion), [rol, liberacion, esResponsable])
}

export function EnlaceMenu({ item, colapsado, onNavegar }) {
  const Icono = resolverIcono(item.icon)
  return (
    <NavLink to={item.path} end={item.end ?? item.path === '/'} onClick={onNavegar} title={colapsado ? item.label : undefined}
      style={({ isActive }) => ({
        display: 'flex', alignItems: 'center', gap: 9, padding: colapsado ? '9px 0' : '7px 16px', justifyContent: colapsado ? 'center' : 'flex-start',
        fontSize: 12.5, textDecoration: 'none', color: isActive ? 'var(--accent-dark)' : 'var(--text)', fontWeight: isActive ? 700 : 400,
        background: isActive ? 'var(--accent-light)' : 'transparent',
        borderLeft: `3px solid ${isActive ? 'var(--accent)' : 'transparent'}`, paddingLeft: colapsado ? 0 : 13,
      })}>
      {({ isActive }) => (
        <>
          <Icono size={15} color={isActive ? 'var(--accent)' : 'var(--muted)'} style={{ flexShrink: 0 }} />
          {!colapsado && <span style={{ flex: 1 }}>{item.label}</span>}
          {!colapsado && item.badge != null && <span className="bd m">{item.badge}</span>}
        </>
      )}
    </NavLink>
  )
}

const LS_ABIERTOS = 'pf-menu-abiertos'
const LS_FAVORITOS = 'pf-menu-favoritos'
const leerLS = (k, def) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? def } catch { return def } }
const normalizar = t => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** Una opción del menú con su estrella de favorito (aparece al pasar el cursor; fija si ya es favorita). */
function FilaMenu({ item, fav, onFav }) {
  const [sobre, setSobre] = useState(false)
  return (
    <div style={{ position: 'relative' }} onMouseEnter={() => setSobre(true)} onMouseLeave={() => setSobre(false)}>
      <EnlaceMenu item={item} />
      <button type="button" onClick={onFav} aria-label={fav ? `Quitar ${item.label} de favoritos` : `Agregar ${item.label} a favoritos`} title={fav ? 'Quitar de favoritos' : 'Agregar a favoritos'}
        style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', border: 0, background: 'transparent', cursor: 'pointer', padding: 2, display: 'flex', opacity: fav || sobre ? 1 : 0 }}>
        <Star size={14} color={fav ? 'var(--gold, #d4a017)' : 'var(--muted)'} fill={fav ? 'var(--gold, #d4a017)' : 'none'} />
      </button>
    </div>
  )
}

export default function Sidebar() {
  const { sidebarOpen } = useApp()
  const grupos = useMenu()
  const { pathname } = useLocation()
  const colapsado = !sidebarOpen
  const [busca, setBusca] = useState('')
  const [abiertos, setAbiertos] = useState(() => leerLS(LS_ABIERTOS, null))   // null = aún sin elegir: solo el grupo activo
  const [favoritos, setFavoritos] = useState(() => leerLS(LS_FAVORITOS, []))
  const grupoActivo = useMemo(() => {
    let mejor = null, largo = -1
    for (const g of grupos) for (const i of g.items) {
      const ok = i.path === '/' ? pathname === '/' : pathname === i.path || pathname.startsWith(i.path + '/')
      if (ok && i.path.length > largo) { mejor = g.grupo; largo = i.path.length }
    }
    return mejor
  }, [grupos, pathname])
  // al navegar, el grupo de la pantalla actual se abre solo
  useEffect(() => { if (grupoActivo) setAbiertos(a => { const l = a ?? []; return l.includes(grupoActivo) ? a : [...l, grupoActivo] }) }, [grupoActivo])
  useEffect(() => { if (abiertos) localStorage.setItem(LS_ABIERTOS, JSON.stringify(abiertos)) }, [abiertos])
  useEffect(() => { localStorage.setItem(LS_FAVORITOS, JSON.stringify(favoritos)) }, [favoritos])
  const estaAbierto = g => (abiertos ?? (grupoActivo ? [grupoActivo] : [])).includes(g)
  const alternar = g => setAbiertos(a => { const l = a ?? (grupoActivo ? [grupoActivo] : []); return l.includes(g) ? l.filter(x => x !== g) : [...l, g] })
  const alternarFav = path => setFavoritos(f => f.includes(path) ? f.filter(x => x !== path) : [...f, path])
  const todos = useMemo(() => grupos.flatMap(g => g.items.map(i => ({ ...i, _grupo: g.grupo }))), [grupos])
  const favItems = favoritos.map(f => todos.find(i => i.path === f)).filter(Boolean)
  const q = normalizar(busca.trim())
  const resultados = q ? todos.filter(i => normalizar(i.label).includes(q) || normalizar(i._grupo).includes(q)) : []
  const rotulo = { fontSize: 13, fontWeight: 800, color: 'var(--accent-dark)', letterSpacing: '.06em' }
  return (
    <aside aria-label="Menú principal" style={{
      position: 'fixed', top: 'var(--header-height)', bottom: 0, left: 0, width: colapsado ? 'var(--sidebar-width-colapsado)' : 'var(--sidebar-width)',
      background: 'var(--side-bg)', borderRight: '1px solid var(--border)', overflowY: 'auto', padding: '10px 0', zIndex: 40, transition: 'width .2s ease',
    }}>
      {!colapsado && (
        <div style={{ position: 'relative', padding: '0 10px 6px' }}>
          <Search size={14} color="var(--muted)" style={{ position: 'absolute', left: 19, top: 9 }} />
          <input type="text" value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar en el menú…" aria-label="Buscar en el menú"
            style={{ width: '100%', padding: '6px 26px 6px 28px', fontSize: 12.5, boxSizing: 'border-box' }} />
          {busca && <button type="button" onClick={() => setBusca('')} aria-label="Limpiar búsqueda" style={{ position: 'absolute', right: 16, top: 7, border: 0, background: 'transparent', cursor: 'pointer', display: 'flex' }}><X size={14} color="var(--muted)" /></button>}
        </div>
      )}
      {!colapsado && q && (
        <div>
          <div style={{ ...rotulo, padding: '8px 16px 6px' }}>RESULTADOS</div>
          {resultados.length === 0 && <div className="text-muted" style={{ padding: '4px 16px', fontSize: 12.5 }}>Nada coincide con «{busca}».</div>}
          {resultados.map(i => <FilaMenu key={i.path + i.label} item={i} fav={favoritos.includes(i.path)} onFav={() => alternarFav(i.path)} />)}
        </div>
      )}
      {!colapsado && !q && favItems.length > 0 && (
        <div>
          <div style={{ ...rotulo, padding: '10px 16px 6px' }}>FAVORITOS</div>
          {favItems.map(i => <FilaMenu key={'f' + i.path + i.label} item={i} fav onFav={() => alternarFav(i.path)} />)}
        </div>
      )}
      {!q && grupos.map(g => (
        <div key={g.grupo}>
          {colapsado
            ? <div style={{ height: 1, background: 'var(--border)', margin: '8px 10px' }} />
            : <button type="button" onClick={() => alternar(g.grupo)} aria-expanded={estaAbierto(g.grupo)}
                style={{ ...rotulo, display: 'flex', alignItems: 'center', gap: 4, width: '100%', textAlign: 'left', border: 0, background: 'transparent', cursor: 'pointer', padding: '12px 12px 6px' }}>
                {estaAbierto(g.grupo) ? <ChevronDown size={15} /> : <ChevronRight size={15} />}<span style={{ flex: 1 }}>{g.grupo}</span>
              </button>}
          {(colapsado || estaAbierto(g.grupo)) && g.items.map(i => colapsado
            ? <EnlaceMenu key={i.path + i.label} item={i} colapsado />
            : <FilaMenu key={i.path + i.label} item={i} fav={favoritos.includes(i.path)} onFav={() => alternarFav(i.path)} />)}
        </div>
      ))}
    </aside>
  )
}
