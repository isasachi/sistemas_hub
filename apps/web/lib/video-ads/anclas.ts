// LAS IMÁGENES ANCLA (2026-12-11): una por toma, de la que arranca el clip.
//
// ⚠️ NO es lo que se revirtió. Las "anclas de pose" de `agents/archivo/video-motores-revertidos.md`
// iban como TERCERA imagen de referencia junto al avatar y el producto: la imagen salía correcta y
// el clip no arrancaba ahí. Acá el ancla es la ÚNICA imagen que recibe el render (image-to-video), y
// trae adentro a la persona y al producto. La prueba del dueño fuera del hub (grok por KIE,
// nano-banana, foto del producto de referencia) respetó el ancla y la voz: n = 1, en off. La sonda
// `scripts/probe-toma-ancla.ts` es la que lo mide dentro del hub antes de cablearlo.
//
// Primario nano-banana-2 y no sunburst: este tipo de anuncio está lleno de encuadres de cuerpo sin
// rostro (una pierna, un brazo, una mano con el producto), y el modelo de imagen de OpenAI los
// rechaza 4/4 por moderación (la "placa de zona" de landing, AGENTS.md). Respaldo nano-banana-pro.
//
// Consistencia: las tomas del mismo ESPACIO reciben el ancla de la primera de ese espacio como
// referencia del lugar (se generan en dos olas), y dos tomas con el mismo texto y las mismas
// referencias comparten ancla (en el anuncio de la prueba, las tomas 2 y 8 eran la misma imagen).
import { z } from 'zod'
import { PERSONA_EN_CUADRO, StoryboardSchema, type EstiloVisual } from './storyboard'

export const TomaVisualSchema = z.object({
  n: z.number(),
  espacio: z.number(),
  persona: z.enum(PERSONA_EN_CUADRO),
  producto: z.boolean(),
  vozEnOff: z.boolean(),
  /** Quién mueve la boca en pantalla cuando habla un objeto o personaje animado (vacío = persona o voz en off). */
  hablante: z.string().catch(''),
  promptImagen: z.string(),
  promptMovimiento: z.string(),
  /**
   * Qué se cambió de la escena del original para que encaje con el producto y la línea nuevos (vacío
   * = se copió). Es lo que se audita de la adaptación visual (2026-12-11).
   */
  adaptacion: z.string().catch(''),
  /** URL del ancla en el bucket; `null` = todavía no se generó (o falló). */
  ancla: z.string().nullable(),
  /** Qué modelo la dibujó: un respaldo silencioso es una cacería de prompts (ley del repo). */
  anclaModelo: z.string().nullable().catch(null),
})
export type TomaVisual = z.infer<typeof TomaVisualSchema>

export const TomasVisualesSchema = z.object({
  version: z.literal(1),
  /** De qué insumos salió (`huellaVisual`): si cambian, storyboard y prompts se rehacen. */
  huella: z.string().catch(''),
  /**
   * De qué guion salieron los prompts (`huellaGuion`). Al volver a ADAPTAR con otro guion se rehacen
   * prompts y anclas (el storyboard se reusa). Editar a mano una línea NO lo mira el render: una
   * corrección de redacción no tiene que cobrar escenas nuevas.
   */
  huellaGuion: z.string().catch(''),
  storyboard: StoryboardSchema,
  tomas: z.array(TomaVisualSchema).min(1),
})
export type TomasVisuales = z.infer<typeof TomasVisualesSchema>

type Referencia = 'persona' | 'producto' | 'lugar'

export interface TrabajoAncla {
  /** Las tomas que usan ESTA imagen (más de una si el texto y las referencias coinciden). */
  tomas: number[]
  /** 1: la primera toma de su espacio; 2: las demás, con el ancla de la ola 1 como lugar. */
  ola: 1 | 2
  referencias: Referencia[]
  /** Para la ola 2: la toma cuya ancla es la referencia del lugar. */
  lugarDe: number | null
  texto: string
}

const LEYENDA: Record<Referencia, string> = {
  persona: 'la persona: su cara, su cuerpo, su piel y su ropa son exactamente estos',
  producto: 'el producto: cópialo idéntico, con su forma, sus colores y su etiqueta tal como están',
  lugar: 'el lugar: es el mismo sitio, con la misma luz y los mismos objetos',
}

const CIERRE_ANCLA: Record<EstiloVisual, string> = {
  foto: 'Fotografía real, vertical, tomada con un teléfono. Solo lo que está descrito: no agregues personas, objetos, texto, subtítulos ni logos que no estén en esta descripción o en el producto.',
  animacion_3d: 'Escena vertical de animación 3D estilo película animada. Solo lo que está descrito: no agregues personas, objetos, texto, subtítulos ni logos que no estén en esta descripción o en el producto.',
  motion_graphics: 'Escena vertical de motion graphics 3D. Solo lo que está descrito: no agregues personas, objetos, texto, subtítulos ni logos que no estén en esta descripción o en el producto.',
}

