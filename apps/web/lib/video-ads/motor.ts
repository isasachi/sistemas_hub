// EL MOTOR del generador de video: lo que hace cada paso, sin Request ni cookies. Lo llaman las
// rutas de siempre (`app/api/generador-video-ads/sessions/[id]/*`, que siguen con sus tests) y los
// workflows de la vista nueva (`workflows/pasos.ts`). Una sola copia de cada regla: dos copias de la
// lógica que cuida los lotes PAGADOS es como una se desincroniza (ver `insumosDeRender`).
//
// Se MOVIÓ desde las rutas el 2026-10-19 sin cambiar la lógica: los comentarios largos son de allá
// y siguen valiendo. Lo único nuevo es la firma: el usuario y la key de KIE llegan como parámetro
// (en un workflow no hay request de la que leerlos).
//
// Cada función devuelve un `Resultado`: `ok` con los datos, o el status + mensaje que la ruta
// responde tal cual. `res` es un `Response` ya armado (el bloqueo de `checkGenQuota`), que la ruta
// devuelve sin tocar.
import { getVideoSession, updateVideoSession, claimFreshLotes } from './db'
import { fetchAsBase64, headStorageFile, PayloadTooLargeError, uploadToStorage } from '@/lib/storage'
import { imagen } from '@/lib/ai-sdk'
import { NANO_BANANA_PRO } from '@/lib/modelos'
import { checkGenQuota, recordGenQuota } from '@/lib/gen-quota'
import { repairCutTiming, normalizarCamara, normalizarHechos, MIN_VISIBLE_SEG, type ForensicReport } from './forensic'
import { callVideoAds, forenseCrudo, type VideoInline } from './llm'
import { CharacterIdentityOut, SlotValuesOut, TemplateDraftOut } from './schemas-out'
import { correccionDeFugas } from './autonomo'
import { MAX_VIDEO_MB } from './limits'
import { STEP } from './steps'
import { defectosDelForense, normalizarManosDeCamara, type Lote, type LoteImage } from './lotes'
import { CharacterIdentitySchema, buildIdentityInstruction, buildCharacterParts, vozDe, promptDeAvatar } from './character'
import { TemplateDraftSchema, buildTemplateInstruction } from './template'
import { validateTemplate, assembleTemplate, normalizeSlots, extractSlots, fillTemplate, rejectBadValues, acceptScaffoldFix, aceptarConcepto, quitarRotuloDeToma, type Slot } from './fill'
import { canProceed } from './validation'
import { resyncTomaDurations, SlotValuesSchema, buildAdaptInstruction, AdaptedScriptSchema, type AdaptedScript } from './adapt'
import { extractPending } from './pending'
import { createVideoTask, getTaskDetail, KIE_PROMPT_MAX, SIN_KEY } from './kie'
import { totalDuration, resumeSeed, mergeRescue, isPaidResume, renderDone } from './render-lotes'
import { planDeRender, vaPorToma, type PlanDeRender } from './plan-render'
import { dimensionesDeBuffer } from './concat'
import type { VideoSessionResponse } from './types'
import { isInFlight } from './lote-ui'

export type Resultado<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; error: string; extra?: Record<string, unknown>; res?: Response }

const falla = (status: number, error: string, extra?: Record<string, unknown>): Resultado<never> => ({ ok: false, status, error, extra })
const bloqueo = (res: Response): Resultado<never> => ({ ok: false, status: res.status, error: '', res })

/** El mensaje de un `Resultado` fallido, para quien no puede devolver la Response (un workflow). */
export async function mensajeDe(r: Extract<Resultado<unknown>, { ok: false }>): Promise<string> {
  if (r.res) {
    const body = (await r.res.clone().json().catch(() => ({}))) as { error?: string }
    return body.error ?? 'No se pudo completar este paso.'
  }
  return r.error
}

/** La key de KIE, pedida recién en el punto donde la ruta la pedía (BYOK: antes de la cuota). */
export type ObtenerKey = () => Promise<string | null>

// ─── FASE 1: el forense del video de referencia ──────────────────────────────

/** Reintentos del forense ante un defecto estructural. Cada uno es una llamada de video pagada por el hub. */
const FORENSE_REINTENTOS = 1

// El análisis forense NO pasa por `callStructured`: su respaldo es un modelo de texto que no
// procesa video, así que no hay a qué caer. Va directo a Gemini, sin respaldo.
/**
 * El DESGLOSE de un video ya bajado: el forense (con su reintento si sale con defectos) y las
 * reparaciones que corren sobre él. Sin sesión ni cuota: lo usan `analizarReferencia` y el generador de
 * las plantillas del catálogo (`scripts/generar-plantillas-video.ts`), que desglosa cada video UNA vez.
 */
