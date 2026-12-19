// BLUEPRINT DE FORMATO PARA PLANTILLAS DE VIDEO (2026-12-19).
//
// Cuando el usuario elige una plantilla del catálogo (no sube un video propio),
// NO clonamos palabra por palabra el guion ni los escenarios del MP4 demo: la plantilla
// aporta únicamente estructura narrativa, lenguaje visual y ejes de variación (`BlueprintFormato`).
// Este módulo redacta un guion 100 % original para el producto, ángulo, problema y público
// del usuario, calcula la duración real de cada toma a partir de su locución y entrega
// `AdaptedScript`, `ForensicReport`, `Storyboard` y `VoiceProfile` sincronizados para
// reutilizar al 100 % el pipeline por toma (`escribirPromptsToma`, `generarAnclas`, `render-toma`).
import { z } from 'zod'
import type { AdaptedScript } from './adapt'
import { fugasDeFuente, fugasDeGrafico, fugasDeTiempo } from './autonomo'
import { PERFILES_VOCALES, VOZ_ESTANDAR, type VoiceProfile } from './character'
import { quitarRotuloDeToma } from './fill'
import { MIN_VISIBLE_SEG, type Corte, type ForensicReport } from './forensic'
import { clampDuration } from './kie'
import { callVideoAds } from './llm'
import { LOTE_MAX_CHARS } from './lotes'
import {
  DURACION_PLANTILLA_GUIA,
  leerDuracionObjetivo,
  leerVozPreferida,
  type BlueprintFormato,
  type PlantillaVideo,
  type VideoDuracionObjetivo,
  type VideoVozPreferida,
} from './plantillas'
import { PERSONA_EN_CUADRO, type Storyboard, type StoryboardCorte } from './storyboard'

/** Ritmo conversacional en español para derivar la duración de cada toma desde su locución. */
export const CPS_CONVERSACIONAL = 15.5

/** Duración estimada en segundos para leer una locución natural, acotada al rango de Grok (3–15 s). */
export function duracionDeLocucion(locucion: string): number {
  const chars = locucion.trim().length
  if (chars === 0) return MIN_VISIBLE_SEG
  return clampDuration(Math.max(MIN_VISIBLE_SEG, Math.ceil(chars / CPS_CONVERSACIONAL + 0.5)))
}

/** Schema de salida estricto para el modelo (todo en `required` con `io: 'input'`). */
export const GuionFormatoOut = z.object({
  perfilVocal: z.enum(PERFILES_VOCALES),
  acento: z.string(),
  personajeTipo: z.string(),
  vestuario: z.string(),
  direccionVisual: z.string(),
  tomas: z.array(z.object({
    n: z.number(),
    rol: z.string(),
    espacio: z.number(),
    lugar: z.string(),
    persona: z.enum(PERSONA_EN_CUADRO),
    producto: z.boolean(),
    accionVisual: z.string(),
    locucion: z.string(),
  })),
})

/** Schema de dominio: limpia espacios y exige contenido real en los campos clave. */
export const GuionFormatoSchema = z.object({
  perfilVocal: z.enum(PERFILES_VOCALES),
  acento: z.string().trim(),
  personajeTipo: z.string().trim(),
  vestuario: z.string().trim(),
  direccionVisual: z.string().trim(),
  tomas: z.array(z.object({
    n: z.number(),
    rol: z.string().trim().min(1),
    espacio: z.number(),
    lugar: z.string().trim().min(1),
    persona: z.enum(PERSONA_EN_CUADRO),
    producto: z.boolean(),
    accionVisual: z.string().trim().min(1),
    locucion: z.string().trim().min(1),
  })).min(1),
})
export type GuionFormato = z.infer<typeof GuionFormatoSchema>

export interface EntradaGuionFormato {
  plantilla: PlantillaVideo
  producto: {
    nombre: string
    queHace: string
    descripcionFisica: string
    publico: string
  }
  entrada: {
    angulo: string
    problema: string
    restricciones: string
    duracion?: VideoDuracionObjetivo
    voz?: VideoVozPreferida
  }
}

const FUGA_META_LOCUCION = /\b(?:plantilla|video de referencia|blueprint)\b/i

function rangosDeFormato(blueprint: BlueprintFormato, duracion: VideoDuracionObjetivo = 'auto') {
  if (duracion === 'auto') {
    return { tomasMin: blueprint.tomasMin, tomasMax: blueprint.tomasMax, minSeg: null, maxSeg: null, guia: null }
  }
  const g = DURACION_PLANTILLA_GUIA[duracion]
  return { tomasMin: g.tomasMin, tomasMax: g.tomasMax, minSeg: g.minSeg, maxSeg: g.maxSeg, guia: g }
}

