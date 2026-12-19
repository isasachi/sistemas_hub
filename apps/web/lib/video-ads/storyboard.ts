// EL STORYBOARD: lo que se VE en cada corte, para que cada toma tenga su imagen ancla (2026-12-11).
//
// Es un paso APARTE del forense a propósito. El forense está medido corte a corte (hechos, manos,
// cámara, ~10 rondas pagadas) y agregarle campos tiene un costo registrado como ley del repo: un
// campo nuevo que solapa con otro que el modelo ya contestó vuelve VACÍO (`sujeto`/`fondo` ya
// existen, globales). Acá el modelo mira el video con las ventanas de los cortes YA fijadas por el
// forense y contesta otra pregunta: qué hay en cuadro al arrancar cada corte y qué pasa desde ahí.
//
// Cuesta una llamada de video más por sesión (Gemini, a cargo del hub).
import { z } from 'zod'
import type { Corte } from './forensic'
import { callVideoGemini, type VideoInline } from './llm'
import { fugasDeTiempo } from './autonomo'

export const ESTILO_VISUAL = ['foto', 'animacion_3d', 'motion_graphics'] as const
export type EstiloVisual = (typeof ESTILO_VISUAL)[number]

export const PERSONA_EN_CUADRO = ['rostro', 'sin_rostro', 'ninguna'] as const
export type PersonaEnCuadro = (typeof PERSONA_EN_CUADRO)[number]

/**
 * Quién dice las palabras de un corte. Reemplaza al booleano `vozEnOff` (2026-12-11): medido sobre el
 * MISMO video, dos tiradas dieron 4/16 tomas en cámara y 0/16. Mismo arreglo que la matriz de cámara
 * del forense: primero la EVIDENCIA (`evidenciaVoz`, lo que se ve de la boca), después el veredicto,
 * y el código rechaza lo que se contradice con datos que ya tiene.
 */
export const QUIEN_HABLA = ['persona_en_cuadro', 'personaje_animado', 'voz_en_off', 'nadie'] as const

/** Lo que se le pide al modelo: todo en `required`, sin `.catch` (AI SDK, `io:'input'`). */
export const StoryboardOut = z.object({
  estilo: z.enum(ESTILO_VISUAL),
  cortes: z.array(z.object({
    n: z.number(),
    // El orden es el de llenado: lo que se ve de la persona y de su boca ANTES del veredicto.
    persona: z.enum(PERSONA_EN_CUADRO),
    evidenciaVoz: z.string(),
    quienHabla: z.enum(QUIEN_HABLA),
    espacio: z.number(),
    producto: z.boolean(),
    primerCuadro: z.string(),
    movimiento: z.string(),
  })),
})

/** El de dominio: re-parsea lo guardado en `tomas_visuales` sin reventar con un jsonb viejo. */
export const StoryboardCorteSchema = z.object({
  n: z.number(),
  quienHabla: z.enum(QUIEN_HABLA).catch('persona_en_cuadro'),
  evidenciaVoz: z.string().catch(''),
  /** DERIVADO de `quienHabla` (`normalizarStoryboard`): es lo que leen los prompts y el render. */
  vozEnOff: z.boolean().catch(false),
  espacio: z.number().catch(1),
  persona: z.enum(PERSONA_EN_CUADRO).catch('rostro'),
  producto: z.boolean().catch(false),
  primerCuadro: z.string().trim().min(1),
  movimiento: z.string().trim().min(1),
})
export type StoryboardCorte = z.infer<typeof StoryboardCorteSchema>
export const StoryboardSchema = z.object({
  estilo: z.enum(ESTILO_VISUAL).catch('foto'),
  cortes: z.array(StoryboardCorteSchema).min(1),
})
export type Storyboard = z.infer<typeof StoryboardSchema>

/** ¿Algún corte muestra el rostro de una persona real? Solo entonces hace falta construir un avatar humano. */
export const necesitaAvatar = (items: readonly { persona: PersonaEnCuadro }[]) =>
  items.some((x) => x.persona === 'rostro')

