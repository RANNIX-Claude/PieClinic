// node --test src/lib/plataforma/superadminRegistros.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { interpretarLocal, faltante, completarConRespuesta, describirPropuesta } from './asistenteOperativo.js'
import { campoDe, entidadDe, normalizarValor, partirNombre, rolDe } from './superadminRegistros.js'

const SEDES = [
  { id: 's1', nombre: 'Pie Clinic Patio', codigo_corto: '01' },
  { id: 's2', nombre: 'Pie Clinic Sendero', codigo_corto: '02' },
  { id: 's3', nombre: 'Pie Clinic Galerías', codigo_corto: '03' },
  { id: 's4', nombre: 'Pie Clinic Centenario', codigo_corto: '04' },
  { id: 's5', nombre: 'Pie Clinic Chalco', codigo_corto: '05' },
]
const i = f => interpretarLocal(f, SEDES)

test('catálogo: entidades, campos y valores', () => {
  assert.equal(entidadDe('cliente'), 'paciente')
  assert.equal(entidadDe('Folio'), 'ticket')
  assert.equal(entidadDe('zapato'), null)
  assert.equal(campoDe('paciente', 'el teléfono'), 'telefono_celular')
  assert.equal(campoDe('paciente', 'teléfono fijo'), 'telefono_fijo')
  assert.equal(campoDe('paciente', 'correo'), 'email')
  assert.equal(campoDe('proveedor', 'razón social'), 'razon_social')
  assert.equal(campoDe('ticket', 'nota'), 'nota')
  assert.equal(campoDe('ticket', 'total'), null)
  assert.equal(normalizarValor('email', ' Ana@Correo.COM '), 'ana@correo.com')
  assert.equal(normalizarValor('telefono_celular', '55 1234-5678'), '5512345678')
  assert.equal(normalizarValor('fecha_nacimiento', '5/3/1980'), '1980-03-05')
  assert.equal(normalizarValor('activo', 'no'), 'false')
  assert.deepEqual(partirNombre('Ana María López Ruiz'), { nombre: 'Ana María', apellido_paterno: 'López', apellido_materno: 'Ruiz' })
  assert.equal(rolDe('Recepción'), 'operario')
  assert.equal(rolDe('podóloga'), 'podologo')
})

test('editar un dato de un cliente', () => {
  const r = i('cambia el teléfono del cliente Ana López a 55 1234 5678')
  assert.equal(r.intencion, 'editar_registro')
  assert.equal(r.params.entidad, 'paciente')
  assert.equal(r.params.registro, 'Ana López')
  assert.deepEqual(r.params.cambios, { telefono_celular: '5512345678' })
  const c = i('actualiza el correo de la paciente Juan Pérez por JUAN@x.com')
  assert.equal(c.intencion, 'editar_registro')
  assert.deepEqual(c.params.cambios, { email: 'juan@x.com' })
})

test('campo que no se puede cambiar queda marcado', () => {
  const r = i('cambia el total del ticket CEN-TKT-000123 a 50')
  assert.equal(r.intencion, 'editar_registro')
  assert.deepEqual(r.params.cambios, {})
  assert.equal(r.params.campo_desconocido, 'total')
  assert.equal(faltante(r), 'cambios')
})

test('nota a un ticket', () => {
  const r = i('ponle esta nota al ticket CEN-TKT-000123: pidió factura al cierre')
  assert.equal(r.intencion, 'editar_registro')
  assert.equal(r.params.entidad, 'ticket')
  assert.equal(r.params.registro, 'CEN-TKT-000123')
  assert.deepEqual(r.params.cambios, { nota: 'pidió factura al cierre' })
})

test('crear cliente y proveedor', () => {
  const c = i('agrega el cliente Ana María López Ruiz, celular 55 1122 3344, correo ana@correo.com en Sendero')
  assert.equal(c.intencion, 'crear_registro')
  assert.equal(c.params.entidad, 'paciente')
  assert.deepEqual(c.params.valores, { nombre: 'Ana María', apellido_paterno: 'López', apellido_materno: 'Ruiz', email: 'ana@correo.com', telefono_celular: '5511223344' })
  assert.equal(c.params.sede_id, 's2')
  const p = i('da de alta al proveedor Calzado Sano con teléfono 800 123 4567')
  assert.equal(p.intencion, 'crear_registro')
  assert.equal(p.params.entidad, 'proveedor')
  assert.deepEqual(p.params.valores, { nombre: 'Calzado Sano', telefono: '8001234567' })
  assert.equal(faltante({ intencion: 'crear_registro', params: { entidad: 'paciente', valores: {} } }), 'nombre')
})

test('«da de alta el producto» sigue siendo de producto', () => {
  assert.equal(i('da de alta el producto Plantilla gel, precio 320, 5 piezas en Sendero').intencion, 'alta_producto')
})

test('alta de usuario', () => {
  const r = i('da de alta al usuario Laura Ríos con correo laura@clinica.com como operario en Sendero')
  assert.equal(r.intencion, 'crear_usuario')
  assert.equal(r.params.nombre, 'Laura')
  assert.equal(r.params.apellidos, 'Ríos')
  assert.equal(r.params.email, 'laura@clinica.com')
  assert.equal(r.params.rol, 'operario')
  assert.deepEqual(r.params.sede_ids, ['s2'])
  assert.equal(faltante(r), null)
  const falta = i('crea un usuario Pedro Gómez')
  assert.equal(faltante(falta), 'email')
  const c1 = completarConRespuesta(falta, 'email', 'es pedro@clinica.com')
  assert.equal(c1.intento.params.email, 'pedro@clinica.com')
  const c2 = completarConRespuesta(c1.intento, 'rol', 'recepción')
  assert.equal(c2.intento.params.rol, 'operario')
  assert.equal(faltante(c2.intento), null)
})

test('cambiar, desactivar y restablecer usuario', () => {
  const rol = i('cambia el rol de Laura Ríos a supervisor')
  assert.equal(rol.intencion, 'cambiar_usuario')
  assert.equal(rol.params.usuario, 'Laura Ríos')
  assert.deepEqual(rol.params.cambios, { rol: 'supervisor' })
  const off = i('desactiva al usuario Laura Ríos')
  assert.equal(off.intencion, 'cambiar_usuario')
  assert.deepEqual(off.params.cambios, { activo: false })
  assert.deepEqual(i('reactiva al usuario Laura Ríos').params.cambios, { activo: true })
  const clave = i('restablece la contraseña de Laura Ríos')
  assert.deepEqual(clave.params.cambios, { restablecer_clave: true })
  assert.equal(clave.params.usuario, 'Laura Ríos')
})

test('buscar un registro', () => {
  const r = i('busca al cliente Ana López')
  assert.equal(r.intencion, 'buscar_registro')
  assert.deepEqual([r.params.entidad, r.params.texto], ['paciente', 'Ana López'])
})

test('tarjeta de confirmación: antes → después', () => {
  const t = describirPropuesta({ intencion: 'editar_registro', params: { entidad: 'paciente', cambios: { telefono_celular: '5599' } } }, { registro: { etiqueta: 'Ana López · A-EXP-000001', datos: { telefono_celular: '5511' } } })
  assert.equal(t.titulo, 'Cambiar datos del cliente')
  assert.ok(t.lineas.some(l => l === 'Celular: 5511 → 5599'))
  const u = describirPropuesta({ intencion: 'crear_usuario', params: { nombre: 'Laura', email: 'l@x.com', rol: 'operario' } }, { sedesTexto: 'Sendero' })
  assert.ok(u.lineas.some(l => l.includes('contraseña temporal')))
})
