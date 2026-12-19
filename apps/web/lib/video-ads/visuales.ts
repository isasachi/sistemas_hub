// LAS TOMAS VISUALES de una sesión: storyboard → prompts de toma → anclas, persistidas en
// `tomas_visuales` (2026-12-11). Es lo que el render por toma necesita antes de crear un solo clip.
//
// Cuánto cuesta y quién lo paga (todo el HUB, nada en KIE): una llamada de video (storyboard), una
// de texto (prompts) y una imagen por ancla distinta (nano-banana-2, ~5-8 por anuncio). El dueño
// aceptó ese costo el 2026-12-11. Nada de esto descuenta créditos: los kinds `video-*` no están en
// `CREDIT_KINDS` (`lib/credits.ts`); queda registrado en `ph_gen_usage` para el admin.
//
// Se puede re-correr: con la misma `huella` (mismas ventanas, mismo avatar, mismo producto) reusa el
// storyboard y los prompts y genera SOLO las anclas que faltan.
import { createHash } from 'crypto'
import { imagen } from '@/lib/ai-sdk'
import { NANO_BANANA_2, NANO_BANANA_PRO } from '@/lib/modelos'
import { fetchAsBase64, headStorageFile, uploadToStorage } from '@/lib/storage'
import { recordGenQuota } from '@/lib/gen-quota'
import { MAX_VIDEO_MB } from './limits'
import { productoFisico } from './lotes'
import { analizarStoryboard, necesitaAvatar, type Storyboard } from './storyboard'
import { escribirPromptsToma, tomasVistas, type PromptsToma } from './prompts-toma'
import { generarAnclas, TomasVisualesSchema, type DepsAnclas, type Imagen, type TomasVisuales } from './anclas'
import { asegurarAnclaVertical } from './vertical'
import type { VideoSessionResponse } from './types'

type Sesion = Pick<
  VideoSessionResponse,
  | 'id' | 'reference_video_url' | 'forensic_analysis' | 'adapted' | 'product_scan' | 'product_name' | 'avatar_url' | 'product_url'
  | 'consistency_block' | 'tomas_visuales' | 'what_it_does' | 'angle'
>

/** Lo que, si cambia, invalida storyboard y prompts: las ventanas de los cortes, el avatar y el producto. */
export function huellaVisual(s: Pick<Sesion, 'forensic_analysis' | 'avatar_url' | 'product_url'>): string {
  const ventanas = (s.forensic_analysis?.cortes ?? []).map((c) => `${c.n}@${c.tiempo}`).join(',')
  return createHash('sha1').update(['v1', ventanas, s.avatar_url ?? '', s.product_url ?? ''].join('|')).digest('hex').slice(0, 16)
}

/** El guion del que salen los prompts (lo que se dice por toma): si cambia al re-adaptar, se rehacen. */
export function huellaGuion(adapted: Pick<NonNullable<Sesion['adapted']>, 'tomas'>): string {
  return createHash('sha1').update(adapted.tomas.map((t) => `${t.n}:${t.locucion.trim()}`).join('|')).digest('hex').slice(0, 16)
}

/** Lo guardado, si sigue valiendo para esta sesión. */
export function visualesVigentes(s: Pick<Sesion, 'tomas_visuales' | 'forensic_analysis' | 'avatar_url' | 'product_url'>): TomasVisuales | null {
  const r = TomasVisualesSchema.safeParse(s.tomas_visuales)
  return r.success && r.data.huella === huellaVisual(s) ? r.data : null
}

/** Las anclas de una sesión, listas para el render: cada toma con su URL. */
export function anclasListas(v: TomasVisuales | null): boolean {
  return !!v && v.tomas.every((t) => !!t.ancla)
}

const aImagen = async (url: string, max = 20 * 1024 * 1024): Promise<Imagen> => {
  const b = await fetchAsBase64(url, max)
  return { data: Buffer.from(b.data, 'base64'), mediaType: b.mimeType }
}

export function depsDeProduccion(sesionId: string): DepsAnclas {
  return {
    generar: async (texto, referencias) => {
      const r = await imagen({
        name: 'video_ancla',
        imagenes: referencias,
        texto,
        aspectRatio: '9:16',
        primarioGoogle: NANO_BANANA_2,
        respaldo: NANO_BANANA_PRO,
        // La etiqueta del producto tiene que quedar como está: la `SPANISH_RULE` manda traducir
        // todo texto de las referencias (mismo motivo que el rebranding).
        reglaIdioma: false,
        maxRetries: 0,
        imageSizeGoogle: '2K',
        timeoutGoogleMs: 60_000,
      })
      const data = await asegurarAnclaVertical(r.data)
      return { data, mediaType: 'image/jpeg', model: r.model }
    },
    subir: (img, nombre) => uploadToStorage(sesionId, img.data, img.mediaType, nombre),
    bajar: (url) => aImagen(url),
  }
}