/** El texto que recibe el generador: leyenda de las referencias (código) + la escena (modelo). */
export function textoDeAncla(promptImagen: string, referencias: Referencia[], estilo: EstiloVisual = 'foto'): string {
  const leyenda = referencias.map((r, i) => `Imagen ${i + 1}: ${LEYENDA[r]}.`)
  return [
    ...(leyenda.length ? [leyenda.join('\n')] : []),
    promptImagen.trim(),
    // Sonda A/B sobre bb530417 (2026-12-11): una taza blanca que ningún texto pedía apareció en un
    // ancla y pasó a otra por la referencia de lugar.
    CIERRE_ANCLA[estilo],
  ].join('\n\n')
}

/** Qué imágenes hay que generar y en qué orden. Puro. Salta las tomas que ya tienen ancla. */
export function planAnclas(
  tomas: TomaVisual[],
  opts: { estilo?: EstiloVisual; conPersona?: boolean } = {},
): TrabajoAncla[] {
  const { estilo = 'foto', conPersona = true } = opts
  const primeraDe = new Map<number, number>()
  for (const t of tomas) if (!primeraDe.has(t.espacio)) primeraDe.set(t.espacio, t.n)

  const trabajos = new Map<string, TrabajoAncla>()
  for (const t of tomas) {
    if (t.ancla) continue
    const llevaPersona = conPersona ? t.persona !== 'ninguna' : t.persona === 'rostro'
    const propias: Referencia[] = [
      ...(llevaPersona ? (['persona'] as const) : []),
      ...(t.producto ? (['producto'] as const) : []),
    ]
    // Mismo texto, mismas referencias propias y mismo espacio = la misma imagen, sea cual sea la ola
    // de la toma que llega después (en el anuncio de la prueba, la 8 repite la 2).
    const clave = `${t.espacio}|${propias.join(',')}|${t.promptImagen.trim().replace(/\s+/g, ' ').toLowerCase()}`
    const ya = trabajos.get(clave)
    if (ya) { ya.tomas.push(t.n); continue }
    const lugarDe = primeraDe.get(t.espacio)!
    // Si la primera del espacio ya tiene ancla (reintento), esta igual es ola 2: copia ese lugar.
    const ola: 1 | 2 = lugarDe === t.n ? 1 : 2
    const referencias: Referencia[] = [...propias, ...(ola === 2 ? (['lugar'] as const) : [])]
    trabajos.set(clave, { tomas: [t.n], ola, referencias, lugarDe: ola === 2 ? lugarDe : null, texto: textoDeAncla(t.promptImagen, referencias, estilo) })
  }
  return [...trabajos.values()].sort((a, b) => a.ola - b.ola)
}

export interface Imagen { data: Buffer; mediaType: string }

export interface DepsAnclas {
  /** Genera UNA imagen 9:16. En producción, `imagen()` de `lib/ai-sdk.ts` con nano-banana-2. */
  generar: (texto: string, referencias: Imagen[]) => Promise<Imagen & { model: string }>
  /** Sube al bucket y devuelve la URL pública. */
  subir: (img: Imagen, nombre: string) => Promise<string>
  /** Baja una imagen ya subida (el ancla de la ola 1, como referencia del lugar). */
  bajar: (url: string) => Promise<Imagen>
}

/**
 * Genera las anclas que faltan. Devuelve las tomas con sus URLs y la lista de las que fallaron
 * (los dos modelos): esas quedan en `null`, y un reintento genera SOLO esas.
 */
export async function generarAnclas(
  tomas: TomaVisual[],
  refs: { persona: Imagen | null; producto: Imagen | null },
  deps: DepsAnclas,
  estilo: EstiloVisual = 'foto',
): Promise<{ tomas: TomaVisual[]; fallidas: number[]; generadas: number }> {
  const porN = new Map(tomas.map((t) => [t.n, { ...t }]))
  const fallidas: number[] = []
  let generadas = 0
  const plan = planAnclas(tomas, { estilo, conPersona: !!refs.persona })

  const correr = async (tr: TrabajoAncla) => {
    try {
      const imagenes: Imagen[] = []
      for (const r of tr.referencias) {
        if (r === 'lugar') {
          const url = porN.get(tr.lugarDe!)?.ancla
          if (!url) throw new Error(`la toma ${tr.lugarDe} no tiene ancla para dar el lugar`)
          imagenes.push(await deps.bajar(url))
        } else {
          const img = refs[r]
          if (!img) throw new Error(`falta la imagen de ${r}`)
          imagenes.push(img)
        }
      }
      const img = await deps.generar(tr.texto, imagenes)
      const url = await deps.subir(img, `ancla-${tr.tomas[0]}`)
      generadas++
      for (const n of tr.tomas) Object.assign(porN.get(n)!, { ancla: url, anclaModelo: img.model })
    } catch (e) {
      console.warn(`[video-ads/anclas] tomas ${tr.tomas.join(', ')}: no salió el ancla`, e)
      fallidas.push(...tr.tomas)
    }
  }

  await Promise.all(plan.filter((t) => t.ola === 1).map(correr))
  await Promise.all(plan.filter((t) => t.ola === 2).map(correr))
  return { tomas: tomas.map((t) => porN.get(t.n)!), fallidas: fallidas.sort((a, b) => a - b), generadas }
}
