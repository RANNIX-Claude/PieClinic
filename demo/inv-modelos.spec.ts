// Recorrido del GRAN PRODUCTO con variantes color × talla (solo QA): alta del modelo → variantes con SKU y código de barras → inventario por sucursal →
// consulta de existencias color × talla × sucursal → venta de UNA variante en Caja y comprobación de que descuenta ESA variante.
// Correr: PW_LOTE=modelos BASE_URL=http://localhost:5173 npx playwright test -c playwright.caja.config.ts inv-modelos
// Cuentas (clave 123456, solo QA): m@g.com administrador · r@g.com recepción. Crea un modelo nuevo en cada corrida (ID DEMO-<hora>).
import { test, expect } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { crearVideo, escribir, dinero } from './lib/video'

test.describe.configure({ mode: 'serial' })
const CODIGO = `DEMO-${Date.now().toString().slice(-6)}`
const SKU_NEG26 = `${CODIGO.replace(/[^A-Z0-9]/gi, '').toUpperCase()}-NEG-26`
const estado: { barras?: string } = {}

test('Gran producto: alta del modelo, variantes, inventario por sucursal y consulta', async ({ page, context }) => {
  const v = crearVideo('vid-inv-modelos')
  await v.empezar(context)
  await v.firmar(page, 'Centenario', 'Prueba del gran producto con variantes de color y talla en el ambiente de pruebas de Pie Clinic.', 'm@g.com', 'el administrador')

  // 1. Alta del modelo
  await page.goto('/app/inventario/modelos', { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('nuevo-modelo')).toBeVisible({ timeout: 90_000 })
  await v.narrar(page, 'En el menú Inventario está Modelos y variantes: la lista de grandes productos, con su precio y su existencia en toda la red. Se da de alta uno nuevo.')
  await page.getByTestId('nuevo-modelo').click()
  await expect(page.getByTestId('modelo-codigo')).toBeVisible()
  await escribir(page.getByTestId('modelo-codigo'), CODIGO)
  await escribir(page.getByTestId('modelo-nombre'), 'Bota ortopédica Alpina')
  await escribir(page.getByTestId('modelo-marca'), 'Pie Firme Calzado')
  await escribir(page.getByTestId('modelo-linea'), 'Calzado ortopédico')
  await escribir(page.getByTestId('modelo-precio'), '1890')
  await v.narrar(page, 'Se captura el ID del modelo, el nombre, la marca, la línea y el precio base. El modelo varía por color y por talla.')
  await escribir(page.getByTestId('colores-input'), 'Negro')
  await page.keyboard.press('Enter')
  await escribir(page.getByTestId('colores-input'), 'Miel')
  await page.keyboard.press('Enter')
  await escribir(page.getByTestId('tallas-input'), '25')
  await page.keyboard.press('Enter')
  await escribir(page.getByTestId('tallas-input'), '26')
  await page.keyboard.press('Enter')
  const filas = page.getByTestId('previa-variantes').locator('tbody tr')
  await expect(filas).toHaveCount(4)
  await expect(page.getByTestId('previa-variantes')).toContainText(SKU_NEG26)
  await v.narrar(page, 'Con dos colores y dos tallas el sistema propone cuatro variantes, cada una con su propio SKU. Los códigos de barras internos se generan solos y el precio de cada variante hereda el del modelo.')
  await page.getByTestId('modelo-crear').click()
  await expect(page.getByTestId('tabla-inventario-sede')).toBeVisible({ timeout: 90_000 })

  // 2. Inventario por sucursal
  await v.narrar(page, 'El modelo quedó creado y se abre directo en Inventario por sucursal. Aquí se da de alta cada variante en cada sucursal, con su existencia inicial, mínimo, máximo y ubicación.')
  await page.getByTestId('inv-sede').selectOption({ label: 'Centenario' })
  await page.getByLabel(`existencia ${SKU_NEG26}`).fill('3')
  await page.getByLabel(`existencia ${CODIGO.replace(/[^A-Z0-9]/gi, '').toUpperCase()}-MIE-26`).fill('5')
  await page.getByLabel(`minimo ${SKU_NEG26}`).fill('1')
  await page.getByLabel(`maximo ${SKU_NEG26}`).fill('8')
  await page.getByLabel(`ubicación ${SKU_NEG26}`).fill('Estante B-2')
  await page.getByTestId('guardar-inventario').click()
  await expect(page.getByText(/entrada.* al kardex/).first()).toBeVisible({ timeout: 60_000 })
  await page.getByTestId('inv-sede').selectOption({ label: 'Chalco' })
  await page.getByLabel(`existencia ${SKU_NEG26}`).fill('7')
  await page.getByTestId('guardar-inventario').click()
  await v.narrar(page, 'Lo mismo en Chalco: siete piezas del negro talla veintiséis. La existencia entra al kardex como un ajuste de alta.')

  // Código de barras de la variante (para escanearla en Caja)
  await page.getByRole('tab', { name: /^Variantes/ }).or(page.getByRole('button', { name: /^Variantes/ })).first().click()
  const fila = page.locator('tr', { hasText: SKU_NEG26 }).first()
  await expect(fila).toBeVisible({ timeout: 60_000 })
  estado.barras = ((await fila.innerText()).match(/\b(\d{13})\b/) ?? [])[1]
  expect(estado.barras).toBeTruthy()
  await v.narrar(page, `En Variantes se ve cada combinación con su SKU, su código de barras y su existencia. El negro veintiséis tiene el código ${estado.barras}.`)

  // 3. Consulta color × talla × sucursal
  await page.goto('/app/inventario/consulta', { waitUntil: 'domcontentloaded' })
  await escribir(page.getByTestId('consulta-buscar'), CODIGO)
  await expect(page.getByTestId('consulta-modelo')).toBeVisible({ timeout: 60_000 })
  await page.getByTestId('vista-matriz').click()
  const celda = page.getByTestId('matriz-color-talla').locator('td[title]').filter({ hasText: '10' }).first()
  await expect(celda).toHaveAttribute('title', /3 en Centenario \+ 7 en Chalco|7 en Chalco \+ 3 en Centenario/)
  await v.narrar(page, 'En Consulta de producto se busca por el ID, el SKU, el código de barras o el nombre. La matriz color por talla muestra negro veintiséis: tres en Centenario más siete en Chalco, diez en total. Se puede filtrar por sucursal, color y talla.')
  await page.getByLabel('Filtrar por sucursal').selectOption({ label: 'Chalco' })
  await expect(page.getByTestId('consulta-modelo')).toContainText('pzas con este filtro')
  await v.terminar(page, { codigo: CODIGO, sku: SKU_NEG26, barras: estado.barras })
})

test('Gran producto: la caja vende la variante y descuenta ESA variante', async ({ page, context }) => {
  const v = crearVideo('vid-inv-modelos-caja')
  await v.empezar(context)
  await v.firmar(page, 'Centenario', 'Venta de una variante en Caja: se escanea su código de barras y el cobro descuenta solo esa variante.', 'r@g.com', 'la persona de recepción')
  await page.getByRole('link', { name: /Caja y tickets/ }).first().click()
  const abrir = page.getByRole('button', { name: 'Abrir turno' })
  await page.waitForTimeout(6000)
  if (await abrir.isVisible().catch(() => false)) { await page.getByLabel('Fondo inicial').fill('1000'); await abrir.click(); await page.waitForTimeout(3500) }
  await expect(page.locator('.cj-buscar-in')).toBeVisible({ timeout: 60_000 })
  await page.keyboard.press('F3')
  await escribir(page.locator('.cj-buscar-in'), estado.barras!)
  await page.waitForTimeout(1500)
  const res = page.locator('.cj-res button').first()
  if (await res.isVisible().catch(() => false)) await res.click(); else await page.keyboard.press('Enter')
  await page.waitForTimeout(1500)
  await expect(page.locator('.cj-ticket, .cj-lineas, main').first()).toContainText(/Bota ortopédica Alpina/, { timeout: 30_000 })
  await v.narrar(page, 'El código de barras reconoció la variante: bota ortopédica Alpina, negro, talla veintiséis, con el precio del modelo.')
  const total = dinero(await page.locator('.cj-total span').last().innerText())
  await page.getByRole('button', { name: /Efectivo/ }).first().click()
  const billete = [100, 200, 500, 1000, 2000, 5000].find(b => b >= total) ?? 5000
  await page.locator('.cj-billetes button', { hasText: `$${billete}` }).click()
  const popup = context.waitForEvent('page', { timeout: 20_000 }).catch(() => null)
  await page.getByRole('button', { name: /COBRAR E IMPRIMIR/ }).click()
  await expect(page.locator('.cj-hecho')).toBeVisible({ timeout: 60_000 })
  ;(await popup)?.close().catch(() => {})
  await v.narrar(page, 'Cobro registrado. Ahora se consulta la existencia: debe quedar una pieza menos solo en Centenario, en esa variante.')
  await page.goto('/app/inventario/consulta', { waitUntil: 'domcontentloaded' })
  await escribir(page.getByTestId('consulta-buscar'), estado.barras!)
  await expect(page.getByTestId('consulta-modelo')).toBeVisible({ timeout: 60_000 })
  await page.getByTestId('vista-matriz').click()
  const celda = page.getByTestId('matriz-color-talla').locator('td[title]').filter({ hasText: '9' }).first()
  await expect(celda).toHaveAttribute('title', /2 en Centenario \+ 7 en Chalco|7 en Chalco \+ 2 en Centenario/)
  await v.narrar(page, 'Negro veintiséis: dos en Centenario más siete en Chalco. Las demás variantes no se movieron.')
  fs.writeFileSync(path.join(v.SALIDA, 'estado.json'), JSON.stringify(estado))
  await v.terminar(page)
})
