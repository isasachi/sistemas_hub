// LOS PROMPTS DE CADA TOMA (2026-12-11): de lo que se ve en el anuncio ajeno (storyboard) a lo que
// se le pide a los modelos para el producto del usuario.
//
// Por toma salen tres cosas, y solo dos las redacta un modelo:
//   - `promptImagen`: la imagen ANCLA, autónoma (la lee un generador de imagen que no conoce ningún
//     video). La redacta el modelo; el código le pega la leyenda de las imágenes de referencia.
//   - `promptMovimiento`: lo que pasa a partir de esa imagen. La redacta el modelo.
//   - la línea de VOZ, que la arma el CÓDIGO ("La joven está diciendo: «…»" / "La voz en off
//     dice: «…»"): la locución ya es texto exacto y quién habla sale de datos (storyboard y perfil
//     vocal). Ningún modelo tiene que reescribirla, así que ninguno puede parafrasearla.
//
// El modelo REDACTA, el código VERIFICA: `correccionDeFugas` le devuelve nombrada cualquier fuente
// ("el video original") o tiempo ("durante 3 segundos") y se reintenta. La duración del clip NO va
// en el texto: va en el parámetro `duration` del render.
import { z } from 'zod'
import type { AdaptedScript } from './adapt'
import type { VoiceProfile } from './character'
import { VOZ_ESTANDAR, type PerfilVocal } from './character'
import type { Storyboard, StoryboardCorte } from './storyboard'
import type { Corte } from './forensic'
import { correccionDeFugas, fugasDeEncuadre, fugasDeEscenario, fugasDeGrafico } from './autonomo'
import { callVideoAds } from './llm'

/** Lo que el modelo devuelve, en `required` (AI SDK). */
export const PromptsTomaOut = z.object({
  tomas: z.array(z.object({
    n: z.number(),
    promptImagen: z.string(),
    promptMovimiento: z.string(),
  })),
})
export const PromptsTomaSchema = z.object({
  tomas: z.array(z.object({
    n: z.number(),
    promptImagen: z.string().trim().min(1),
    promptMovimiento: z.string().trim().min(1),
  })).min(1),
})
export type PromptsToma = z.infer<typeof PromptsTomaSchema>

/** La toma del guion adaptado con lo que se ve en su corte. */
export interface TomaVista {
  n: number
  locucion: string
  duracionSeg: number
  corte: StoryboardCorte
}

/** Empareja cada toma del guion con su corte del storyboard (por la ventana del forense). */
export function tomasVistas(adapted: AdaptedScript, cortes: Pick<Corte, 'n' | 'tiempo'>[], storyboard: Storyboard): TomaVista[] {
  const nDeTiempo = new Map(cortes.map((c) => [c.tiempo, c.n]))
  const porN = new Map(storyboard.cortes.map((c) => [c.n, c]))
  return adapted.tomas.map((t) => {
    const corte = porN.get(nDeTiempo.get(t.tiempoOriginal) ?? -1)
    if (!corte) throw new Error(`la toma ${t.n} (${t.tiempoOriginal}) no tiene corte en el storyboard`)
    return { n: t.n, locucion: t.locucion.trim(), duracionSeg: t.duracionSeg, corte }
  })
}

