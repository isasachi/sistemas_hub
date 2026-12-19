// Los WORKFLOWS de la vista nueva de video (Workflow SDK, `"use workflow"`): orquestan los pasos de
// `pasos.ts` (corren en el sandbox del SDK, sin Node). Se lanzan desde `lanzar.ts` con `start()`; la
// vista relee la sesión cada segundo mientras algo avanza.
//
// ¿Por qué workflows? El wizard viejo esperaba cada paso en una request de hasta 300 s y el sondeo
// de KIE lo hacía el navegador: con la pestaña cerrada, el mp4 no se copiaba al bucket.
import { sleep } from 'workflow'
import {
  cerrarAdaptacion, errorDeAnclas, estadoAvatar, fallarAdaptacion, pasoAnalizar, pasoAnclas, pasoAvatar, pasoGuion, pasoGuionDePlantilla, pasoPlantilla,
  pasoPrepararAdaptacion, pasoReclamarSondeo, pasoSoltarSondeo, pasoSondear, pasoStoryboard, pasoVozSinPersonaje,
} from './pasos'

/** El desglose y, si la foto del personaje llegó mientras tanto, su avatar. */
export async function analisisWorkflow(id: string) {
  'use workflow'
  const r = await pasoAnalizar(id)
  if (r === 'listo') await pasoAvatar(id)
  return r
}

export async function avatarWorkflow(id: string) {
  'use workflow'
  return pasoAvatar(id)
}

/** Cuánto espera la adaptación al avatar (su acento y su descripción entran al guion). */
const ESPERAS_AVATAR = 24
const PAUSA_AVATAR = '5s'

/**
 * Producto → (espera al avatar) → plantilla → guion → escenas (una imagen ancla por toma). Lo que
 * falla deja el motivo para la vista; la adaptación se cierra solo con las escenas listas.
 */
export async function adaptarWorkflow(id: string) {
  'use workflow'
  let falla: string | null
  try {
    falla = await pasoPrepararAdaptacion(id)
  } catch {
    falla = 'No pudimos leer la foto de tu producto. Revisa la foto de la ficha y vuelve a adaptar.'
  }
  if (falla) { await fallarAdaptacion(id, falla); return 'error' }

  // Plantillas del catálogo: blueprint de formato (guion 100 % original, duración derivada de la
  // locución y escenarios propios), sin volver a analizar el video demo ni copiar sus frases.
  const dePlantilla = await pasoGuionDePlantilla(id)
  if (dePlantilla.esPlantilla) {
    if (!dePlantilla.ok) { await fallarAdaptacion(id, dePlantilla.error); return 'error' }
    const av = await estadoAvatar(id)
    if (av === 'sin_foto' && dePlantilla.requierePersona) await pasoAvatar(id, { sinFoto: true })
    if (av === 'construyendo' || (av === 'sin_foto' && dePlantilla.requierePersona)) {
      for (let i = 0; i < ESPERAS_AVATAR; i++) {
        if ((await estadoAvatar(id)) !== 'construyendo') break
        await sleep(PAUSA_AVATAR)
      }
    }
    if ((await pasoAnclas(id, dePlantilla.storyboard)) === 'error') {
      await fallarAdaptacion(id, (await errorDeAnclas(id)) ?? 'No pudimos preparar las escenas del video. Vuelve a adaptar.')
      return 'error'
    }
    await cerrarAdaptacion(id)
    return 'listo'
  }

  const sb = await pasoStoryboard(id)
  if (!sb.ok) { await fallarAdaptacion(id, sb.error); return 'error' }

  // Sin foto del personaje: si algún corte muestra rostro humano, el avatar sale del desglose;
  // si no (b-roll, animación 3D, motion graphics), solo guardamos una voz neutra sin avatar.
  const av = await estadoAvatar(id)
  if (av === 'sin_foto') {
    if (sb.requierePersona) await pasoAvatar(id, { sinFoto: true })
    else await pasoVozSinPersonaje(id)
  }
  if (av === 'construyendo' || (av === 'sin_foto' && sb.requierePersona)) {
    for (let i = 0; i < ESPERAS_AVATAR; i++) {
      if ((await estadoAvatar(id)) !== 'construyendo') break
      await sleep(PAUSA_AVATAR)
    }
  }

  falla = await pasoPlantilla(id)
  if (falla) { await fallarAdaptacion(id, falla); return 'error' }
  falla = await pasoGuion(id)
  if (falla) { await fallarAdaptacion(id, falla); return 'error' }
  // 'saltado' = otro trabajo ya las está generando (reclamo atómico): el plan las muestra al terminar
  // y el check "Escenas" bloquea la aprobación mientras tanto.
  if ((await pasoAnclas(id, sb.storyboard)) === 'error') {
    await fallarAdaptacion(id, (await errorDeAnclas(id)) ?? 'No pudimos preparar las escenas del video. Vuelve a adaptar.')
    return 'error'
  }
  await cerrarAdaptacion(id)
  return 'listo'
}

/** Vueltas del sondeo: 15 s × 240 = 1 h. Si un render tarda más, la vista que relee lo relanza. */
const VUELTAS = 240
const PAUSA_SONDEO = '15s'

/** Sondea KIE hasta que no queda clip en curso. Uno solo por sesión (reclamo atómico). */
export async function sondeoWorkflow(id: string) {
  'use workflow'
  if (!(await pasoReclamarSondeo(id))) return 'ya_hay_sondeo'
  try {
    for (let i = 0; i < VUELTAS; i++) {
      const { enCurso } = await pasoSondear(id)
      if (!enCurso) break
      await sleep(PAUSA_SONDEO)
    }
  } finally {
    await pasoSoltarSondeo(id)
  }
  return 'listo'
}