/** Obtiene el storyboard del video de referencia (llamada de video del hub) y deja constancia en `ph_gen_usage`. */
export async function obtenerStoryboard(
  videoUrl: string,
  cortes: Pick<NonNullable<Sesion['forensic_analysis']>['cortes'][number], 'n' | 'tiempo' | 'dialogo'>[],
  sessionId: string,
  userId: string | null,
): Promise<Storyboard> {
  await headStorageFile(videoUrl, MAX_VIDEO_MB * 1024 * 1024)
  const inline = await fetchAsBase64(videoUrl, MAX_VIDEO_MB * 1024 * 1024)
  const storyboard = await analizarStoryboard({ data: Buffer.from(inline.data, 'base64'), mediaType: inline.mimeType }, cortes)
  await recordGenQuota(sessionId, 'video-storyboard', userId)
  return storyboard
}

/** Los prompts de cada toma para esta sesión, con la adaptación visual (o sin ella: control de la sonda). */
export function promptsParaSesion(s: Sesion, storyboard: TomasVisuales['storyboard'], adaptarVisual = true) {
  return escribirPromptsToma({
    tomas: tomasVistas(s.adapted!, s.forensic_analysis!.cortes, storyboard),
    producto: {
      nombre: s.product_name ?? 'el producto',
      descripcion: productoFisico(s.product_scan?.productDescription ?? ''),
      queHace: s.what_it_does ?? '',
    },
    personaje: s.consistency_block ?? '',
    angulo: s.angle ?? '',
    estilo: storyboard.estilo,
    adaptarVisual,
  })
}

/**
 * Las tomas visuales a partir de los prompts. El producto en cuadro lo decide la escena NUEVA
 * (`muestraProducto`): es lo que manda la foto del producto como referencia del ancla.
 */
export function tomasVisualesDe(s: Sesion, storyboard: TomasVisuales['storyboard'], prompts: PromptsToma): TomasVisuales['tomas'] {
  const porN = new Map(prompts.tomas.map((p) => [p.n, p]))
  return tomasVistas(s.adapted!, s.forensic_analysis!.cortes, storyboard).map((v) => {
    const p = porN.get(v.n)!
    return {
      n: v.n,
      espacio: v.corte.espacio,
      persona: v.corte.persona,
      producto: p.muestraProducto ?? v.corte.producto,
      vozEnOff: v.corte.vozEnOff,
      hablante: v.corte.quienHabla === 'personaje_animado' ? (p.hablante ?? '').trim() : '',
      promptImagen: p.promptImagen,
      promptMovimiento: p.promptMovimiento,
      adaptacion: p.encaja ? '' : p.adaptacion,
      ancla: null,
      anclaModelo: null,
    }
  })
}

export interface ResultadoVisuales {
  visuales: TomasVisuales
  fallidas: number[]
  generadas: number
}

/**
 * Prepara (o completa) las tomas visuales de una sesión. No persiste: devuelve lo que hay que
 * guardar, para que el paso del workflow y la sonda decidan. `deps` se inyecta en los tests.
 */
export async function prepararVisuales(
  s: Sesion,
  userId: string | null,
  deps: DepsAnclas = depsDeProduccion(s.id),
  storyboardYaHecho?: Storyboard,
): Promise<ResultadoVisuales> {
  if (!s.forensic_analysis || !s.adapted) throw new Error('falta el guion adaptado')
  if (!s.reference_video_url) throw new Error('falta el video de referencia')
  if (!s.product_url) throw new Error('falta la foto del producto')

  const huella = huellaVisual(s)
  const guion = huellaGuion(s.adapted)
  let previas = visualesVigentes(s)
  // Otro guion (se volvió a adaptar): el storyboard sirve, los prompts y las anclas no.
  const storyboardConocido = storyboardYaHecho ?? previas?.storyboard ?? null
  if (!s.avatar_url && (!storyboardConocido || necesitaAvatar(storyboardConocido.cortes)))
    throw new Error('falta el avatar del personaje')
  if (previas && previas.huellaGuion !== guion) previas = null
  if (!previas) {
    const storyboard = storyboardConocido ?? await obtenerStoryboard(s.reference_video_url, s.forensic_analysis.cortes, s.id, userId)
    if (!s.avatar_url && necesitaAvatar(storyboard.cortes)) throw new Error('falta el avatar del personaje')
    const prompts = await promptsParaSesion(s, storyboard)
    await recordGenQuota(s.id, 'video-prompts-toma', userId)
    previas = { version: 1, huella, huellaGuion: guion, storyboard, tomas: tomasVisualesDe(s, storyboard, prompts) }
  }

  const [persona, producto] = await Promise.all([
    s.avatar_url ? aImagen(s.avatar_url) : Promise.resolve(null),
    aImagen(s.product_url),
  ])
  const r = await generarAnclas(previas.tomas, { persona, producto }, deps, previas.storyboard.estilo)
  for (let i = 0; i < r.generadas; i++) await recordGenQuota(s.id, 'video-ancla', userId)
  return { visuales: { ...previas, huella, tomas: r.tomas }, fallidas: r.fallidas, generadas: r.generadas }
}
