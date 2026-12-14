// Exploración de RH en QA (cuenta de prueba m@g.com, docs/ACCESOS.md). Solo lectura: no guarda nada.
import { chromium } from '@playwright/test'
const BASE = process.env.BASE_URL ?? 'http://localhost:5174'
const T = process.env.TEMP
const b = await chromium.launch({ channel: 'chrome', headless: true })
const p = await b.newPage({ viewport: { width: 1366, height: 768 } })
const errores = []
p.on('console', m => { if (m.type() === 'error') errores.push(m.text().slice(0, 200)) })
p.on('pageerror', e => errores.push('PAGEERROR ' + e.message.slice(0, 200)))
p.on('response', r => { if (r.status() >= 400 && r.url().includes('supabase')) errores.push(`${r.status()} ${r.url().slice(0, 150)}`) })
await p.goto(BASE + '/app/login', { waitUntil: 'domcontentloaded', timeout: 150000 })
await p.locator('#pf-email').waitFor({ timeout: 120000 })
await p.locator('#pf-email').fill('m@g.com')
await p.locator('#pf-pass').fill('123456')
await p.getByRole('button', { name: 'Iniciar sesión' }).click()
await p.locator('header').waitFor({ timeout: 60000 })
await p.waitForLoadState('networkidle').catch(() => {})
const ver = async (nombre, n = 900) => {
  await p.waitForTimeout(2500)
  await p.screenshot({ path: `${T}/rh_${nombre}.png` })
  console.log(`\n=== ${nombre} ===\n` + (await p.locator('main').innerText().catch(() => p.locator('body').innerText())).slice(0, n))
}
await p.goto(BASE + '/app/rh', { waitUntil: 'domcontentloaded' }); await p.getByText('Nuevo empleado').waitFor({ timeout: 60000 }).catch(() => {})
await ver('empleados', 1200)
for (const t of ['Reclutamiento', 'Asistencia', 'Horarios', 'Incidencias', 'Vacaciones', 'Nómina', 'Recibos firmados']) {
  await p.getByRole('tab', { name: t }).or(p.getByRole('button', { name: t })).first().click().catch(e => console.log('NO CLIC', t))
  await ver(t.replace(/\s/g, '_'), 700)
}
for (const [ruta, n] of [['/app/rh/asignacion', 'asignacion'], ['/app/rh/rotacion', 'rotacion'], ['/app/comisiones', 'comisiones']]) {
  await p.goto(BASE + ruta, { waitUntil: 'domcontentloaded' })
  await ver(n, 900)
}
console.log('\n=== ERRORES ===\n' + [...new Set(errores)].join('\n'))
await b.close()