export function buildStoryboardInstruction(cortes: Pick<Corte, 'n' | 'tiempo' | 'dialogo'>[]): string {
  return [
    'Mira el video adjunto. Ya está dividido en cortes; para CADA corte de esta lista describe lo',
    'que se ve, en español y en lenguaje natural:',
    '',
    ...cortes.map((c) => `  corte ${c.n} · ${c.tiempo} · se oye: ${c.dialogo?.trim() ? `"${c.dialogo.trim()}"` : '(nada)'}`),
    '',
    'Devuelve un elemento por corte, con su mismo `n`, sin saltarte ninguno.',
    '',
    // Titular y no un bullet más: entre quince bullets una orden es una sugerencia (ley del repo).
    'LO PRIMERO, EN CADA CORTE: ¿QUIÉN DICE LAS PALABRAS QUE SE OYEN? Mira la boca, no el audio.',
    '`evidenciaVoz`: lo que ves de la boca de la persona mientras se oyen esas palabras —si se ve,',
    'y si los labios se mueven con ellas o está quieta, de espaldas, fuera de cuadro o tapada—.',
    '`quienHabla`: "persona_en_cuadro" si se le ve la boca moviéndose con esas palabras;',
    '"personaje_animado" si un objeto, producto o personaje animado en 3D —no una persona real— mueve',
    'la boca diciendo esas palabras; "voz_en_off" si las palabras se oyen pero nadie en cuadro las está',
    'diciendo; "nadie" si en el corte no se oye ninguna palabra. Una persona que habla mirando un espejo',
    'o el teléfono SÍ está en cuadro si se le ve la boca.',
    '',
    '`estilo`: el medio visual del video completo —"foto" si está filmado con cámara o teléfono',
    '(personas reales, manos, producto en lugares reales); "animacion_3d" si es animación 3D / CGI',
    '(p. ej. objetos o personajes animados en 3D con cara, ojos y boca); "motion_graphics" si son',
    'gráficos en movimiento 2D/3D (el producto sobre fondos de color o degradados, formas geométricas,',
    'vistas explotadas o piezas animadas)—.',
    '',
    '`primerCuadro`: lo que hay en pantalla en el PRIMER instante del corte, como si describieras',
    'una imagen fija para volver a crearla (conservando su estilo visual: foto real, animación 3D o',
    'motion graphics): el encuadre (qué tan cerca está la',
    'cámara y desde dónde mira), quién o qué está en cuadro y en qué posición, qué tiene en las',
    'manos, los objetos, las superficies, la ropa visible, el lugar y la luz. Solo lo que se ve.',
    // Medido en la sonda P10 (2026-12-11, sesión 8c50ac34): el storyboard describió "una imagen
    // comparativa superpuesta", el prompt la conservó y el ancla salió con un cuadro "BEFORE /
    // AFTER" en inglés pegado encima de la escena. Lo que se agregó en EDICIÓN no se filma.
    'Solo la escena FILMADA: lo que se agregó en edición —textos, subtítulos, flechas, stickers,',
    'imágenes o videos pegados encima, cuadros de antes y después— no existe para esta descripción.',
    'De la persona NO describas la cara ni sus rasgos: la va a hacer otra persona. Sí su postura,',
    'su ropa visible y su expresión.',
    '',
    '`movimiento`: lo que pasa desde ese primer instante hasta el final del corte, en orden: lo que',
    'hacen las manos y el cuerpo, lo que pasa con el producto y si la cámara se mueve. Solo acciones',
    'que se ven; nada que el video no muestre. Sin marcas de tiempo ni duraciones.',
    '',
    '`espacio`: un número por cada lugar físico distinto. 1 para el primer lugar que aparece, 2 para',
    'el siguiente lugar DISTINTO, y así. Si un corte vuelve a un lugar que ya apareció, repite su',
    'número. El mismo cuarto visto desde otro ángulo es el mismo espacio.',
    '',
    '`persona`: "rostro" si se ve la cara de alguien; "sin_rostro" si se ve parte de una persona',
    'pero no su cara (manos, piernas, brazos); "ninguna" si no se ve a nadie.',
    '',
    '`producto`: true si el producto que se anuncia se ve en el corte.',
  ].join('\n')
}