export async function desglosarVideo(video: VideoInline, quien: string): Promise<ForensicReport> {
  // El system prompt es el del VIDEO, no el default de `lib/gemini` (el motor de anuncios
  // ESTÁTICOS, que ordena declarar si el producto flota). El forense mira un video: esa orden le
  // contamina los campos de coreografía ("El producto no está flotando." en seis accionVisual).
  // El forense es ESTOCÁSTICO y un sorteo con defecto estructural cuesta un render entero con la
  // key del usuario. Se vuelve a tirar UNA vez y se conserva el sorteo con menos defectos.
  let analysis = normalizarCamara(await forenseCrudo(video))
  let defectos = defectosDelForense(analysis)
  for (let i = 0; i < FORENSE_REINTENTOS && defectos.length; i++) {
    console.warn(`[video-ads/analyze-reference] ${quien}: forense con defectos estructurales, se vuelve a tirar:`, defectos)
    const otro = normalizarCamara(await forenseCrudo(video))
    const otros = defectosDelForense(otro)
    if (otros.length < defectos.length) { analysis = otro; defectos = otros }
  }
  if (defectos.length) console.warn(`[video-ads/analyze-reference] ${quien}: se persiste con defectos:`, defectos)
  // Los defectos se calculan sobre la respuesta CRUDA para que una mano contradictoria provoque
  // el reintento. Si ambos sorteos fallan, en cada selfie la evidencia física inequívoca corrige
  // el rótulo, y el resumen global se deriva de los cortes corregidos.
  analysis = normalizarManosDeCamara(analysis)

  // El modelo estima mal el conteo (reportó 562 sobre un guión de 776) y ese número es la
  // referencia contra la que se mide si el guión adaptado se fue de largo. Se cuenta acá.
  analysis.caracteresGuion = analysis.guionOriginal.length

  // Se repara ACÁ y se persiste ya reparado: la duración de cada corte es la columna vertebral de
  // todo lo que sigue (la plantilla la copia, el guión la hereda, y termina siendo los segundos
  // que se le piden a KIE). Los hechos con tiempo se ordenan, se ajustan a la ventana del corte y
  // se cubren los huecos con el último estado declarado (`normalizarHechos`).
  const { report: normalizado, rellenos } = normalizarHechos(analysis)
  if (rellenos.length) console.warn(`[video-ads/analyze-reference] ${quien}: el forense dejó tramos sin hecho, rellenados con el último estado:`, rellenos)
  const { report: reparado, ajustes } = repairCutTiming(normalizado, MIN_VISIBLE_SEG)
  if (ajustes.length)
    console.warn(
      `[video-ads/analyze-reference] ${quien}: ${ajustes.length} cortes con diálogo indecible en su duración, recronometrados:`,
      ajustes.map((a) => `corte ${a.n}: ${a.de.toFixed(1)}s → ${a.a.toFixed(1)}s`),
    )

  return reparado
}

/**
 * `leerUrl` se resuelve DESPUÉS de la cuota y de la sesión, en el mismo orden que la ruta leía su
 * cuerpo (la ruta valida el JSON ahí; un workflow pasa la URL ya guardada).
 */
export async function analizarReferencia(id: string, userId: string | null, leerUrl: () => Promise<Resultado<string>>): Promise<Resultado<{ analysis: unknown }>> {
  const { blocked } = await checkGenQuota('video-forensic')
  if (blocked) return bloqueo(blocked)

  const session = await getVideoSession(id, userId)
  if (!session) return falla(404, 'Not found')

  const url = await leerUrl()
  if (!url.ok) return url
  const videoUrl = url.data

  try {
    // El tope de MAX_VIDEO_MB también se valida en el browser, pero eso es UX: un request armado
    // a mano se lo salta. Acá se comprueba con un HEAD —junto con el allowlist de host— sin bajar
    // el archivo, ANTES de gastar el ancho de banda de bajarlo para mandarlo inline.
    await headStorageFile(videoUrl, MAX_VIDEO_MB * 1024 * 1024)

    // ⚠️ EL VIDEO VA INLINE, en base64. El SDK de Google solo acepta un `fileUri` de su propia
    // Files API —una URL de Supabase no le sirve—, así que la única forma de mandárselo es el
    // `inlineData`. ⚠️ Por eso `MAX_VIDEO_MB` no es un capricho: el request se come el archivo
    // entero en memoria y el base64 lo infla ~33%.
    const inline = await fetchAsBase64(videoUrl, MAX_VIDEO_MB * 1024 * 1024)
    const video = { data: Buffer.from(inline.data, 'base64'), mediaType: inline.mimeType }
    const reparado = await desglosarVideo(video, `sesión ${id}`)

    await updateVideoSession(id, {
      step: STEP.PRODUCT,
      reference_video_url: videoUrl,
      forensic_analysis: reparado,
    })
    await recordGenQuota(id, 'video-forensic', userId)
    return { ok: true, data: { analysis: reparado } }
  } catch (err) {
    if (err instanceof PayloadTooLargeError)
      return falla(413, `El video pesa más de ${MAX_VIDEO_MB} MB. Recórtalo o bájale la calidad.`)
    console.error('[video-ads/analyze-reference]', err)
    return falla(500, 'No se pudo analizar el video. Inténtalo de nuevo.')
  }
}

// ─── FASE 4 + 4.5: identidad, avatar y perfil vocal ──────────────────────────

/**
 * El avatar SIEMPRE se genera y es una persona NUEVA: la foto del usuario la pudo sacar de
 * cualquier lado, así que reproducir esa cara sería publicar la imagen de alguien que no dio
 * permiso. La foto queda en `character_url` (referencia) y el avatar en `avatar_url`.
 * Exige el forense: la identidad copia vestuario y escena del original.
 * SIN foto (opcional desde el 2026-12-11) el tipo físico sale del `sujeto` del forense, con la
 * misma regla de la cara nueva.
 */
