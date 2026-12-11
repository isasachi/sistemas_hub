// EL MONTAJE: el orden y los recortes de los clips en el video final (editor de la vista, 2026-12-11).
// PURO: sin base, sin red y sin Node — lo usa también el editor en el navegador.
//
// Un montaje es una lista ORDENADA de segmentos `{ clip, desde, hasta }` (clip 1-based, segundos
// dentro de ese clip). Un clip puede aparecer más de una vez (cortarlo en dos y separar las
// partes) o ninguna (sacarlo del video). Sin montaje guardado, el video es el de siempre: todos los
// clips en orden y enteros.
//
// Se guarda en `video_sessions.montaje` (migración 20261211000002) y NO toca `lotes`: la huella del
// render y el reintento de un clip indexan por lote, y el montaje es solo cómo se pegan.
import { z } from 'zod'

export const SegmentoSchema = z.object({
  clip: z.number().int().min(1),
  desde: z.number().min(0),
  hasta: z.number().positive(),
})
export type Segmento = z.infer<typeof SegmentoSchema>
export const MontajeSchema = z.array(SegmentoSchema).min(1).max(60)

/** El segmento más corto que se acepta: por debajo, un corte es un parpadeo de 2-3 fotogramas. */
export const SEGMENTO_MIN_SEG = 0.3
/** Margen sobre la duración pedida: el mp4 de grok dura `duration` + ~1 fotograma. */
const TOLERANCIA_SEG = 0.1
/** Un recorte de menos que esto no es un recorte (ruido de la línea de tiempo). */
const EPS = 0.05

export function montajePorDefecto(duraciones: number[]): Segmento[] {
  return duraciones.map((d, i) => ({ clip: i + 1, desde: 0, hasta: d }))
}

/** El motivo en español si el montaje no se puede armar con estos clips, o null. */
export function validarMontaje(m: Segmento[], duraciones: number[]): string | null {
  if (!m.length) return 'El video quedó vacío. Deja al menos un clip.'
  for (const [i, s] of m.entries()) {
    const d = duraciones[s.clip - 1]
    if (d === undefined) return `El clip ${s.clip} no existe en este video. Recarga la página.`
    if (s.hasta > d + TOLERANCIA_SEG) return `El tramo ${i + 1} termina después del final del clip ${s.clip}.`
    if (s.hasta - s.desde < SEGMENTO_MIN_SEG) return `El tramo ${i + 1} es demasiado corto. Déjalo de al menos ${SEGMENTO_MIN_SEG} s o quítalo.`
  }
  return null
}

/** ¿Algún segmento recorta su clip? Reordenar o repetir clips enteros se pega sin recodificar. */
export function hayRecortes(m: Segmento[], duraciones: number[]): boolean {
  return m.some((s) => s.desde > EPS || s.hasta < (duraciones[s.clip - 1] ?? 0) - EPS)
}

export function duracionMontaje(m: Segmento[]): number {
  return m.reduce((n, s) => n + (s.hasta - s.desde), 0)
}

/**
 * El texto que identifica el video unido: los clips (sus URLs) y cómo se pegan. Su hash es la clave
 * del archivo cacheado en el bucket; sin montaje es el mismo texto que antes del editor, así que los
 * unidos ya guardados se siguen reusando.
 */
export function claveDelUnido(urls: string[], m: Segmento[] | null): string {
  const base = urls.join('|')
  return m ? `${base}#${m.map((s) => `${s.clip}:${s.desde.toFixed(2)}-${s.hasta.toFixed(2)}`).join(',')}` : base
}