/**
 * Lo que se contradice con datos que el código YA tiene: lo que el forense oyó (`dialogo`) y lo que el
 * propio storyboard dice que se ve (`persona`). El modelo redacta, el código verifica.
 */
export function contradiccionesDeVoz(c: StoryboardCorte, dialogo: string | undefined): string[] {
  const oye = !!dialogo?.trim() && !/^no aparece$/i.test(dialogo.trim())
  const p: string[] = []
  if (c.quienHabla === 'nadie' && oye) p.push(`corte ${c.n}: dice "nadie" pero en ese corte se oye "${dialogo!.trim().slice(0, 60)}"`)
  if (c.quienHabla !== 'nadie' && !oye) p.push(`corte ${c.n}: en ese corte no se oye ninguna palabra; quienHabla es "nadie"`)
  if (c.quienHabla === 'persona_en_cuadro' && c.persona !== 'rostro')
    p.push(`corte ${c.n}: dice "persona_en_cuadro" pero persona es "${c.persona}" (no se le ve la boca): o se ve el rostro, o es voz en off`)
  return p
}

/** Cada corte del forense con su entrada, sin tiempos en el texto. Corrección para el modelo, o null. */
export function verificarStoryboard(s: Pick<Storyboard, 'cortes'>, cortes: Pick<Corte, 'n' | 'dialogo'>[]): string | null {
  const vistos = new Set(s.cortes.map((c) => c.n))
  const faltan = cortes.filter((c) => !vistos.has(c.n)).map((c) => c.n)
  const dialogoDe = new Map(cortes.map((c) => [c.n, c.dialogo]))
  const problemas = [
    ...(faltan.length ? [`faltan los cortes ${faltan.join(', ')}: devuelve uno por cada corte de la lista`] : []),
    ...s.cortes.flatMap((c) => contradiccionesDeVoz(c, dialogoDe.get(c.n))),
    ...s.cortes.flatMap((c) =>
      [...fugasDeTiempo(c.primerCuadro), ...fugasDeTiempo(c.movimiento)].map((f) => `corte ${c.n}: quita "${f}" (sin tiempos ni numeración)`),
    ),
  ]
  return problemas.length ? `Corrige y devuelve el JSON completo:\n- ${problemas.join('\n- ')}` : null
}

/**
 * Ordenado como los cortes del forense y solo con ellos (un `n` inventado se descarta), y con los
 * espacios renumerados 1..k por orden de aparición: el modelo a veces numera 0, 3, 7.
 */
export function normalizarStoryboard(s: Pick<Storyboard, 'cortes'> & Partial<Pick<Storyboard, 'estilo'>>, cortes: Pick<Corte, 'n'>[]): Storyboard {
  const porN = new Map(s.cortes.map((c) => [c.n, c]))
  const ordenados = cortes.flatMap((c) => (porN.has(c.n) ? [porN.get(c.n)!] : []))
  const renumero = new Map<number, number>()
  return {
    estilo: s.estilo ?? 'foto',
    cortes: ordenados.map((c) => {
      if (!renumero.has(c.espacio)) renumero.set(c.espacio, renumero.size + 1)
      return { ...c, espacio: renumero.get(c.espacio)!, vozEnOff: c.quienHabla === 'voz_en_off' }
    }),
  }
}

export async function analizarStoryboard(video: VideoInline, cortes: Pick<Corte, 'n' | 'tiempo' | 'dialogo'>[]): Promise<Storyboard> {
  const s = await callVideoGemini({
    name: 'storyboard',
    out: StoryboardOut,
    dominio: StoryboardSchema,
    video,
    texto: buildStoryboardInstruction(cortes),
    verificar: (x) => verificarStoryboard(x, cortes),
  })
  const faltan = verificarStoryboard(s, cortes)
  if (faltan && /faltan los cortes/.test(faltan)) throw new Error(`storyboard incompleto: ${faltan}`)
  return normalizarStoryboard(s, cortes)
}