export async function construirPersonaje(id: string, userId: string | null, characterUrlPedida?: string, opts: { sinFoto?: boolean } = {}): Promise<Resultado<{ avatarUrl: string; consistencyBlock: string; voiceProfile: unknown }>> {
  const session = await getVideoSession(id, userId)
  if (!session) return falla(404, 'Not found')
  if (!session.forensic_analysis) return falla(409, 'Analiza el video de referencia primero')

  const characterUrl = characterUrlPedida ?? session.character_url
  // Sin foto solo si el caller lo pide (el workflow de la vista nueva). Las rutas viejas exigen la foto.
  if (!characterUrl && !opts.sinFoto) return falla(409, 'Sube la foto del personaje primero')
  const sinFoto = !characterUrl

  // Ya está construido PARA ESTA FOTO: se devuelve tal cual, ANTES del gate de cuota. ⚠️ La
  // comparación con `character_url` NO es de más: sin ella, cambiar la foto devolvía el avatar de
  // la ANTERIOR y el render usaba el viejo, sin error y sin nada en pantalla que lo dijera.
  if (session.avatar_url && session.consistency_block && session.voice_profile && session.character_url === characterUrl) {
    return { ok: true, data: { avatarUrl: session.avatar_url, consistencyBlock: session.consistency_block, voiceProfile: session.voice_profile } }
  }

  const { blocked } = await checkGenQuota('video-character')
  if (blocked) return bloqueo(blocked)

  try {
    // La foto va como part de imagen ANTES del texto: es la única fuente de la apariencia del
    // personaje. `fetchAsBase64` valida que el host sea el del bucket.
    const image = characterUrl ? await fetchAsBase64(characterUrl) : null
    const instruction = buildIdentityInstruction(
      {
        productName: session.product_name ?? '', productDescription: session.what_it_does ?? '',
        angle: session.angle ?? '', targetAudience: session.target_audience ?? '',
        problem: session.problem ?? '', characterDesc: '',
        characterEthnicity: '', accent: '', voice: '',
        constraints: session.constraints ?? '',
      },
      session.forensic_analysis,
      { sinFoto },
    )
    // `promptCreacion` va tal cual al generador de imagen: si nombra una fuente ("el video
    // original"), se le devuelve al modelo nombrada (R5, 2026-12-11).
    const identity = await callVideoAds(
      'character_identity', CharacterIdentityOut, CharacterIdentitySchema, buildCharacterParts(instruction, image),
      (i) => correccionDeFugas({ promptCreacion: i.promptCreacion }),
    )

    // El acabado se pega en código: es lo único que llega al generador de imagen.
    const promptImagen = promptDeAvatar(identity.promptCreacion)
    const avatar = await avatarConRespaldo(promptImagen)
    const avatarUrl = await uploadToStorage(id, avatar.data, avatar.mediaType, 'avatar')

    const voiceProfile = vozDe(identity)
    await updateVideoSession(id, {
      character_url: characterUrl,
      avatar_url: avatarUrl,
      character_prompt: promptImagen,
      consistency_block: identity.bloqueConsistencia,
      voice_profile: voiceProfile,
    })
    await recordGenQuota(id, 'video-character', userId)
    return { ok: true, data: { avatarUrl, consistencyBlock: identity.bloqueConsistencia, voiceProfile } }
  } catch (err) {
    console.error('[video-ads/character]', err)
    return falla(500, 'No se pudo construir el personaje.')
  }
}

/**
 * `gpt-image-2.5-sunburst` de primario y, si falla o vuelve vacío, `nano-banana-pro` con el MISMO
 * prompt (decisión del dueño del repo, 2026-09-17).
 *
 * ⚠️ EL RESPALDO NO ES DECORATIVO: está medido que el modelo de imagen de OpenAI rechaza por
 * moderación ~1 de cada 3 avatares con la misma foto y el mismo prompt.
 * ⚠️ SIN la regla de idioma (`reglaIdioma: false`): los modelos tienen que recibir exactamente el
 * prompt medido, y el avatar no lleva una sola letra. Desde el AI SDK (2026-12-11) eso vale para
 * los DOS: con los SDK directos el respaldo (`geminiGenerateImage`) sí la agregaba.
 *
 * Por el AI SDK con la ley del repo: sin reintentos contra el mismo modelo, 90 s al primario y
 * 60 s al de Google, que recibe '2K' como pedía `geminiGenerateImage` con ratio.
 */
function avatarConRespaldo(prompt: string) {
  return imagen({
    name: 'video_avatar',
    imagenes: [],
    texto: prompt,
    aspectRatio: '9:16',
    respaldo: NANO_BANANA_PRO,
    reglaIdioma: false,
    maxRetries: 0,
    imageSizeGoogle: '2K',
    timeoutGoogleMs: 60_000,
  })
}

// ─── FASE 2: la plantilla ────────────────────────────────────────────────────