export function buildGuionFormatoInstruction(input: EntradaGuionFormato): string {
  const { plantilla, producto, entrada } = input
  const bp = plantilla.blueprint
  const duracion = leerDuracionObjetivo(entrada.duracion)
  const voz = leerVozPreferida(entrada.voz)
  const rango = rangosDeFormato(bp, duracion)

  const reglaPersona = bp.requierePersona
    ? `OBLIGATORIO incluir al menos una toma con persona = "rostro" y completar \`personajeTipo\` y \`vestuario\` coherentes con el público objetivo${voz === 'mujer' ? ' (el protagonista debe ser una mujer)' : voz === 'varon' ? ' (el protagonista debe ser un hombre)' : ''} (sin describir rasgos de ninguna persona real específica).`
    : bp.estilo === 'foto'
      ? 'Este formato NO lleva rostro a cámara: cada toma usa persona = "sin_rostro" (manos o antebrazos) o "ninguna". Deja `personajeTipo` y `vestuario` vacíos ("").'
      : 'Este formato NO lleva personas reales en cuadro: todas las tomas usan persona = "ninguna". Deja `personajeTipo` y `vestuario` vacíos ("").'

  const reglaPerfilVocal =
    voz === 'mujer'
      ? '- `perfilVocal`: OBLIGATORIO elegir voz femenina (mujer-joven o mujer-mayor) según el público y tono del anuncio.'
      : voz === 'varon'
        ? '- `perfilVocal`: OBLIGATORIO elegir voz masculina (varon-joven o varon-mayor) según el público y tono del anuncio.'
        : '- `perfilVocal`: elige uno de estos cuatro según el público y tono del anuncio: mujer-joven, mujer-mayor, varon-joven o varon-mayor.'

  return [
    'REDACTA UN GUION 100 % ORIGINAL Y UN PLAN VISUAL PROPIO PARA ESTE PRODUCTO.',
    'La plantilla solo define el formato narrativo y el lenguaje visual a groso modo: NO copies frases, ejemplos, lugares ni guiones de ningún otro anuncio.',
    '',
    `FORMATO ELEGIDO: ${plantilla.nombre}`,
    `  Estilo visual: ${bp.estilo}`,
    `  Modalidad de voz: ${bp.modalidadVoz}`,
    `  Cantidad de tomas permitida: entre ${rango.tomasMin} y ${rango.tomasMax} (elige el número exacto que mejor sirva a la historia).`,
    ...(rango.guia
      ? [`  Duración objetivo total: ${rango.guia.rangoSeg} (rango válido ${rango.guia.minSeg} a ${rango.guia.maxSeg} segundos estimados).`]
      : []),
    `  Arco narrativo (roles, en orden): ${bp.arcoNarrativo.join(' → ')}`,
    `  Lenguaje visual del formato: ${bp.lenguajeVisual}`,
    `  Ejes de variación obligatorios (personaliza cada uno para este producto): ${bp.ejesDeVariacion}`,
    '',
    'PRODUCTO DEL USUARIO:',
    `  Nombre: ${producto.nombre}`,
    ...(producto.queHace.trim() ? [`  Qué hace / beneficios: ${producto.queHace.trim()}`] : []),
    ...(producto.descripcionFisica.trim() ? [`  Apariencia del envase o producto: ${producto.descripcionFisica.trim()}`] : []),
    ...(producto.publico.trim() ? [`  Público objetivo: ${producto.publico.trim()}`] : []),
    '',
    'ENFOQUE CREATIVO OBLIGATORIO:',
    `  Ángulo principal: ${entrada.angulo.trim()}`,
    `  Problema o deseo a atacar: ${entrada.problema.trim()}`,
    ...(entrada.restricciones.trim() ? [`  Restricciones (cumplir estrictamente): ${entrada.restricciones.trim()}`] : []),
    '',
    'CAMPOS A COMPLETAR:',
    reglaPerfilVocal,
    '- `acento`: acento en español natural para el público objetivo.',
    '- `personajeTipo` y `vestuario`: ' + reglaPersona,
    '- `direccionVisual`: síntesis de la identidad visual propia de este video (paleta cromática derivada del producto, luz, atmósfera y tratamiento de escena).',
    '- `tomas`: lista ordenada de tomas numeradas desde 1. En cada toma:',
    '  · `n`: número secuencial desde 1.',
    '  · `rol`: el paso del arco narrativo que cumple.',
    '  · `espacio`: número entero que agrupa tomas en el mismo lugar físico o fondo (1 para el primer lugar, 2 para uno distinto, y repite el número si se regresa).',
    '  · `lugar`: descripción concreta del escenario, superficie o fondo cromático de esa toma, coherente con el producto y el ángulo.',
    '  · `persona`: "rostro", "sin_rostro" o "ninguna" siguiendo la regla del formato de arriba.',
    '  · `producto`: true si el producto del usuario se ve en esta toma (al menos una toma del video debe tenerlo en true).',
    '  · `accionVisual`: qué sucede físicamente en el encuadre durante esta toma, sin tiempos, sin numeración y sin gráficos ni subtítulos superpuestos.',
    `  · \`locucion\`: texto exacto en español que se dice en esta toma, natural y persuasivo, máximo ${LOTE_MAX_CHARS} caracteres${rango.guia ? ` (${rango.guia.guiaLocucion})` : ''}, sin corchetes, sin rótulos iniciales y sin marcas de tiempo. La duración de cada toma se calcula automáticamente a partir de su longitud.`,
    '',
    'En todos los campos: describe solo lo que existe en este video, sin nombrar videos de referencia, plantillas ni fuentes.',
  ].join('\n')
}

