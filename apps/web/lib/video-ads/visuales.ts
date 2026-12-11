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
import { analizarStoryboard } from './storyboard'
import { escribirPromptsToma, tomasVistas } from './prompts-toma'
import { generarAnclas, TomasVisualesSchema, type DepsAnclas, type Imagen, type TomasVisuales } from './anclas'
import type { VideoSessionResponse } from './types'

type Sesion = Pick<
  VideoSessionResponse,
  'id' | 'reference_video_url' | 'forensic_analysis' | 'adapted' | 'product_scan' | 'product_name' | 'avatar_url' | 'product_url' | 'consistency_block' | 'tomas_visuales'
>

/** Lo que, si cambia, invalida storyboard y prompts: las ventanas de los cortes, el avatar y el producto. */
export function huellaVisual(s: Pick<Sesion, 'forensic_analysis' | 'avatar_url' | 'product_url'>): string {
  const ventanas = (s.forensic_analysis?.cortes ?? []).map((c) => `${c.n}@${c.tiempo}`).join(',')
  return createHash('sha1').update(['v1', ventanas, s.avatar_url ?? '', s.product_url ?? ''].join('|')).digest('hex').slice(0, 16)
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
    generar: (texto, referencias) =>
      imagen({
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
      }),
    subir: (img, nombre) => uploadToStorage(sesionId, img.data, img.mediaType, nombre),
    bajar: (url) => aImagen(url),
  }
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
export async function prepararVisuales(s: Sesion, userId: string | null, deps: DepsAnclas = depsDeProduccion(s.id)): Promise<ResultadoVisuales> {
  if (!s.forensic_analysis || !s.adapted) throw new Error('falta el guion adaptado')
  if (!s.reference_video_url) throw new Error('falta el video de referencia')
  if (!s.avatar_url || !s.product_url) throw new Error('faltan el avatar o la foto del producto')

  const huella = huellaVisual(s)
  let previas = visualesVigentes(s)
  if (!previas) {
    await headStorageFile(s.reference_video_url, MAX_VIDEO_MB * 1024 * 1024)
    const inline = await fetchAsBase64(s.reference_video_url, MAX_VIDEO_MB * 1024 * 1024)
    const storyboard = await analizarStoryboard({ data: Buffer.from(inline.data, 'base64'), mediaType: inline.mimeType }, s.forensic_analysis.cortes)
    await recordGenQuota(s.id, 'video-storyboard', userId)

    const vistas = tomasVistas(s.adapted, s.forensic_analysis.cortes, storyboard)
    const prompts = await escribirPromptsToma({
      tomas: vistas,
      producto: { nombre: s.product_name ?? 'el producto', descripcion: productoFisico(s.product_scan?.productDescription ?? '') },
      personaje: s.consistency_block ?? '',
    })
    await recordGenQuota(s.id, 'video-prompts-toma', userId)
    const porN = new Map(prompts.tomas.map((p) => [p.n, p]))
    previas = {
      version: 1,
      huella,
      storyboard,
      tomas: vistas.map((v) => ({
        n: v.n,
        espacio: v.corte.espacio,
        persona: v.corte.persona,
        producto: v.corte.producto,
        vozEnOff: v.corte.vozEnOff,
        promptImagen: porN.get(v.n)!.promptImagen,
        promptMovimiento: porN.get(v.n)!.promptMovimiento,
        ancla: null,
        anclaModelo: null,
      })),
    }
  }

  const [persona, producto] = await Promise.all([aImagen(s.avatar_url), aImagen(s.product_url)])
  const r = await generarAnclas(previas.tomas, { persona, producto }, deps)
  for (let i = 0; i < r.generadas; i++) await recordGenQuota(s.id, 'video-ancla', userId)
  return { visuales: { ...previas, huella, tomas: r.tomas }, fallidas: r.fallidas, generadas: r.generadas }
}