export async function extraerPlantilla(id: string, userId: string | null): Promise<Resultado<{ template: unknown }>> {
  const { blocked } = await checkGenQuota('video-template')
  if (blocked) return bloqueo(blocked)

  const session = await getVideoSession(id, userId)
  if (!session) return falla(404, 'Not found')
  if (!session.forensic_analysis) return falla(409, 'Analiza el video de referencia primero')
  // Guard real de la FASE 0: el cliente deshabilita el botón, pero eso es conveniencia.
  if (!session.validation || !canProceed(session.validation))
    return falla(409, 'Completa la validación de datos antes de extraer la plantilla')

  // Segunda puerta de la reparación de cronometraje, para las sesiones cuyo análisis se guardó
  // ANTES de que el forense la aplicara. Es gratis e idempotente. Es seguro porque la reparación NO
  // toca `tiempo` (con el que `camaraDeLote` empareja).
  const { report: forensic, ajustes } = repairCutTiming(session.forensic_analysis, MIN_VISIBLE_SEG)
  if (ajustes.length) {
    console.warn(
      `[video-ads/extract-template] sesión ${id}: ${ajustes.length} cortes recronometrados sobre un análisis ya guardado:`,
      ajustes.map((a) => `corte ${a.n}: ${a.de.toFixed(1)}s → ${a.a.toFixed(1)}s`),
    )
    // Y se bajan las duraciones nuevas al guión YA adaptado, si lo hay: `generate-lotes` agrupa
    // sobre `adapted.tomas`, no sobre el forense. Se re-sincroniza en vez de borrar `adapted`
    // porque borrarlo tiraría las correcciones que el usuario escribió a mano.
    const resync = session.adapted ? resyncTomaDurations(session.adapted, forensic.cortes) : null
    await updateVideoSession(id, { forensic_analysis: forensic, ...(resync ? { adapted: resync } : {}) })
  }

  try {
    const draft = await callVideoAds('template_draft', TemplateDraftOut, TemplateDraftSchema, [{ text: buildTemplateInstruction(forensic) }])
    // Las tomas se arman con los cortes del forense, no con lo que devuelva el modelo.
    const armada = assembleTemplate(draft, forensic.cortes)
    // Se acotan los huecos ANTES de persistir (en la misma escritura): `extractSlots`/`fillTemplate`
    // numeran los huecos por orden de recorrido, así que ningún id guardado puede haberse calculado
    // sobre la plantilla previa a la fusión.
    const { template, reporte } = normalizeSlots(armada, forensic.cortes)
    if (reporte.antes !== reporte.despues || reporte.desalineadas.length || reporte.renombrados.length)
      console.warn(
        `[video-ads/extract-template] sesión ${id}: huecos ${reporte.antes} → ${reporte.despues}` +
        (reporte.desmarcados.length ? ` · desmarcados por universales: ${reporte.desmarcados.join(', ')}` : '') +
        (reporte.fusionados ? ` · fusionados en enumeraciones: ${reporte.fusionados}` : '') +
        (reporte.renombrados.length ? ` · renombrados por rol: ${reporte.renombrados.join(', ')}` : '') +
        (reporte.desalineadas.length ? ` · ⚠ tomas cuyo andamiaje NO copia su corte: ${reporte.desalineadas.join(', ')}` : ''),
      )
    // Una plantilla degenerada no se puede rellenar: se detecta acá, que es gratis.
    const problema = validateTemplate(template)
    if (problema) return falla(502, `La plantilla salió mal: ${problema} Vuelve a extraerla.`)

    await updateVideoSession(id, { step: STEP.TEMPLATE, template })
    await recordGenQuota(id, 'video-template', userId)
    return { ok: true, data: { template } }
  } catch (err) {
    console.error('[video-ads/extract-template]', err)
    return falla(500, 'No se pudo extraer la plantilla.')
  }
}

// ─── FASE 3: el guion adaptado ───────────────────────────────────────────────

export async function adaptarGuion(id: string, userId: string | null): Promise<Resultado<{ adapted: AdaptedScript }>> {
  const { blocked } = await checkGenQuota('video-adapt')
  if (blocked) return bloqueo(blocked)

  const session = await getVideoSession(id, userId)
  if (!session) return falla(404, 'Not found')
  if (!session.template || !session.forensic_analysis) return falla(409, 'Extrae la plantilla primero')
  // El gate de la FASE 0 se revalida en el servidor.
  if (!session.validation || !canProceed(session.validation)) return falla(409, 'Faltan datos por confirmar')

  try {
    const adapted = await escribirGuion(id, session as Parameters<typeof escribirGuion>[1])

    await updateVideoSession(id, { step: STEP.SCRIPT, adapted })
    await recordGenQuota(id, 'video-adapt', userId)
    return { ok: true, data: { adapted } }
  } catch (err) {
    console.error('[video-ads/adapt-script]', err)
    return falla(500, 'No se pudo adaptar el guión.')
  }
}

/**
 * El guion adaptado, SIN tocar la base: valores de los huecos, ajustes gramaticales y de concepto,
 * todo verificado en código. Lo persiste `adaptarGuion`; lo usa sin escribir la sonda
 * `scripts/probe-guion-conceptos.ts`.
 */
