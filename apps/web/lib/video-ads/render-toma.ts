// EL RENDER POR TOMA (2026-12-11): un clip por toma, a partir de su imagen ANCLA.
//
// Es el camino de las sesiones CON `tomas_visuales` (anclas.ts). El de siempre —tomas agrupadas en
// lotes de hasta 15 s, avatar + producto como referencias, `buildLotePrompt`— sigue intacto en
// `render-lotes.ts` para las sesiones sin anclas: las guardadas no cambian ni un byte de huella.
//
// Lo que cambia con la toma como unidad:
//   - UNA imagen por clip, el ancla (image-to-video: el clip arranca de ese cuadro). Sin
//     `aspect_ratio`: con una sola imagen KIE lo rechaza y el video hereda el 9:16 del ancla.
//   - El prompt es el movimiento + la línea de voz armada por código (`armarPromptVideo`), en
//     lenguaje natural, sin tiempos ni rótulos. La duración va SOLO en el parámetro `duration`.
//   - Se reusa la forma `Lote` con una toma cada uno: el sondeo, el reintento de un clip, las
//     descargas y `trabajos.ts` siguen indexando "clip n = lotes[n-1]".
//
// ⚠️ Los topes medidos siguen valiendo POR CLIP: 15 s (grok) y 300 caracteres de habla (a 281 dice
// el 100 %, a 577 balbucea). Una toma que los pasa se parte por frases; cada fragmento arranca del
// MISMO ancla, así que el segundo fragmento no empieza en el cuadro exacto donde terminó el primero.
// En el anuncio de la prueba ninguna toma lo pasa (la más larga: 11 s, ~230 caracteres).
import { createHash } from 'crypto'
import type { AdaptedScript, TomaFinal } from './adapt'
import type { VoiceProfile } from './character'
import { CPS_MAX } from './forensic'
import { clampDuration, MAX_DURATION } from './kie'
import { LOTE_MAX_CHARS, type Lote, type LoteImage } from './lotes'
import { armarPromptVideo } from './prompts-toma'
import type { TomaVisual, TomasVisuales } from './anclas'

/** Parte una toma que no entra en un clip, por fin de frase, repartiendo la duración por caracteres. */
export function partirTomaLarga(t: TomaFinal): TomaFinal[] {
  const chars = t.locucion.length
  if (t.duracionSeg <= MAX_DURATION && chars <= LOTE_MAX_CHARS) return [t]
  const frases = t.locucion.match(/[^.!?…]+[.!?…]*\s*/g)?.map((f) => f.trim()).filter(Boolean) ?? [t.locucion]
  const k = Math.max(Math.ceil(t.duracionSeg / MAX_DURATION), Math.ceil(chars / LOTE_MAX_CHARS))
  const meta = chars / k
  const grupos: string[][] = [[]]
  let acumulado = 0
  for (const f of frases) {
    if (grupos[grupos.length - 1].length && acumulado + f.length > meta && grupos.length < k) {
      grupos.push([])
      acumulado = 0
    }
    grupos[grupos.length - 1].push(f)
    acumulado += f.length
  }
  const textos = grupos.map((g) => g.join(' '))
  const total = textos.reduce((n, x) => n + x.length, 0) || 1
  return textos.map((locucion) => ({ ...t, locucion, duracionSeg: Math.max(1, (t.duracionSeg * locucion.length) / total) }))
}

export interface InsumosPorToma {
  lotes: Lote[]
  /** Por lote, en el mismo orden: la toma visual de la que sale (su ancla y su movimiento). */
  visuales: TomaVisual[]
  voz: VoiceProfile
  huella: string
}

/**
 * El reparto en clips del camino por toma: uno por toma, las largas partidas por frase. No necesita
 * las anclas, así que el PLAN (`sesion-vista.ts`) lo muestra antes de que existan: lo que se aprueba
 * es lo que se renderiza.
 */
export function lotesPorToma(tomas: TomaFinal[]): Lote[] {
  return tomas.flatMap((toma) => partirTomaLarga(toma).map((frag) => ({ frag, n: toma.n }))).map(({ frag, n }, i) => ({
    n: i + 1,
    tomas: [{ ...frag, n }],
    duracionSeg: frag.duracionSeg,
    prompt: '',
    taskId: null,
    status: 'idle' as const,
    videoUrl: null,
    failMsg: null,
    scriptHash: null,
  }))
}

export function insumosPorToma(adapted: AdaptedScript, tv: TomasVisuales, voz: VoiceProfile): InsumosPorToma {
  const porN = new Map(tv.tomas.map((t) => [t.n, t]))
  const lotes = lotesPorToma(adapted.tomas)
  const visuales = lotes.map((l) => {
    const visual = porN.get(l.tomas[0].n)
    if (!visual?.ancla) throw new Error(`La toma ${l.tomas[0].n} no tiene su escena. Vuelve a adaptar para prepararla.`)
    return visual
  })
  return { lotes, visuales, voz, huella: huellaPorToma(lotes, visuales, voz) }
}

/** Prompt, duración e imagen de UN clip. La duración con el piso de habla, igual que `promptDeLote`. */
export function promptDeToma(i: number, ins: InsumosPorToma): { prompt: string; durationSec: number; images: LoteImage[] } {
  const lote = ins.lotes[i]
  const visual = ins.visuales[i]
  const toma = lote.tomas[0]
  const durationSec = clampDuration(Math.max(lote.duracionSeg, toma.locucion.length / CPS_MAX))
  const prompt = armarPromptVideo(
    { locucion: toma.locucion.trim(), vozEnOff: visual.vozEnOff, hablante: visual.hablante || undefined },
    visual.promptMovimiento,
    ins.voz,
  )
  return { prompt, durationSec, images: [{ url: visual.ancla!, role: 'el primer cuadro' }] }
}

const SEP = '\u0001'
const num = (n: number) => (Number.isFinite(n) ? String(Math.round(n * 1000) / 1000 + 0) : 'NaN')

/**
 * Huella del camino por toma. Misma regla que `scriptFingerprint` (render-lotes.ts): hashea los
 * INSUMOS en orden fijo, nada del estado mutable del lote. Prefijo propio (`v15-toma`): nunca
 * coincide con una huella del camino por lotes, así que una sesión no puede "reanudar" un render
 * del otro camino.
 */
export function huellaPorToma(lotes: Lote[], visuales: TomaVisual[], voz: VoiceProfile): string {
  const campos: string[] = [
    'v15-toma',
    voz.idioma, voz.varianteRegional, voz.acento, voz.tono, voz.timbre, voz.edadVocal,
    String(lotes.length),
  ]
  lotes.forEach((l, i) => {
    const t = l.tomas[0]
    const v = visuales[i]
    campos.push(String(l.n), num(l.duracionSeg), String(t.n), t.locucion, t.tiempoOriginal, v.ancla ?? '', v.promptMovimiento, String(v.vozEnOff))
    if (v.hablante) campos.push(v.hablante)
  })
  return createHash('sha256').update(campos.join(SEP)).digest('hex')
}
