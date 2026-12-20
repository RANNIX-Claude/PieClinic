// Registro de entrada y salida desde el celular (fase 2 · migraciones 496–497). Lógica pura, sin React.
// La secuencia y la geocerca las vuelve a validar el servidor (piefirme.checada_celular_registrar); esto solo
// decide qué botones mostrar y qué guardar en cola cuando no hay señal.

export const OPERACIONES = {
  entrada: 'Entrada',
  salida_comida: 'Salir a comer',
  regreso_comida: 'Regreso de comida',
  salida: 'Salida',
}

// Espejo de piefirme_app.checada_secuencia_valida: qué puede marcar el personal según lo ya marcado hoy.
export function siguientesOperaciones(marcadas = []) {
  const ops = [...marcadas]
  const igual = (a) => a.length === ops.length && a.every((v, i) => v === ops[i])
  if (ops.length === 0) return ['entrada']
  if (igual(['entrada'])) return ['salida_comida', 'salida']
  if (igual(['entrada', 'salida_comida'])) return ['regreso_comida']
  if (igual(['entrada', 'salida_comida', 'regreso_comida'])) return ['salida']
  return []
}

// Distancia a la sucursal → estado de la ubicación que se guarda con la checada.
export function estadoUbicacion({ distancia_m = null, radio_m = 80, sin_ubicacion = false } = {}) {
  if (sin_ubicacion || distancia_m == null) return 'sin_ubicacion'
  return distancia_m > radio_m ? 'fuera' : 'dentro'
}

export const CLAVE_PENDIENTES = 'pc.checadas.pendientes'

// Una marca pendiente de enviar (sin señal). capturada_en es la hora del teléfono; la oficial la pone el servidor.
export function nuevaMarca({ operacion, latitud = null, longitud = null, precision_m = null, ahora = new Date(), id } = {}) {
  return {
    id: id ?? `${ahora.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
    operacion,
    latitud,
    longitud,
    precision_m,
    capturada_en: ahora.toISOString(),
  }
}

// Agrega una marca a la cola (sin duplicar la misma operación capturada en el mismo segundo).
export function encolar(cola = [], marca) {
  if (cola.some(m => m.id === marca.id)) return cola
  return [...cola, marca]
}

// Lee y escribe la cola en un almacén tipo localStorage; tolera datos corruptos.
export function leerCola(almacen, clave = CLAVE_PENDIENTES) {
  try {
    const v = JSON.parse(almacen?.getItem(clave) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

export function guardarCola(almacen, cola, clave = CLAVE_PENDIENTES) {
  almacen?.setItem(clave, JSON.stringify(cola))
}

// Parámetros de la RPC para una marca de la cola o una marca en vivo.
export function parametrosRpc(marca, { diferida = false } = {}) {
  return {
    p_operacion: marca.operacion,
    p_latitud: marca.latitud,
    p_longitud: marca.longitud,
    p_precision_m: marca.precision_m,
    p_capturada_en: marca.capturada_en,
    p_diferida: diferida,
  }
}

// Clasifica el error de envío: sin señal (se queda en cola) o rechazo de la base (se descarta y se avisa).
export function tipoErrorEnvio(error) {
  if (!error) return 'ok'
  if (error.code === 'SIN_CONEXION' || error instanceof TypeError) return 'sin_señal'
  return 'rechazada'
}