export async function escribirGuion(
  id: string,
  session: VideoSessionResponse & {
    template: NonNullable<VideoSessionResponse['template']>
    forensic_analysis: NonNullable<VideoSessionResponse['forensic_analysis']>
  },
): Promise<AdaptedScript> {
  const slots = extractSlots(session.template)
  const { valores, acciones, ajustes, conceptos } = await callVideoAds('slot_values', SlotValuesOut, SlotValuesSchema, [
    {
      text: buildAdaptInstruction(
        session.template,
        session.forensic_analysis,
        {
          productName: session.product_name ?? '',
          productDescription: session.what_it_does ?? '',
          angle: session.angle ?? '',
          targetAudience: session.target_audience ?? '',
          problem: session.problem ?? '',
          characterDesc: '', characterEthnicity: '', accent: '', voice: '',
          constraints: session.constraints ?? '',
        },
        session.product_scan,
        slots,
        // El acento lo infiere la FASE 4 del personaje y vive en el perfil de voz. Sin perfil
        // todavía, la locución sale en neutro.
        session.voice_profile?.acento || 'Español latino neutro',
        // El bloque de consistencia: lo que la FASE 4 dedujo de la FOTO del personaje.
        session.consistency_block ?? '',
      ),
    },
  ])

  // El guión lo arma código copiando la plantilla, no el modelo: fuera de los corchetes no cambia
  // ni una palabra. Los huecos vacíos quedan marcados y el usuario los escribe editando la línea.
  const mapa: Record<string, string> = {}
  for (const v of valores) mapa[v.id] = v.valor

  // Guard determinista antes de sustituir: un valor que es una frase entera produce texto ilegible.
  const { valores: limpios, rechazados } = rejectBadValues(session.template, mapa)
  if (rechazados.length) console.warn(`[video-ads/adapt-script] sesión ${id}: valores descartados por no ser valores:`, rechazados)

  const relleno = fillTemplate(session.template, limpios)

  // LA ÚNICA EXCEPCIÓN A LA COPIA LITERAL: el ajuste gramatical que el valor insertado provocó.
  // `acceptScaffoldFix` decide; lo rechazado se loguea y la toma queda como estaba.
  const ajustados: { n: number; antes: string; ahora: string; motivo: string }[] = []
  const slotsPorToma = new Map<number, Slot[]>()
  for (const sl of extractSlots(session.template)) slotsPorToma.set(sl.toma, [...(slotsPorToma.get(sl.toma) ?? []), sl])

  for (const aj of ajustes ?? []) {
    const toma = relleno.tomas.find((t) => t.n === aj.n)
    // El hueco nombrado tiene que existir EN ESA TOMA o en la ANTERIOR: una oración puede quedar
    // partida entre dos tomas, y la concordancia que rompe un valor cae a veces en la siguiente
    // (medido 2/2 en `bb530417`: "…con el [dosificador] que" en la toma 2 y "…ya no la volví a
    // conseguir" en la 3 — el ajuste se rechazaba por "el hueco no es de esa toma").
    const suyos = slotsPorToma.get(aj.n) ?? []
    const hueco = suyos.find((sl) => sl.id === aj.idHueco) ?? (slotsPorToma.get(aj.n - 1) ?? []).find((sl) => sl.id === aj.idHueco)
    if (!toma || !hueco) {
      console.warn(`[video-ads/adapt-script] sesión ${id}: ajuste de la toma ${aj.n} ignorado — el hueco ${aj.idHueco} no es de esa toma ni de la anterior`)
      continue
    }
    const veredicto = acceptScaffoldFix(toma.locucion, aj.locucion, limpios[hueco.id] ?? '', suyos.map((sl) => limpios[sl.id]).filter(Boolean))
    if (!veredicto.ok) {
      console.warn(`[video-ads/adapt-script] sesión ${id}: ajuste de la toma ${aj.n} rechazado — ${veredicto.motivo}`)
      continue
    }
    ajustados.push({ n: aj.n, antes: toma.locucion, ahora: aj.locucion.trim(), motivo: aj.motivo })
    toma.locucion = aj.locucion.trim()
  }
  // LA SEGUNDA EXCEPCIÓN (2026-12-11): un objeto o acción del producto ORIGINAL en el andamiaje. Va
  // después de los gramaticales (esos reemplazan la locución entera) y sobre la locución ya ajustada.
  for (const c of conceptos ?? []) {
    const toma = relleno.tomas.find((t) => t.n === c.n)
    if (!toma) continue
    const valoresToma = (slotsPorToma.get(c.n) ?? []).map((sl) => limpios[sl.id]).filter(Boolean)
    const veredicto = aceptarConcepto(toma.locucion, c.antes, c.ahora, valoresToma)
    if (!veredicto.ok) {
      console.warn(`[video-ads/adapt-script] sesión ${id}: concepto de la toma ${c.n} rechazado ("${c.antes}" → "${c.ahora}") — ${veredicto.motivo}`)
      continue
    }
    ajustados.push({ n: c.n, antes: toma.locucion, ahora: veredicto.locucion, motivo: `concepto: ${c.motivo}` })
    toma.locucion = veredicto.locucion
  }
  // ⚠️ EL RÓTULO DE LA TOMA SE SANEA ACÁ, EN EL PUNTO ÚNICO ANTES DE PERSISTIR, y no en cada
  // camino que escribe `locucion` (se intentó escritor por escritor y se olvidó el tercero).
  for (const t of relleno.tomas) t.locucion = quitarRotuloDeToma(t.locucion)

  // `guionFinal` se rearma después de los ajustes y del saneo: si no, el usuario leería el guion
  // corregido y el render mandaría el anterior.
  const guionFinal = relleno.tomas.map((t) => t.locucion).join(' ')
  if (ajustados.length) console.warn(`[video-ads/adapt-script] sesión ${id}: ${ajustados.length} andamiaje(s) ajustado(s)`)

  const porToma = new Map(acciones.map((a) => [a.n, a.accionVisual]))
  const cortes = session.forensic_analysis.cortes

  const adapted: AdaptedScript = {
    guionFinal,
    caracteresAdaptado: guionFinal.length,
    diferenciaCaracteres: guionFinal.length - session.forensic_analysis.guionOriginal.length,
    tomas: relleno.tomas.map((t, i) => ({
      n: t.n,
      tiempoOriginal: cortes[i]?.tiempo ?? '',
      duracionSeg: t.duracionSeg,
      // La coreografía la adapta el modelo; si no devolvió esa toma, cae a la de la plantilla.
      accionVisual: porToma.get(t.n)?.trim() || t.accionVisual,
      personaje: session.character_desc ?? '',
      producto: session.product_scan?.productDescription ?? session.product_name ?? '',
      locucion: t.locucion,
    })),
    // Se derivan del texto: `fillTemplate` deja un marcador por cada hueco sin valor.
    variablesPendientes: extractPending(guionFinal),
    // El texto de ANTES y no un contador: la justificación de permitir el cambio es que sea auditable.
    ajustesAndamiaje: ajustados,
  }
  return adapted
}

