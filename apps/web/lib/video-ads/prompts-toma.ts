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
import type { EstiloVisual, Storyboard, StoryboardCorte } from './storyboard'
import type { Corte } from './forensic'
import { correccionDeFugas, fugasDeEncuadre, fugasDeEscenario, fugasDeGrafico } from './autonomo'
import { callVideoAds } from './llm'

/**
 * Lo que el modelo devuelve, en `required` (AI SDK). El orden es el de llenado: PRIMERO decide si la
 * escena del original sirve para el producto y la línea nuevos (`encaja`, `adaptacion`,
 * `muestraProducto`) y DESPUÉS escribe los dos textos con esa decisión tomada.
 */
export const PromptsTomaOut = z.object({
  tomas: z.array(z.object({
    n: z.number(),
    encaja: z.boolean(),
    adaptacion: z.string(),
    cambiaLugar: z.boolean(),
    muestraProducto: z.boolean(),
    promptImagen: z.string(),
    promptMovimiento: z.string(),
    hablante: z.string(),
  })),
})
/** El brazo de CONTROL de la sonda: la instrucción sin adaptación visual (la de antes del 2026-12-11). */
export const PromptsTomaOutCopia = z.object({
  tomas: z.array(z.object({ n: z.number(), promptImagen: z.string(), promptMovimiento: z.string() })),
})
export const PromptsTomaSchema = z.object({
  tomas: z.array(z.object({
    n: z.number(),
    // Defaults de la copia literal: lo guardado antes de la adaptación visual (y el brazo de control).
    encaja: z.boolean().catch(true),
    adaptacion: z.string().catch(''),
    cambiaLugar: z.boolean().catch(false),
    muestraProducto: z.boolean().nullable().catch(null),
    promptImagen: z.string().trim().min(1),
    promptMovimiento: z.string().trim().min(1),
    hablante: z.string().catch(''),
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
export function tomasVistas(adapted: AdaptedScript, cortes: Pick<Corte, 'n' | 'tiempo'>[], storyboard: Pick<Storyboard, 'cortes'>): TomaVista[] {
  const nDeTiempo = new Map(cortes.map((c) => [c.tiempo, c.n]))
  const porN = new Map(storyboard.cortes.map((c) => [c.n, c]))
  return adapted.tomas.map((t) => {
    const corte = porN.get(nDeTiempo.get(t.tiempoOriginal) ?? -1)
    if (!corte) throw new Error(`la toma ${t.n} (${t.tiempoOriginal}) no tiene corte en el storyboard`)
    return { n: t.n, locucion: t.locucion.trim(), duracionSeg: t.duracionSeg, corte }
  })
}

/**
 * ADAPTAR LO QUE SE VE (2026-12-11, pedido del dueño): las anclas salían "extrañas" porque se copiaba
 * la escena del anuncio ajeno y solo se cambiaban el producto y la persona — un tarro de creatina
 * metido en una escena de otro tipo de producto. Decisión del dueño: se CONSERVA siempre la
 * estructura del plano (tipo de plano, encuadre, ángulo, movimiento de cámara, si hay cara, una parte
 * de la persona o nadie) y el CONTENIDO (acción, objetos, lugar) se adapta SOLO si no encaja con el
 * producto o con lo que se dice en la toma.
 *
 * ⚠️ Sin ejemplos con forma de valor ("depilarse → tomar creatina"): un anti-ejemplo con forma de
 * valor es una plantilla que rellenar (ley del repo).
 */
const ADAPTAR = [
  'ADAPTAR LO QUE SE VE — PRIMERO, EN CADA TOMA, DECIDE SI LA ESCENA SIRVE PARA ESTE PRODUCTO:',
  'Cada toma conserva SIEMPRE su estructura: el tipo de plano, el encuadre, el ángulo, si la cámara se',
  'mueve, y si en cuadro hay una cara, solo una parte de la persona o nadie. Lo que pasa DENTRO de ese',
  'plano —la acción, los objetos y el lugar— se copia si tiene sentido con este producto y con lo que',
  'se dice en esa toma. Si pertenece a otro tipo de producto o contradice lo que se dice, reemplázalo',
  'por la escena que cumple el MISMO papel en el anuncio (mostrar el problema, el uso, el resultado, la',
  'prueba) para este producto, dentro de la misma estructura. Lo que se ve tiene que acompañar lo que',
  'se dice en esa toma.',
  '`encaja`: true si la escena de la toma sirve tal cual (cambiando solo el producto y la persona).',
  '`adaptacion`: si no encaja, una frase con qué cambiaste y por qué; vacío si encaja.',
  // Sonda A/B sobre bb530417 (2026-12-11): una habitación "con una puerta de madera" que servía
  // igual para el producto nuevo salió reescrita como "baño moderno con azulejos claros" en las 8
  // tomas. El lugar es parte de lo que se COPIA cuando encaja.
  '`cambiaLugar`: true SOLO si el lugar mismo no sirve para este producto. Si sirve, el lugar se',
  'describe con lo que dice la escena del anuncio de referencia, aunque cambies la acción o los objetos.',
  'Si cambias el lugar de una toma, cámbialo igual en todas las tomas con el mismo número de lugar.',
  '`muestraProducto`: true si en la escena que vas a describir se ve el producto.',
  '',
]

const PROMPT_IMAGEN_POR_ESTILO: Record<EstiloVisual, string[]> = {
  foto: [
    '`promptImagen`: una fotografía vertical que es el PRIMER cuadro de la toma. Describe el encuadre,',
    'quién o qué está en cuadro y cómo, lo que tiene en las manos, los objetos, el lugar y la luz.',
    'Cambia el producto que se vea por el del usuario, y a la persona por la de arriba. Las tomas con',
    'el mismo número de lugar ocurren en el MISMO sitio: descríbelo con las mismas palabras en todas,',
    'cambiando solo lo que de verdad cambia entre ellas. No describas la cara de la persona.',
    'Es una foto de la escena filmada: sin textos, subtítulos, flechas, stickers ni imágenes pegadas',
    'encima (nada de cuadros comparativos), aunque la descripción de la toma los mencione.',
  ],
  animacion_3d: [
    '`promptImagen`: una escena vertical de animación 3D estilo película animada que es el PRIMER cuadro',
    'de la toma. Si habla un objeto o personaje animado en cuadro, descríbelo con ojos, boca y expresión',
    'animada. Cambia el producto que se vea —o sus ingredientes o piezas animadas— por el del usuario.',
    'Las tomas con el mismo número de lugar ocurren en el MISMO sitio: descríbelo con las mismas palabras',
    'en todas, cambiando solo lo que de verdad cambia entre ellas. Sin textos, subtítulos, flechas,',
    'stickers ni imágenes pegadas encima (nada de cuadros comparativos), aunque la descripción de la toma los mencione.',
  ],
  motion_graphics: [
    '`promptImagen`: una escena vertical de motion graphics 3D limpia y publicitaria que es el PRIMER',
    'cuadro de la toma: el producto del usuario sobre fondos de color o degradados con formas geométricas',
    'y, cuando corresponda, piezas animadas o en vista explotada. Las tomas con el mismo número de lugar',
    'comparten el MISMO fondo y estilo: descríbelos con las mismas palabras en todas, cambiando solo lo',
    'que de verdad cambia entre ellas. Sin textos, subtítulos, flechas, stickers ni imágenes pegadas',
    'encima (nada de cuadros comparativos), aunque la descripción de la toma los mencione.',
  ],
}

export function buildPromptsTomaInstruction(input: {
  tomas: TomaVista[]
  producto: { nombre: string; descripcion: string; queHace?: string }
  personaje: string
  /** El ángulo del anuncio nuevo: orienta qué escena "cumple el mismo papel". */
  angulo?: string
  /** El estilo visual detectado por el storyboard. Default: `'foto'`. */
  estilo?: EstiloVisual
  /** `false` = el brazo de control de la sonda: copia la escena, sin la línea adaptada ni la decisión. */
  adaptarVisual?: boolean
}): string {
  const { tomas, producto, personaje, angulo, estilo = 'foto', adaptarVisual = true } = input
  return [
    ...(adaptarVisual ? ADAPTAR : []),
    'Vas a escribir, para cada toma de un anuncio vertical, dos textos que leerán dos generadores',
    'distintos. Ninguno de los dos sabe que este anuncio sale de otro: cada texto tiene que',
    'entenderse SOLO, como si fuera la única instrucción que reciben.',
    '',
    'EL PRODUCTO del anuncio es el del usuario, siempre — donde la toma muestre un producto, es este:',
    `  ${producto.nombre}: ${producto.descripcion}`,
    ...(adaptarVisual && producto.queHace ? [`  Para qué sirve: ${producto.queHace}`] : []),
    ...(adaptarVisual && angulo ? [`  Ángulo del anuncio: ${angulo}`] : []),
    '',
    ...(personaje.trim()
      ? [
          'LA PERSONA del anuncio, siempre que aparezca (entera o en parte: manos, piernas, brazos):',
          `  ${personaje}`,
          '',
        ]
      : []),
    adaptarVisual
      ? 'LAS TOMAS — la escena del anuncio de referencia (es la ESTRUCTURA: al arrancar y después) y lo que se dice en el anuncio nuevo:'
      : 'LAS TOMAS — qué se ve al arrancar cada una y qué pasa después:',
    ...tomas.flatMap((t) => [
      `  toma ${t.n} · lugar ${t.corte.espacio}${t.corte.producto ? ' · se ve el producto' : ''}${
        t.corte.persona === 'rostro' ? ' · se ve la cara de la persona' : t.corte.persona === 'sin_rostro' ? ' · se ve parte de la persona, sin su cara' : ' · no se ve a nadie'
      }${t.corte.quienHabla === 'personaje_animado' ? ' · habla un objeto o personaje animado en cuadro' : ''}`,
      `    al arrancar: ${t.corte.primerCuadro}`,
      `    después: ${t.corte.movimiento}`,
      ...(adaptarVisual ? [`    en el anuncio nuevo se dice: ${t.locucion ? `"${t.locucion}"` : '(nada)'}`] : []),
    ]),
    '',
    ...PROMPT_IMAGEN_POR_ESTILO[estilo],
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
    '`hablante`: SOLO cuando la toma indica que habla un objeto o personaje animado en cuadro, nombra',
    'en pocas palabras qué objeto o personaje de tu escena mueve la boca; en cualquier otra toma, déjalo vacío ("").',
    '',
    'En los dos: español, lenguaje natural, sin marcas de tiempo, sin duraciones, sin numerar tomas,',
    'sin jerga técnica y sin nombrar ningún otro video ni de dónde sale la escena.',
    '',
    'Devuelve un elemento por toma, con su mismo `n`.',
  ].join('\n')
}

/** Cada toma con sus dos textos, autónomos y sin tiempos, y sin la locución citada. */
type TextosToma = Pick<PromptsToma['tomas'][number], 'n' | 'promptImagen' | 'promptMovimiento'> &
  Partial<Pick<PromptsToma['tomas'][number], 'encaja' | 'adaptacion' | 'cambiaLugar' | 'hablante'>>

export function verificarPromptsToma(
  p: { tomas: TextosToma[] },
  tomas: (Pick<TomaVista, 'n'> & { corte?: Pick<StoryboardCorte, 'espacio'> & Partial<Pick<StoryboardCorte, 'quienHabla'>> })[],
): string | null {
  const vistos = new Set(p.tomas.map((t) => t.n))
  const faltan = tomas.filter((t) => !vistos.has(t.n)).map((t) => t.n)
  const fugas = p.tomas.map((t) =>
    correccionDeFugas(
      {
        [`toma ${t.n} promptImagen`]: t.promptImagen,
        [`toma ${t.n} promptMovimiento`]: t.promptMovimiento,
        ...(t.hablante?.trim() ? { [`toma ${t.n} hablante`]: t.hablante } : {}),
      },
      { tiempo: true },
    ),
  ).filter(Boolean) as string[]
  const quienHablaDe = new Map(tomas.map((t) => [t.n, t.corte?.quienHabla]))
  const sinHablante = p.tomas
    .filter((t) => quienHablaDe.get(t.n) === 'personaje_animado' && !(t.hablante ?? '').trim())
    .map((t) => `toma ${t.n}: en esta toma habla un objeto o personaje animado en cuadro, pero \`hablante\` está vacío; nombra en pocas palabras quién mueve la boca en tu escena`)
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
  // Un lugar cambiado en una toma que "encaja" es una contradicción; y el lugar es uno por espacio.
  const lugar: string[] = []
  for (const t of p.tomas) {
    if (t.encaja === true && t.cambiaLugar === true) lugar.push(`toma ${t.n}: dice que la escena encaja pero cambia el lugar; si encaja, el lugar es el de la escena de referencia`)
  }
  const espacioDe = new Map(tomas.map((t) => [t.n, t.corte?.espacio]))
  const porEspacio = new Map<number, Set<boolean>>()
  for (const t of p.tomas) {
    const e = espacioDe.get(t.n)
    if (e === undefined || t.cambiaLugar === undefined) continue
    porEspacio.set(e, (porEspacio.get(e) ?? new Set()).add(t.cambiaLugar))
  }
  for (const [e, valores] of porEspacio) if (valores.size > 1) lugar.push(`las tomas del lugar ${e} no coinciden en \`cambiaLugar\`: el lugar es uno solo para todas las tomas de ese número`)
  // Una toma que "no encaja" tiene que decir qué cambió: sin eso no hay cómo auditar la adaptación.
  const sinMotivo = p.tomas
    .filter((t) => t.encaja === false && !(t.adaptacion ?? '').trim())
    .map((t) => `toma ${t.n}: dice que la escena no encaja pero \`adaptacion\` está vacío; di en una frase qué cambiaste`)
  const citas = p.tomas
    .filter((t) => /["“”«»]/.test(t.promptMovimiento))
    .map((t) => `toma ${t.n} promptMovimiento: no cites lo que se dice; la voz la agrega el sistema`)
  const problemas = [
    ...(faltan.length ? [`faltan las tomas ${faltan.join(', ')}`] : []),
    ...fugas.map((f) => f.replace(/^Corrige y devuelve el JSON completo:\n- /, '')),
    ...graficos,
    ...encuadre,
    ...escenario,
    ...sinMotivo,
    ...lugar,
    ...citas,
    ...sinHablante,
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
export interface VozDeToma { locucion: string; vozEnOff: boolean; hablante?: string }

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
  if (toma.hablante?.trim()) {
    const raw = toma.hablante.trim()
    const quien = raw.charAt(0).toUpperCase() + raw.slice(1)
    const acento = voz.acento ? `con acento ${voz.acento.replace(/^español\s+/i, '')}` : ''
    return `${quien} mueve la boca y dice en voz alta, en español, con voz ${voz.tono.toLowerCase()}, animada y expresiva${acento ? `, ${acento}` : ''}: "${toma.locucion}"`
  }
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
    input.adaptarVisual === false ? PromptsTomaOutCopia : PromptsTomaOut,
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