export interface OpcionesVerificacionFormato {
  duracion?: VideoDuracionObjetivo
  voz?: VideoVozPreferida
}

/** Verifica en código todas las invariantes del formato antes de aceptar la salida del modelo. */
export function verificarGuionFormato(
  out: GuionFormato,
  blueprint: BlueprintFormato,
  opts?: OpcionesVerificacionFormato,
): string | null {
  const problemas: string[] = []
  const duracion = leerDuracionObjetivo(opts?.duracion)
  const voz = leerVozPreferida(opts?.voz)
  const rango = rangosDeFormato(blueprint, duracion)

  if (out.tomas.length < rango.tomasMin || out.tomas.length > rango.tomasMax) {
    problemas.push(`tomas: devolviste ${out.tomas.length}, pero se pidieron entre ${rango.tomasMin} y ${rango.tomasMax} tomas`)
  }
  if (rango.minSeg !== null && rango.maxSeg !== null) {
    const durTotal = out.tomas.reduce((n, t) => n + duracionDeLocucion(t.locucion), 0)
    if (durTotal < rango.minSeg) {
      problemas.push(`duracion total: el guion suma ${durTotal} s y el objetivo pide entre ${rango.minSeg} y ${rango.maxSeg} s; desarrolla más las locuciones`)
    } else if (durTotal > rango.maxSeg) {
      problemas.push(`duracion total: el guion suma ${durTotal} s y el objetivo pide entre ${rango.minSeg} y ${rango.maxSeg} s; acorta las locuciones`)
    }
  }
  if (voz === 'mujer' && !out.perfilVocal.startsWith('mujer-')) {
    problemas.push(`perfilVocal: devolviste ${out.perfilVocal}, pero se pidió voz femenina (mujer-joven o mujer-mayor)`)
  } else if (voz === 'varon' && !out.perfilVocal.startsWith('varon-')) {
    problemas.push(`perfilVocal: devolviste ${out.perfilVocal}, pero se pidió voz masculina (varon-joven o varon-mayor)`)
  }
  if (!out.tomas.some((t) => t.producto)) {
    problemas.push('tomas: al menos una toma debe tener producto = true')
  }

  if (blueprint.requierePersona) {
    if (!out.tomas.some((t) => t.persona === 'rostro')) {
      problemas.push('tomas: este formato requiere al menos una toma con persona = "rostro"')
    }
    if (!out.personajeTipo.trim() || !out.vestuario.trim()) {
      problemas.push('personajeTipo y vestuario: son obligatorios cuando el formato lleva persona en cuadro')
    }
  } else if (blueprint.estilo === 'foto') {
    const conRostro = out.tomas.filter((t) => t.persona === 'rostro').map((t) => t.n)
    if (conRostro.length) {
      problemas.push(`tomas ${conRostro.join(', ')}: este formato no lleva rostro a cámara; usa "sin_rostro" o "ninguna"`)
    }
  } else {
    const conPersona = out.tomas.filter((t) => t.persona !== 'ninguna').map((t) => t.n)
    if (conPersona.length) {
      problemas.push(`tomas ${conPersona.join(', ')}: este formato no lleva personas reales; usa persona = "ninguna"`)
    }
  }

  for (const [campo, texto] of [
    ['direccionVisual', out.direccionVisual],
    ['personajeTipo', out.personajeTipo],
    ['vestuario', out.vestuario],
  ] as const) {
    for (const f of fugasDeFuente(texto)) {
      problemas.push(`${campo}: nombra una fuente ("${f}"); describe el diseño como propio`)
    }
  }

  for (const t of out.tomas) {
    const loc = t.locucion.trim()
    if (!loc) problemas.push(`toma ${t.n}: locucion está vacía`)
    if (loc.length > LOTE_MAX_CHARS) {
      problemas.push(`toma ${t.n}: locucion tiene ${loc.length} caracteres (máximo ${LOTE_MAX_CHARS})`)
    }
    if (/[\[\]]/.test(loc)) {
      problemas.push(`toma ${t.n}: locucion contiene corchetes; escribe el texto final sin variables`)
    }
    if (quitarRotuloDeToma(loc) !== loc) {
      problemas.push(`toma ${t.n}: locucion incluye un rótulo al inicio; escribe solo las palabras que se dicen`)
    }
    const fugaMeta = loc.match(FUGA_META_LOCUCION)
    if (fugaMeta) {
      problemas.push(`toma ${t.n} locucion: nombra un término interno ("${fugaMeta[0]}"); habla directo al comprador`)
    }
    for (const [campo, texto] of [
      [`toma ${t.n} accionVisual`, t.accionVisual],
      [`toma ${t.n} lugar`, t.lugar],
    ] as const) {
      for (const f of fugasDeFuente(texto)) {
        problemas.push(`${campo}: nombra una fuente ("${f}")`)
      }
      for (const f of fugasDeTiempo(texto)) {
        problemas.push(`${campo}: incluye tiempo o numeración ("${f}")`)
      }
      for (const f of fugasDeGrafico(texto)) {
        problemas.push(`${campo}: describe un gráfico de edición ("${f}"); describe solo la escena`)
      }
    }
  }

  return problemas.length ? `Corrige y devuelve el JSON completo:\n- ${problemas.join('\n- ')}` : null
}

