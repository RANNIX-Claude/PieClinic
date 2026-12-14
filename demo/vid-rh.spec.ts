// Video RH: recorrido de Recursos humanos y Comisiones como administrador (cuenta de prueba m@g.com, solo QA). Solo lectura: no guarda nada.
// Correr: PW_LOTE=rh BASE_URL=http://localhost:5174 npx playwright test -c playwright.caja.config.ts vid-rh
import { test, expect, type Page } from '@playwright/test'
import { crearVideo } from './lib/video'

const v = crearVideo('vid-rh')
const num = (t: string, re: RegExp) => (t.match(re)?.[1] ?? '').trim()
const main = (page: Page) => page.locator('main').innerText()

async function pestana(page: Page, nombre: string) {
  await page.getByRole('tab', { name: nombre }).or(page.getByRole('button', { name: nombre, exact: true })).first().click()
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(2500)
}
async function ir(page: Page, ruta: string, esperar: string | RegExp) {
  await page.goto(ruta, { waitUntil: 'domcontentloaded' })
  await expect(page.getByText(esperar).first()).toBeVisible({ timeout: 60_000 })
  await page.waitForTimeout(2000)
}

test('RH: recorrido de recursos humanos y comisiones', async ({ page, context }) => {
  await v.empezar(context)
  await v.firmar(page, 'Centenario', 'Prueba de Recursos humanos de Pie Clinic en el ambiente de pruebas. Recorremos empleados, asistencia, horarios, incidencias, vacaciones, nómina, recibos y comisiones.', 'm@g.com', 'el administrador')

  // Empleados
  await ir(page, '/app/rh', 'Empleados activos')
  let t = await main(page)
  await v.narrar(page, `Esta es la pantalla de Recursos humanos, con el filtro de la sucursal Centenario. Hay${num(t, /Empleados activos\s*(\d+)/)} empleados activos, y la nómina mensual aproximada es de ${num(t, /Nómina mensual aprox\.\s*(\$[\d,\.]+)/)}. Hay ${num(t, /Con sesión en el sistema\s*(\d+)/)} personas con sesión y ${num(t, /Expedientes incompletos\s*(\d+)/)} expedientes incompletos por documentos obligatorios que faltan.`)

  // Reclutamiento
  await pestana(page, 'Reclutamiento')
  t = await main(page)
  await v.narrar(page, `En Reclutamiento, para esta sucursal: vacantes abiertas, ${num(t, /Vacantes abiertas\s*(\d+)/)}; candidatos activos, ${num(t, /Candidatos activos\s*(\d+)/)}. Los candidatos se ordenan en un embudo de recibido a contratado.`)

  // Asistencia
  await pestana(page, 'Asistencia')
  t = await main(page)
  await v.narrar(page, `En Asistencia se ve la semana por empleado, con presentes, retardos y faltas del día. Hoy aparecen ${num(t, /Presentes hoy\s*(\d+)/)} presentes. Cada renglón lleva el número de empleado y la sucursal, porque hay personas distintas con el mismo nombre. En estas pruebas todavía no hay checadas cargadas; se cargan importando el archivo del checador.`)

  // Horarios
  await pestana(page, 'Horarios')
  await v.narrar(page, 'En Horarios se ve el patrón semanal de cada empleado por sucursal, con los días de descanso, y cada renglón se puede editar.')

  // Incidencias
  await pestana(page, 'Incidencias')
  t = await main(page)
  await v.narrar(page, `En Incidencias hay ${num(t, /Incidencias del mes\s*(\d+)/)} en el mes, y ${num(t, /Que descuentan\s*(\d+)/)} descuentan. Por ejemplo, permisos sin goce y retardos, y cada una se puede anular.`)

  // Vacaciones
  await pestana(page, 'Vacaciones')
  t = await main(page)
  await v.narrar(page, `En Vacaciones se ven los saldos del año con derecho, días tomados y disponibles, vacaciones autorizadas próximas, ${num(t, /Autorizadas próximas\s*(\d+)/)}; solicitudes por autorizar, ${num(t, /Solicitudes por autorizar\s*(\d+)/)}.`)

  // Nómina
  await pestana(page, 'Nómina')
  t = await main(page)
  await v.narrar(page, `En Nómina se elige periodicidad y periodo, se calcula, se autoriza y se exporta para el contador. En el periodo mostrado hay ${num(t, /Empleados\s*(\d+)\s*Percepciones/)} empleados, con percepciones de ${num(t, /Percepciones\s*(\$[\d,\.]+)/)} y neto a pagar de ${num(t, /Neto a pagar\s*(\$[\d,\.]+)/)}. Por regla, solo se genera prenómina, sin timbrado.`)

  // Recibos
  await pestana(page, 'Recibos firmados')
  t = await main(page)
  await v.narrar(page, `En Recibos firmados hay ${num(t, /Recibos\s*(\d+)/)} recibos de nóminas autorizadas o pagadas. ${num(t, /Sin firmar\s*(\d+)/)} siguen sin firmar y ${num(t, /Firmados\s*(\d+)/)} están firmados.`)

  // Asignación y rotación
  await ir(page, '/app/rh/asignacion', 'Asignación de personal')
  await v.narrar(page, 'En Asignación de personal se cubre una ausencia moviendo a alguien a otra sucursal por un día, y se define el responsable de cada sucursal.')
  await ir(page, '/app/rh/rotacion', 'Rotación de personal')
  await v.narrar(page, 'Rotación de personal muestra dónde estuvo cada persona, por sucursal o por persona, mes por mes.')

  // Comisiones
  await ir(page, '/app/comisiones', 'Comisiones y productividad por podólogo')
  t = await main(page)
  await v.narrar(page, 'Comisiones y productividad por podólogo se calcula sobre ingresos validados. Cada periodo se puede cerrar y queda de solo lectura.')
  for (const n of ['Esquemas por podólogo', 'Metas']) {
    await pestana(page, n)
    await v.narrar(page, n === 'Metas' ? 'En Metas se ven las metas por podólogo.' : 'En Esquemas por podólogo se configura el porcentaje por tipo de servicio, producto o plan de cada podólogo.', 0)
  }
  await v.narrar(page, 'Fin del recorrido de solo lectura. Los hallazgos se anotan en el reporte de la corrida.')
  await v.terminar(page)
})
