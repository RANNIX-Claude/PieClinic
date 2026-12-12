// Combo (lista desplegable) con los valores de un catálogo de la clínica: talla, color… (migración 422).
// Los valores se agregan en Utilerías › Catálogos (Superadministrador) o Configuración › Catálogos. Un valor viejo que no está
// en el catálogo se conserva marcado «fuera de catálogo» hasta que se elija uno válido.
import { useId } from 'react'
import { useCatalogoClinica, opcionesCombo } from '../../lib/catalogosClinica.js'

export default function ComboCatalogo({ catalogo, label, value, onChange, required, disabled, className, style, placeholder = 'Elige…', conCampo = true, ...resto }) {
  const id = useId()
  const lista = useCatalogoClinica(catalogo)
  const select = (
    <select id={id} value={value ?? ''} onChange={onChange} required={required} disabled={disabled} className={conCampo ? undefined : className} style={conCampo ? undefined : style} aria-label={label} {...resto}>
      <option value="">{placeholder}</option>
      {opcionesCombo(lista, value).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  )
  if (!conCampo) return select
  return (
    <div className={`field ${className ?? ''}`} style={style}>
      {label && <label htmlFor={id} className={required ? 'req' : ''}>{label}</label>}
      {select}
    </div>
  )
}