// ─── FASE 5: el render por lotes ─────────────────────────────────────────────

/**
 * Guarda el resultado (completo o parcial) sin dejar que un fallo de escritura se lleve puesto el
 * `taskId` de tareas ya pagadas: si la escritura falla, quedan al menos logueados con el id.
 */
async function saveRescue(id: string, lotes: Lote[]) {
  try {
    // `Math.round`: la columna `duration` es `int` y las duraciones dejaron de ser enteras.
    await updateVideoSession(id, { step: STEP.LOTES, lotes, duration: Math.round(totalDuration(lotes)), render_done: renderDone(lotes) })
  } catch (err) {
    console.error(
      `[video-ads/generate-lotes] sesión ${id}: no se pudo guardar el rescate; taskId ya pagados:`,
      lotes.filter((l) => l.taskId).map((l) => l.taskId),
      err,
    )
  }
}

/**
 * Lanza el render de los lotes (crea las tareas en KIE; no espera los videos).
 *
 * `resume` es la INTENCIÓN de reanudar; `isPaidResume` decide el HECHO comparando la huella. Sin
 * `resume`, con tareas ya creadas, es 409: un POST repetido no puede duplicar lotes pagados. Un
 * lote ya creado en KIE está PAGADO con la key del usuario: perder su `taskId` es dinero tirado.
 */
export async function generarLotes(id: string, userId: string | null, resume: boolean, obtenerKey: ObtenerKey): Promise<Resultado<{ lotes: Lote[] }>> {
  const session = await getVideoSession(id, userId)
  if (!session) return falla(404, 'Not found')
  const porToma = vaPorToma(session)
  if (!session.adapted || !session.voice_profile || (!porToma && !session.consistency_block)) return falla(409, 'Completa los pasos anteriores')
  if (!session.product_url || (!porToma && !(session.avatar_url ?? session.character_url))) return falla(409, 'Faltan las imágenes de personaje y producto')

  let adapted: AdaptedScript
  try {
    adapted = AdaptedScriptSchema.parse(session.adapted)
  } catch (err) {
    console.error('[video-ads/generate-lotes] guión adaptado corrupto', err)
    return falla(500, 'El guión guardado no es válido. Vuelve a adaptarlo desde el paso anterior.')
  }
  // Se mira el TEXTO, no solo la lista del modelo: un marcador que llega al render se lee en voz
  // alta dentro de un lote ya pagado.
  const marcadores = extractPending(adapted.guionFinal)
  if (marcadores.length || adapted.variablesPendientes.length)
    return falla(409, `El guión tiene variables sin completar: ${[...new Set([...marcadores, ...adapted.variablesPendientes])].join(', ')}`)

  // El camino (lotes de siempre o un clip por toma desde su ancla) y sus insumos, resueltos UNA vez
  // y por la misma función que `rehacerLote` (`planDeRender`): son parte del prompt de CADA clip y de
  // la huella.
  let plan: PlanDeRender
  try {
    plan = planDeRender(session, adapted, session.voice_profile)
  } catch (err) {
    return falla(409, err instanceof Error ? err.message : 'No se pudo preparar el render.')
  }
  const { lotes: agrupados, huella } = plan
  if (!agrupados.length) return falla(409, 'El guión no tiene tomas')

  const base: Lote[] = agrupados.map((l) => ({ ...l, scriptHash: huella }))

  const existentes = session.lotes ?? []
  if (existentes.some((l) => l.taskId) && !resume)
    return falla(409, 'Esta sesión ya tiene un render en curso o parcialmente completado. Reanúdalo en vez de reiniciar.', { lotes: existentes })

  const reanuda = isPaidResume(resume, existentes, base, huella)
  // `wasVirgin`: la fila nunca fue tocada por el render (`lotes` sigue en `null`). Es la única
  // situación en la que el claim atómico puede aplicar sin rechazar un reintento legítimo.
  const wasVirgin = session.lotes == null

  const seed: Lote[] = reanuda ? resumeSeed(base, existentes) : base
  const pendientes = seed.filter((l) => !l.taskId)
  if (!pendientes.length) return { ok: true, data: { lotes: seed } }

  // BYOK: sin key no se crea ninguna tarea (la primera llamada a KIE moriría con 401).
  const kieKey = await obtenerKey()
  if (!kieKey) return falla(400, SIN_KEY)

  // Sin gate de cuota (2026-11-23): el video no gasta créditos del plan y ya no hay tope per-step
  // ni backstop diario (ver gen-quota.ts). El render lo paga el usuario con su propia key de KIE.

  // Había taskId pagados pero NO es una reanudación: se abandonan, y abandonarlos EN SILENCIO es la
  // clase de fallo que el rescate existe para evitar — quedan logueados con el id de sesión.
  if (!reanuda && existentes.some((l) => l.taskId)) {
    const motivo = existentes.length !== base.length
      ? `otra cantidad de lotes (${existentes.length} → ${base.length})`
      : 'misma cantidad de lotes pero otro contenido (huella distinta)'
    console.error(
      `[video-ads/generate-lotes] sesión ${id}: el guión cambió — ${motivo}; se abandonan taskId ya pagados:`,
      existentes.filter((l) => l.taskId).map((l) => l.taskId),
    )
  }

  // Claim atómico: SOLO para el primer intento real sobre una sesión nunca tocada. Cierra el race de
  // un doble POST concurrente reclamando la fila ANTES de gastar en KIE.
  if (!reanuda && wasVirgin) {
    const claimed = await claimFreshLotes(id, { step: STEP.LOTES, lotes: seed, duration: Math.round(totalDuration(seed)), render_done: renderDone(seed) })
    if (!claimed) return falla(409, 'Esta sesión ya tiene un render en curso o parcialmente completado. Reanúdalo en vez de reiniciar.')
  }

  const lotes: Lote[] = []
  let promptError: string | null = null
  let apiError: unknown = null
  // Cuántas tareas se crearon REALMENTE en esta llamada: es lo único que decide si cobra una
  // `video-generation` nueva.
  let creados = 0

  try {
    for (const [i, lote] of seed.entries()) {
      if (lote.taskId) { lotes.push(lote); continue } // reanudado: ya pagado, no se recrea

      // Prompt, duración e imágenes por una sola fuente (`plan.armar`), la misma que usa `rehacerLote`.
      let prompt: string
      let durationSec: number
      let images: LoteImage[]
      try {
        ({ prompt, durationSec, images } = plan.armar(i))
      } catch (err) {
        promptError = err instanceof Error ? err.message : 'No se pudo armar el prompt del lote.'
        break
      }
      // Última red: `buildLotePrompt` garantiza el tope o lanza.
      if (prompt.length > KIE_PROMPT_MAX) {
        promptError = `El lote ${lote.n} quedó muy largo (${prompt.length} de ${KIE_PROMPT_MAX} caracteres). Acorta las líneas del guión.`
        break
      }

      const taskId = await createVideoTask({ images, prompt, durationSec }, kieKey)
      creados++
      lotes.push({ ...lote, duracionSeg: durationSec, prompt, taskId, status: 'waiting', videoUrl: null, failMsg: null })
      // Fila por lote: visibilidad del costo real. No topa nada.
      await recordGenQuota(id, 'video-render', userId)
    }
  } catch (err) {
    apiError = err
  }

  // Una sola fila de `video-generation` por llamada que efectivamente gastó dinero.
  if (!reanuda && creados > 0) await recordGenQuota(id, 'video-generation', userId)

  if (promptError) {
    // Los lotes que no llegaron a procesarse quedan como placeholder `idle`: sin esto la sesión
    // quedaba "terminada" con parte del video sin renderizar y sin salida.
    const rescatados = mergeRescue(seed, lotes)
    await saveRescue(id, rescatados)
    return falla(400, promptError, { lotes: rescatados })
  }
  if (apiError) {
    console.error('[video-ads/generate-lotes]', apiError)
    const rescatados = mergeRescue(seed, lotes)
    await saveRescue(id, rescatados)
    return falla(500, 'No se pudo iniciar el render de todos los lotes.')
  }

  // `saveRescue` también en el camino feliz: si la escritura falla, las tareas recién creadas
  // quedan al menos logueadas.
  await saveRescue(id, lotes)
  return { ok: true, data: { lotes } }
}