export function buildPromptsTomaInstruction(input: {
  tomas: TomaVista[]
  producto: { nombre: string; descripcion: string }
  personaje: string
}): string {
  const { tomas, producto, personaje } = input
  return [
    'Vas a escribir, para cada toma de un anuncio vertical, dos textos que leerán dos generadores',
    'distintos. Ninguno de los dos sabe que este anuncio sale de otro: cada texto tiene que',
    'entenderse SOLO, como si fuera la única instrucción que reciben.',
    '',
    'EL PRODUCTO del anuncio es el del usuario, siempre — donde la toma muestre un producto, es este:',
    `  ${producto.nombre}: ${producto.descripcion}`,
    '',
    'LA PERSONA del anuncio, siempre que aparezca (entera o en parte: manos, piernas, brazos):',
    `  ${personaje}`,
    '',
    'LAS TOMAS — qué se ve al arrancar cada una y qué pasa después:',
    ...tomas.flatMap((t) => [
      `  toma ${t.n} · lugar ${t.corte.espacio}${t.corte.producto ? ' · se ve el producto' : ''}${
        t.corte.persona === 'rostro' ? ' · se ve la cara de la persona' : t.corte.persona === 'sin_rostro' ? ' · se ve parte de la persona, sin su cara' : ' · no se ve a nadie'
      }`,
      `    al arrancar: ${t.corte.primerCuadro}`,
      `    después: ${t.corte.movimiento}`,
    ]),
    '',
    '`promptImagen`: una fotografía vertical que es el PRIMER cuadro de la toma. Describe el encuadre,',
    'quién o qué está en cuadro y cómo, lo que tiene en las manos, los objetos, el lugar y la luz.',
    'Cambia el producto que se vea por el del usuario, y a la persona por la de arriba. Las tomas con',
    'el mismo número de lugar ocurren en el MISMO sitio: descríbelo con las mismas palabras en todas,',
    'cambiando solo lo que de verdad cambia entre ellas. No describas la cara de la persona.',
    'Es una foto de la escena filmada: sin textos, subtítulos, flechas, stickers ni imágenes pegadas',
    'encima (nada de cuadros comparativos), aunque la descripción de la toma los mencione.',
    '',
    '`promptMovimiento`: lo que pasa A PARTIR de esa imagen, en orden: lo que hacen las manos y el',
    'cuerpo, lo que pasa con el producto y si la cámara se mueve. Solo lo que pasa en la toma; nada',
    'inventado. No escribas lo que se dice: la voz la agrega el sistema.',
    // Medido en la sonda P10 (2026-12-11, toma 7 de 8c50ac34, 2/2 draws): "pasa a tomar el bote en
    // primer plano … a la cámara" sobre un ancla que es un REFLEJO en el espejo — grok sacó a la
    // persona del espejo y rearmó el baño a mitad del clip. El ancla ES el encuadre del clip entero.
    'El movimiento ocurre DENTRO del encuadre de esa imagen, de principio a fin: el mismo plano, el',
    'mismo lugar y, si la persona se ve en un espejo, sigue siendo un reflejo. No nombres planos ni',
    'acercamientos ni pases a otra cosa: describe solo lo que hacen el cuerpo, las manos y el producto.',
    // Sonda P10, ronda 2 (2026-12-11): "…reflejada en el espejo circular" en el movimiento hizo
    // derivar el fondo a OTRO baño (lo medido en video-ads.md: describir el lugar en el prompt de
    // video lo cambia). ⚠️ NO se exige decir de quién es la mano: "La mano toma con firmeza el
    // tarro…" dio el clip que el dueño juzgó PERFECTO (toma 7, ronda 2, 2/2); la regla que lo
    // prohibía salió de una mala lectura y se quitó.
    'No describas el lugar ni cómo son los objetos: eso ya está en la imagen. Nombra el objeto con',
    'una palabra (el tarro, el espejo, el lavabo) y escribe solo lo que cambia.',
    '',
    'En los dos: español, lenguaje natural, sin marcas de tiempo, sin duraciones, sin numerar tomas,',
    'sin jerga técnica y sin nombrar ningún otro video ni de dónde sale la escena.',
    '',
    'Devuelve un elemento por toma, con su mismo `n`.',
  ].join('\n')
}

