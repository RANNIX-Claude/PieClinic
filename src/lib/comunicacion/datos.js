// Acceso a datos de Mensajería: todo pasa por las funciones com_*, correo_* y falla_* (migración 530); las tablas no admiten escritura directa.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { rpc } from '../api'
import { supabase } from '../supabase'
import { BUCKETS, urlFirmada } from '../urlFirmada'
import { useApp } from '../../context/AppContext'
import { TIPOS_ARCHIVO, MAX_MB, errorArchivo } from './reglas'

/** Llama una función y lanza el error (mensaje en español desde el servidor). */
export async function pedir(nombre, args) {
  const { data, error } = await rpc(nombre, args)
  if (error) throw error
  return data
}

const base = { retry: 1, staleTime: 1000 }
const clave = (perfil, ...k) => ['mensajeria', perfil?.id, ...k]
export function useMensajeria(k, nombre, args, opciones = {}) {
  const { perfil, organizacion } = useApp()
  return useQuery({ ...base, queryKey: clave(perfil, ...k), queryFn: () => pedir(nombre, args), ...opciones, enabled: !!perfil && !!organizacion && opciones.enabled !== false })
}
export const usePendientes = () => useMensajeria(['pendientes'], 'com_pendientes', {}, { refetchInterval: 20000, refetchOnWindowFocus: true })
export const useDirectorio = () => useMensajeria(['directorio'], 'com_directorio', {}, { staleTime: 60000 })
/** refrescar('chats', 'pendientes') vuelve a pedir esas consultas. */
export function useRefrescar() {
  const qc = useQueryClient(); const { perfil } = useApp()
  return (...cuales) => Promise.all(cuales.map(c => qc.invalidateQueries({ queryKey: clave(perfil, c) })))
}

async function reducir(file, calidad) {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, 2048 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height)
  return new Promise(res => c.toBlob(res, 'image/jpeg', calidad))
}
/** Sube un archivo a <org>/<carpeta>/ y devuelve { path, nombre, mime, bytes }. carpeta: chat/<conversación>, correo/<yo> o falla/<yo>. */
export async function subirAdjunto(orgId, carpeta, file) {
  const malo = errorArchivo(file)
  if (malo) throw new Error(malo)
  let blob = file, mime = file.type
  if (mime.startsWith('image/')) {
    try { blob = await reducir(file, 0.85) } catch { throw new Error(`${file.name}: no se pudo leer la imagen; guárdala como JPG o PNG`) }
    if (blob.size > MAX_MB * 1024 * 1024) throw new Error(`${file.name}: la imagen es demasiado grande`)
    mime = 'image/jpeg'
  }
  const path = `${orgId}/${carpeta}/${crypto.randomUUID()}.${TIPOS_ARCHIVO[mime]}`
  const { error } = await supabase.storage.from(BUCKETS.mensajes).upload(path, blob, { contentType: mime, upsert: false })
  if (error) throw new Error(`No se pudo subir ${file.name}: ${error.message}`)
  return { path, nombre: file.name || 'captura.jpg', mime, bytes: blob.size }
}
/** Borra archivos propios que ya no se usan; si no se puede, no estorba. */
export const quitarArchivos = rutas => (rutas.length ? supabase.storage.from(BUCKETS.mensajes).remove(rutas).catch(() => {}) : null)
export const useUrlArchivo = path => useQuery({ queryKey: ['archivo-mensajeria', path], queryFn: () => urlFirmada(BUCKETS.mensajes, path, 3600), staleTime: 50 * 60000, gcTime: 50 * 60000, enabled: !!path }).data

/** Abre «Reportar pantalla con falla» encima de lo que se esté viendo. */
export const abrirReporteFalla = (detalle = {}) => window.dispatchEvent(new CustomEvent('pf:reportar-falla', { detail: detalle }))