// ─── El sondeo de KIE ────────────────────────────────────────────────────────

type MirrorResult = { horizontal: false; url: string } | { horizontal: true; dims: { ancho: number; alto: number } }

const MSG_CLIP_HORIZONTAL = 'KIE devolvió este clip en formato horizontal (16:9) en vez de vertical (9:16). Reinténtalo para regenerarlo.'

// KIE borra sus archivos a los 14 días: el mp4 se copia al bucket. Antes de subirlo se verifica
// que sea vertical: con una sola imagen Grok ignora `aspect_ratio` y a veces devuelve 16:9.
async function mirror(sessionId: string, name: string, kieUrl: string): Promise<MirrorResult> {
  try {
    const res = await fetch(kieUrl, { signal: AbortSignal.timeout(120_000) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const buf = Buffer.from(await res.arrayBuffer())
    const dims = await dimensionesDeBuffer(buf).catch(() => null)
    if (dims && dims.ancho >= dims.alto) {
      console.warn('[video-ads/lote-status] KIE devolvió clip horizontal', sessionId, name, dims)
      return { horizontal: true, dims }
    }
    return { horizontal: false, url: await uploadToStorage(sessionId, buf, 'video/mp4', name) }
  } catch (err) {
    console.error('[video-ads/lote-status] no se pudo copiar al bucket', err)
    return { horizontal: false, url: kieUrl }
  }
}

// Host de nuestro proyecto Supabase: distingue una URL YA copiada de una que se quedó apuntando a
// KIE porque el mirror anterior falló (ese fallback era permanente y silencioso).
function ourStorageHost(): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL
  if (!base) return null
  try { return new URL(base).host } catch { return null }
}

function isMirrored(url: string): boolean {
  const host = ourStorageHost()
  if (!host) return false
  try { return new URL(url).host === host } catch { return false }
}

/** El progreso de KIE normalizado a 0–1 (llega como 0–100 o 0–1 según la tarea). */
const progreso01 = (p: number) => Math.max(0, Math.min(1, p > 1 ? p / 100 : p))

/**
 * Consulta en KIE los lotes en curso, copia los mp4 al bucket y reconcilia `render_done`. Los
 * taskId salen SIEMPRE de la fila, nunca del cliente. Sin key se salta solo el SONDEO.
 */
export async function sondearLotes(id: string, userId: string | null, obtenerKey: ObtenerKey): Promise<Resultado<{ lotes: Lote[]; done: boolean }>> {
  const session = await getVideoSession(id, userId)
  if (!session) return falla(404, 'Not found')
  if (!session.lotes?.length) return { ok: true, data: { lotes: [], done: false } }

  const kieKey = await obtenerKey()
  const lotes: Lote[] = []
  let changed = false

  for (const l of session.lotes) {
    if (l.videoUrl && isMirrored(l.videoUrl)) { lotes.push(l); continue }
    if (l.videoUrl) {
      // El mirror de la vez anterior falló: el video ya está listo, solo falta copiarlo.
      const m = await mirror(id, `lote-${l.n}`, l.videoUrl)
      if (m.horizontal) {
        changed = true
        lotes.push({ ...l, status: 'fail', videoUrl: null, failMsg: MSG_CLIP_HORIZONTAL })
        continue
      }
      if (m.url !== l.videoUrl) changed = true
      lotes.push({ ...l, videoUrl: m.url })
      continue
    }
    if (!l.taskId || !kieKey) { lotes.push(l); continue }
    try {
      const d = await getTaskDetail(l.taskId, kieKey)
      if (d.videoUrl) {
        const m = await mirror(id, `lote-${l.n}`, d.videoUrl)
        if (m.horizontal) {
          changed = true
          lotes.push({ ...l, status: 'fail', videoUrl: null, failMsg: MSG_CLIP_HORIZONTAL, progreso: progreso01(d.progress) })
          continue
        }
        changed = true
        lotes.push({ ...l, status: d.state, videoUrl: m.url, failMsg: d.failMsg, progreso: progreso01(d.progress) })
        continue
      }
      const progreso = progreso01(d.progress)
      if (d.state !== l.status || d.failMsg !== l.failMsg || progreso !== (l.progreso ?? 0)) changed = true
      lotes.push({ ...l, status: d.state, videoUrl: null, failMsg: d.failMsg, progreso })
    } catch (err) {
      console.error('[video-ads/lote-status]', err)
      lotes.push(l)
    }
  }

  const done = renderDone(lotes)
  // `render_done` puede estar desincronizado de `done` sin que nada se haya movido (filas legadas):
  // por eso el OR.
  if (changed || done !== session.render_done) {
    const first = lotes.find((l) => l.videoUrl)?.videoUrl ?? null
    await updateVideoSession(id, { lotes, render_done: done, ...(first ? { video_url: first } : {}) })
  }
  return { ok: true, data: { lotes, done } }
}

// ─── Re-render de UN lote ────────────────────────────────────────────────────

/**
 * Re-renderiza UN lote con los MISMOS insumos que `generarLotes`: mismo prompt, misma huella, solo
 * cambia el sorteo del modelo. Pagado con la key del USUARIO, sin tope (el video no gasta créditos
 * del plan). El reparto tiene que coincidir con lo guardado.
 */
export async function rehacerLote(id: string, userId: string | null, n: number, obtenerKey: ObtenerKey): Promise<Resultado<{ lotes: Lote[] }>> {
  const session = await getVideoSession(id, userId)
  if (!session) return falla(404, 'Not found')

  const guardados = session.lotes ?? []
  const i = guardados.findIndex((l) => l.n === n)
  if (!Number.isInteger(n) || i < 0) return falla(400, `No existe el lote ${n}`)
  if (isInFlight(guardados[i])) return falla(409, `El lote ${n} todavía se está renderizando`)
  if (!session.adapted || !session.voice_profile) return falla(409, 'Completa los pasos anteriores')

  let plan: PlanDeRender
  let armado: ReturnType<PlanDeRender['armar']>
  try {
    plan = planDeRender(session, AdaptedScriptSchema.parse(session.adapted), session.voice_profile)
    if (plan.lotes.length !== guardados.length)
      return falla(409, `El guión cambió y ahora produce ${plan.lotes.length} clips en vez de ${guardados.length}: genera el video de nuevo.`)
    armado = plan.armar(i)
  } catch (err) {
    return falla(400, err instanceof Error ? err.message : 'No se pudo armar el lote')
  }

  const kieKey = await obtenerKey()
  if (!kieKey) return falla(400, SIN_KEY)

  let taskId: string
  try {
    taskId = await createVideoTask({ images: armado.images, prompt: armado.prompt, durationSec: armado.durationSec }, kieKey)
  } catch (err) {
    console.error('[video-ads/rerender-lote]', err)
    return falla(502, 'KIE no aceptó la tarea. Intenta de nuevo.')
  }

  // Solo se toca ESTE lote; los hermanos conservan su clip y su huella.
  const nuevo: Lote = {
    ...plan.lotes[i], duracionSeg: armado.durationSec, prompt: armado.prompt, taskId,
    status: 'waiting', videoUrl: null, failMsg: null, scriptHash: plan.huella,
  }
  const lotes = guardados.map((l, k) => (k === i ? nuevo : l))
  await updateVideoSession(id, { lotes, render_done: renderDone(lotes) })
  await recordGenQuota(id, 'video-render', userId)
  return { ok: true, data: { lotes } }
}
