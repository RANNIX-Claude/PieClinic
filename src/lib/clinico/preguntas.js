// Preguntas de salud de la primera visita, en palabras que entiende el paciente. Se guardan en antecedentes_paciente (los mismos campos del formato en papel).
// Regla del formato: «no preguntado» ≠ «no», por eso ninguna viene contestada ni hay botón de «todas no».
export const PREGUNTAS_SALUD = [
  { k: 'diabetes', texto: '¿Tiene diabetes?' },
  { k: 'hipertension', texto: '¿Tiene la presión alta?' },
  { k: 'alergicos', texto: '¿Es alérgico a algo?', ayuda: 'Medicamentos, látex, anestesia, yodo, tela adhesiva…' },
  { k: 'toma_medicamentos', texto: '¿Toma algún medicamento?' },
  { k: 'anticoagulacion', texto: '¿Toma algo para adelgazar la sangre?', ayuda: 'Anticoagulantes: sangra más de lo normal.' },
  { k: 'ulcera_previa', texto: '¿Ha tenido heridas en los pies que tardaron en cerrar?' },
  { k: 'amputacion_previa', texto: '¿Le han amputado algún dedo o parte del pie?' },
  { k: 'varices', texto: '¿Tiene várices?' },
  { k: 'embarazo', texto: '¿Está embarazada?', aplica: p => p?.sexo !== 'hombre' && !(Number(p?.edad) > 55) && !(p?.edad != null && Number(p.edad) < 10) },
  { k: 'tabaquismo', texto: '¿Fuma?' },
]
export const preguntasPara = paciente => PREGUNTAS_SALUD.filter(q => !q.aplica || q.aplica(paciente))
export const contestadas = (respuestas, preguntas) => preguntas.filter(q => ['si', 'no', 'no_sabe'].includes(respuestas?.[q.k])).length
