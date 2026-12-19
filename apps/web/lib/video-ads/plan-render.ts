// QUÉ CAMINO RENDERIZA UNA SESIÓN — una sola decisión para `generarLotes`, `rehacerLote` y el plan
// de la vista (2026-12-11). Dos copias de esta regla son la forma más fácil de que un clip re-hecho
// salga por otro camino que sus hermanos.
//
//   - Sesión CON `tomas_visuales` (las adaptadas desde el refactor): un clip por toma desde su ancla
//     (`render-toma.ts`, huella `v15-toma`).
//   - Sesión SIN él (todas las guardadas antes): lotes con avatar + producto (`render-lotes.ts`,
//     huella v14), intacto.
//
// Es un interruptor por DATOS, no por entorno (AGENTS.md: "no hay escapes globales").
import type { AdaptedScript, TomaFinal } from './adapt'
import type { VoiceProfile } from './character'
import type { Corte } from './forensic'
import { groupIntoLotes, type Lote, type LoteImage } from './lotes'
import { insumosDeRender, promptDeLote } from './render-lotes'
import { insumosPorToma, lotesPorToma, promptDeToma } from './render-toma'
import { anclasListas, visualesVigentes } from './visuales'
import { necesitaAvatar } from './storyboard'
import type { VideoSessionResponse } from './types'

export interface PlanDeRender {
  camino: 'lotes' | 'toma'
  /** Los clips, en orden, sin estado de render. */
  lotes: Lote[]
  huella: string
  /** Prompt, duración e imágenes del clip `i` (0-based). Lanza con el motivo en español. */
  armar(i: number): { prompt: string; durationSec: number; images: LoteImage[] }
}

/** ¿Esta sesión va por el camino por toma? Basta con que tenga `tomas_visuales`. */
export const vaPorToma = (s: Pick<VideoSessionResponse, 'tomas_visuales'>) => s.tomas_visuales != null

/** El reparto en clips para MOSTRAR el plan (no necesita anclas ni imágenes). */
export function lotesDelPlan(s: Pick<VideoSessionResponse, 'tomas_visuales'>, tomas: TomaFinal[], cortes: Corte[]): Lote[] {
  return vaPorToma(s) ? lotesPorToma(tomas) : groupIntoLotes(tomas, cortes)
}

type Sesion = Pick<
  VideoSessionResponse,
  'avatar_url' | 'character_url' | 'product_url' | 'product_scan' | 'forensic_analysis' | 'tomas_visuales'
>

export function planDeRender(session: Sesion, adapted: AdaptedScript, voz: VoiceProfile): PlanDeRender {
  if (vaPorToma(session)) {
    const tv = visualesVigentes(session)
    if (!tv) throw new Error('Las escenas del video son de otro personaje u otro producto. Vuelve a adaptar para prepararlas de nuevo.')
    if (!anclasListas(tv)) throw new Error('Faltan escenas por preparar. Vuelve a adaptar para terminarlas.')
    if (necesitaAvatar(tv.tomas) && !(session.avatar_url ?? session.character_url))
      throw new Error('Falta el avatar del personaje. Vuelve a adaptar para crearlo.')
    const ins = insumosPorToma(adapted, tv, voz)
    return { camino: 'toma', lotes: ins.lotes, huella: ins.huella, armar: (i) => promptDeToma(i, ins) }
  }
  const ins = insumosDeRender(session, adapted, voz)
  return {
    camino: 'lotes',
    lotes: ins.agrupados,
    huella: ins.huella,
    armar: (i) => ({ ...promptDeLote(ins.agrupados[i], ins.camaras[i], ins), images: ins.images }),
  }
}