const mmss = (seg: number) => {
  const s = Math.max(0, Math.round(seg))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

export interface PlanDeFormato {
  adapted: AdaptedScript
  forensic: ForensicReport
  storyboard: Storyboard
  voiceProfile: VoiceProfile
}

/** Convierte la salida del director de formato en las 4 estructuras sincronizadas que consume el render por toma. */
export function construirPlanDeFormato(
  out: GuionFormato,
  input: { plantilla: PlantillaVideo; productName: string; productDescription: string; voz?: VideoVozPreferida },
): PlanDeFormato {
  const bp = input.plantilla.blueprint
  const renumeroEspacio = new Map<number, number>()
  let acumulado = 0

  const cortes: Corte[] = []
  const tomasForense: ForensicReport['tomas'] = []
  const tomasAdapted: AdaptedScript['tomas'] = []
  const cortesStoryboard: StoryboardCorte[] = []

  const personajeGlobal = out.personajeTipo.trim()
  const vestuarioGlobal = out.vestuario.trim()

  out.tomas.forEach((t, idx) => {
    const n = idx + 1
    if (!renumeroEspacio.has(t.espacio)) renumeroEspacio.set(t.espacio, renumeroEspacio.size + 1)
    const espacio = renumeroEspacio.get(t.espacio)!

    const locucion = quitarRotuloDeToma(t.locucion.trim())
    const lugar = t.lugar.trim()
    const accionVisual = t.accionVisual.trim()
    const duracionSeg = duracionDeLocucion(locucion)
    const tiempo = `${mmss(acumulado)} - ${mmss(acumulado + duracionSeg)}`
    acumulado += duracionSeg

    cortes.push({
      n,
      tiempo,
      duracionSeg,
      accion: accionVisual,
      hechos: [{ desde: 0, hasta: duracionSeg, texto: accionVisual }],
      camara: '',
      soporteCamara: bp.estilo === 'foto' && bp.requierePersona ? 'selfie_en_mano' : 'apoyada_o_tripode',
      movimientoCamara: 'fija',
      encuadreCamara: 'vertical 9:16',
      anguloCamara: 'nivel de ojos frontal',
      manoQueGraba: 'indeterminado',
      evidenciaCamara: '',
      dialogo: locucion,
      textoOverlay: 'No aparece',
      transicion: 'corte directo',
    })

    tomasForense.push({
      n,
      encuadre: 'vertical 9:16',
      posicion: t.persona === 'ninguna' ? 'producto protagonista' : 'en cuadro',
      accionFisica: accionVisual,
      objeto: t.producto ? input.productName : 'Ninguno',
      dialogo: locucion,
      duracionSeg,
    })

    tomasAdapted.push({
      n,
      tiempoOriginal: tiempo,
      duracionSeg,
      accionVisual,
      personaje: personajeGlobal,
      producto: input.productDescription || input.productName,
      locucion,
    })

    const quienHabla: StoryboardCorte['quienHabla'] =
      bp.modalidadVoz === 'persona_en_cuadro' && t.persona === 'rostro'
        ? 'persona_en_cuadro'
        : bp.modalidadVoz === 'personaje_animado'
          ? 'personaje_animado'
          : 'voz_en_off'

    cortesStoryboard.push({
      n,
      quienHabla,
      evidenciaVoz: quienHabla === 'persona_en_cuadro'
        ? 'La persona en cuadro habla a cámara.'
        : quienHabla === 'personaje_animado'
          ? 'El personaje animado en cuadro mueve la boca al hablar.'
          : 'Voz en off narrada sobre la escena.',
      vozEnOff: quienHabla === 'voz_en_off',
      espacio,
      persona: t.persona,
      producto: t.producto,
      primerCuadro: `${lugar}. ${accionVisual}`,
      movimiento: accionVisual,
    })
  })

  const guionFinal = tomasAdapted.map((t) => t.locucion).join(' ')
  const vozPref = leerVozPreferida(input.voz)
  const perfilFinal =
    vozPref === 'mujer' && !out.perfilVocal.startsWith('mujer-')
      ? 'mujer-joven'
      : vozPref === 'varon' && !out.perfilVocal.startsWith('varon-')
        ? 'varon-joven'
        : out.perfilVocal
  const voiceProfile: VoiceProfile = {
    ...VOZ_ESTANDAR[perfilFinal],
    acento: out.acento.trim() || 'Español latino neutro',
  }

  const adapted: AdaptedScript = {
    guionFinal,
    caracteresAdaptado: guionFinal.length,
    diferenciaCaracteres: 0,
    tomas: tomasAdapted,
    variablesPendientes: [],
  }

  const forensic: ForensicReport = {
    duracionTotalSeg: acumulado,
    caracteresGuion: guionFinal.length,
    guionOriginal: guionFinal,
    manoQueGraba: 'indeterminado',
    sujeto: personajeGlobal || 'Sin persona en cuadro',
    vestuario: vestuarioGlobal || 'No aplica',
    producto: input.productDescription || input.productName,
    fondo: out.tomas[0].lugar.trim(),
    elementosGraficos: 'No aparece',
    cortes,
    tomas: tomasForense,
    edicion: {
      sincronizacion: 'Cada toma dura según la extensión natural de su locución',
      textoOverlay: 'No aparece',
      escalaZoom: 'Sin zoom digital',
      cortes: `${cortes.length} tomas diseñadas desde el formato ${input.plantilla.nombre}`,
      ritmo: 'Ágil y conversacional',
      corteFinal: 'Cierre con el producto protagonista',
    },
    resumenParaUsuario: out.direccionVisual.trim() || input.plantilla.descripcion,
  }

  const storyboard: Storyboard = {
    estilo: bp.estilo,
    cortes: cortesStoryboard,
  }

  return { adapted, forensic, storyboard, voiceProfile }
}

/** Redacta guion y plan visual original a partir del blueprint de una plantilla del catálogo. */
export async function escribirGuionDesdeFormato(input: EntradaGuionFormato): Promise<PlanDeFormato> {
  const opts: OpcionesVerificacionFormato = {
    duracion: leerDuracionObjetivo(input.entrada.duracion),
    voz: leerVozPreferida(input.entrada.voz),
  }
  const out = await callVideoAds(
    'guion_formato',
    GuionFormatoOut,
    GuionFormatoSchema,
    [{ text: buildGuionFormatoInstruction(input) }],
    (x) => verificarGuionFormato(x, input.plantilla.blueprint, opts),
  )
  const resto = verificarGuionFormato(out, input.plantilla.blueprint, opts)
  if (!out.tomas.length || out.tomas.some((t) => !t.locucion.trim())) {
    throw new Error(`guion de formato incompleto: ${resto ?? 'faltan locuciones'}`)
  }
  if (resto) {
    console.warn(`[video-ads/formato-guion] plantilla ${input.plantilla.id}: quedan avisos tras los reintentos:`, resto)
  }
  return construirPlanDeFormato(out, {
    plantilla: input.plantilla,
    productName: input.producto.nombre,
    productDescription: input.producto.descripcionFisica,
    voz: opts.voz,
  })
}
