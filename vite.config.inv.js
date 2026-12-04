// PWA «Actualización de sucursales» (inventario móvil, docs/INVENTARIO_MOVIL_SUCURSALES.md). Tercera entrada de Vite, INDEPENDIENTE de /app/ y /aud/:
// base /inv/, raíz inventario-pwa/, su propio index.html, manifiesto, íconos y service worker (alcance /inv/), salida dist/inv, sesión propia (pf-inv-auth).
// Reutiliza src/lib/** pero no el shell de escritorio. Compilar: `npm run build:inv` (el `build` general ya la incluye). Vista previa: `npm run preview:inv` (puerto 5177).
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = path.dirname(fileURLToPath(import.meta.url))
const d = new Date()
const p2 = n => String(n).padStart(2, '0')
const APP_VERSION = `I_${String(d.getFullYear()).slice(2)}${p2(d.getMonth() + 1)}${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}`

export default defineConfig({
  root: path.join(raiz, 'inventario-pwa'),
  base: '/inv/',
  publicDir: path.join(raiz, 'inventario-pwa', 'public'),
  envDir: raiz,   // lee .env.local de la raíz (llaves de QA)
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION), 'import.meta.env.VITE_AUTH_STORAGE_KEY': JSON.stringify('pf-inv-auth') },
  plugins: [react()],
  cacheDir: process.env.VITE_CACHE_DIR || path.join(raiz, 'node_modules/.vite-inv'),
  build: { outDir: path.join(raiz, 'dist/inv'), emptyOutDir: true, chunkSizeWarningLimit: 1000 },
  server: { port: 5178, fs: { allow: [raiz] } },
  preview: { port: 5177 },
})