/** Cada toma con sus dos textos, autónomos y sin tiempos, y sin la locución citada. */
export function verificarPromptsToma(p: PromptsToma, tomas: Pick<TomaVista, 'n'>[]): string | null {
  const vistos = new Set(p.tomas.map((t) => t.n))
  const faltan = tomas.filter((t) => !vistos.has(t.n)).map((t) => t.n)
  const fugas = p.tomas.map((t) =>
    correccionDeFugas({ [`toma ${t.n} promptImagen`]: t.promptImagen, [`toma ${t.n} promptMovimiento`]: t.promptMovimiento }, { tiempo: true }),
  ).filter(Boolean) as string[]
  const graficos = p.tomas.flatMap((t) => {
    const g = fugasDeGrafico(t.promptImagen)
    return g.length ? [`toma ${t.n} promptImagen: describe un gráfico de edición ("${g[0]}"); es una foto de la escena filmada, sin nada pegado encima`] : []
  })
  const encuadre = p.tomas.flatMap((t) => {
    const c = fugasDeEncuadre(t.promptMovimiento)
    return c.length ? [`toma ${t.n} promptMovimiento: "${c[0]}" cambia el encuadre; el movimiento ocurre dentro del plano de la imagen, sin nombrar planos ni pasar a otra cosa`] : []
  })
  const escenario = p.tomas.flatMap((t) => {
    const e = fugasDeEscenario(t.promptMovimiento)
    return e.length ? [`toma ${t.n} promptMovimiento: "${e[0]}" describe cómo es el lugar o el objeto; eso ya está en la imagen, nómbralo con una palabra`] : []
  })
  const citas = p.tomas
    .filter((t) => /["“”«»]/.test(t.promptMovimiento))
    .map((t) => `toma ${t.n} promptMovimiento: no cites lo que se dice; la voz la agrega el sistema`)
  const problemas = [
    ...(faltan.length ? [`faltan las tomas ${faltan.join(', ')}`] : []),
    ...fugas.map((f) => f.replace(/^Corrige y devuelve el JSON completo:\n- /, '')),
    ...graficos,
    ...encuadre,
    ...escenario,
    ...citas,
  ]
  return problemas.length ? `Corrige y devuelve el JSON completo:\n- ${problemas.join('\n- ')}` : null
}

// ─── La línea de voz, armada por código ──────────────────────────────────────

const SUJETO: Record<PerfilVocal, string> = {
  'mujer-joven': 'La joven',
  'mujer-mayor': 'La mujer',
  'varon-joven': 'El joven',
  'varon-mayor': 'El hombre',
}

/** El perfil vocal del personaje, leído de su `VoiceProfile` guardado (tono, timbre y edad lo delatan). */
export function perfilDe(voz: VoiceProfile): PerfilVocal {
  const hallado = (Object.entries(VOZ_ESTANDAR) as [PerfilVocal, VoiceProfile][]).find(
    ([, v]) => v.tono === voz.tono && v.timbre === voz.timbre && v.edadVocal === voz.edadVocal,
  )
  return hallado?.[0] ?? 'mujer-joven'
}

/** Lo único que la voz necesita saber de la toma. */
export interface VozDeToma { locucion: string; vozEnOff: boolean }

/**
 * La voz EN CÁMARA describe la BOCA como un hecho visible ("mueve los labios y dice en voz alta"):
 * medido en la sonda P10, con "La joven está diciendo: «…»" en un párrafo aparte grok renderizó voz en
 * off en 2 de 4 clips en cámara. En difusión pesa lo que describe la escena, no un rótulo de quién
 * habla; por eso `armarPromptVideo` la pega al movimiento, en el mismo párrafo.
 */
export function lineaDeVoz(toma: VozDeToma, voz: VoiceProfile): string {
  if (!toma.locucion) return 'Nadie habla.'
  const como = [voz.acento ? `con acento ${voz.acento.replace(/^español\s+/i, '')}` : '', `voz ${voz.tono.toLowerCase()}`]
    .filter(Boolean).join(', ')
  if (toma.vozEnOff) return `La voz en off dice: "${toma.locucion}" (en español, ${como}).`
  const sujeto = SUJETO[perfilDe(voz)].toLowerCase()
  return `Mientras tanto ${sujeto} mueve los labios y dice en voz alta, en español y ${como}: "${toma.locucion}"`
}

/** El prompt que va al render de UNA toma: movimiento + voz + sin texto en pantalla. Sin tiempos. */
export function armarPromptVideo(toma: VozDeToma, promptMovimiento: string, voz: VoiceProfile): string {
  const movimiento = promptMovimiento.trim()
  const voz_ = lineaDeVoz(toma, voz)
  // En cámara la voz va EN el párrafo del movimiento (es parte de lo que se ve); en off y sin habla,
  // aparte: es lo que se oye, no lo que hace la persona.
  const enCamara = !!toma.locucion && !toma.vozEnOff
  const cuerpo = enCamara ? [`${movimiento.replace(/\.?$/, '.')} ${voz_}`] : [movimiento, voz_]
  return [...cuerpo, 'Sin texto ni subtítulos en pantalla.'].join('\n\n')
}

// ─── La llamada ──────────────────────────────────────────────────────────────

/** Redacta los dos textos de cada toma con el par del hub, verificados por código. */
export async function escribirPromptsToma(input: Parameters<typeof buildPromptsTomaInstruction>[0]): Promise<PromptsToma> {
  const p = await callVideoAds(
    'prompts_toma',
    PromptsTomaOut,
    PromptsTomaSchema,
    [{ text: buildPromptsTomaInstruction(input) }],
    (x) => verificarPromptsToma(x, input.tomas),
  )
  const resto = verificarPromptsToma(p, input.tomas)
  // Agotados los reintentos: una toma que FALTA no tiene con qué generarse; una fuga en el texto es
  // peor prompt pero prompt al fin, y se loguea.
  if (resto && /faltan las tomas/.test(resto)) throw new Error(`prompts de toma incompletos: ${resto}`)
  if (resto) console.warn('[video-ads/prompts-toma] quedan fugas tras los reintentos:', resto)
  return p
}
