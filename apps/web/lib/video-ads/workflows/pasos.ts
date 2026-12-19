// Los PASOS durables de la vista nueva de video (Workflow SDK, `"use step"`). Cada uno llama al
// MOTOR (`motor.ts`), el mismo código que las rutas de siempre: acá solo se decide el orden y se
// deja escrito el estado que la vista lee (analizando, avatar, adaptando).
//
// ⚠️ LOS PASOS QUE GASTAN NO TIRAN (el forense, el avatar): devuelven cómo terminó. Un paso que tira
// se REINTENTA, y el forense es una llamada de video pagada por el hub; el motor ya trae sus propios
// reintentos medidos. Los de texto barato (preparar el producto, sondear) sí pueden tirar.
import { fotoPropia } from '@ph/shared'
import { getFichaRow, toFicha } from '@/lib/fichas/db'
import { checkGenQuota, recordGenQuota } from '@/lib/gen-quota'
import { fetchAsBase64 } from '@/lib/storage'
import { getKieKey } from '@/lib/user-settings'
import { analizarReferencia, construirPersonaje, extraerPlantilla, adaptarGuion, sondearLotes, mensajeDe } from '../motor'
import { escanearProducto } from '../producto'
import { buildValidationMatrix } from '../validation'
import { isInFlight } from '../lote-ui'
import { actualizarSesion, getSesionInterna, reclamarAnclas, reclamarAvatar, reclamarAvatarSinFoto, reclamarSondeo, type SesionRow } from '../sesiones-db'
import { AVATAR_SIN_FOTO, claveAvatar, VOZ_SIN_PERSONA } from '../character'
import { escribirGuionDesdeFormato } from '../formato-guion'
import { productoFisico } from '../lotes'
import { leerDuracionObjetivo, leerVozPreferida, plantillaIdDeUrl, plantillaVideoDe } from '../plantillas'
import { STEP } from '../steps'
import { necesitaAvatar, type Storyboard } from '../storyboard'
import { obtenerStoryboard, prepararVisuales, visualesVigentes } from '../visuales'

const MAX_FOTO = 10 * 1024 * 1024

async function cargar(id: string): Promise<SesionRow> {
  const row = await getSesionInterna(id)
  if (!row) throw new Error(`sesión de video ${id} no existe (¿se eliminó?)`)
  return row
}

// ─── El desglose de la referencia ────────────────────────────────────────────

export async function pasoAnalizar(id: string): Promise<'listo' | 'error'> {
  'use step'
  try {
    const row = await cargar(id)
    const url = row.reference_video_url
    if (!url) throw new Error('la sesión no tiene referencia')
    if (row.forensic_analysis && row.analisis_estado === 'lista') return 'listo'
    const r = await analizarReferencia(id, row.user_id, async () => ({ ok: true, data: url }))
    if (r.ok) {
      await actualizarSesion(id, { analisis_estado: 'lista', analisis_error: null })
      return 'listo'
    }
    await actualizarSesion(id, { analisis_estado: 'error', analisis_error: await mensajeDe(r) })
    return 'error'
  } catch (e) {
    console.error(`[video] análisis de ${id} falló`, e)
    await actualizarSesion(id, { analisis_estado: 'error', analisis_error: 'No se pudo analizar el video. Vuelve a subirlo.' }).catch(() => {})
    return 'error'
  }
}

// ─── El avatar ───────────────────────────────────────────────────────────────

/**
 * Construye el avatar de la foto ACTUAL, si nadie lo está construyendo (reclamo atómico: lo pueden
 * pedir a la vez el análisis que termina y la foto que llega). Sin foto lo construye de la
 * descripción del desglose, pero solo si se pide (`sinFoto`): lo pide la adaptación, no el análisis,
 * para no gastar uno que la foto que suba el usuario después dejaría inservible.
 */
export async function pasoAvatar(id: string, opts: { sinFoto?: boolean } = {}): Promise<'listo' | 'error' | 'saltado'> {
  'use step'
  try {
    const row = await cargar(id)
    const url = claveAvatar(row)
    if (!row.forensic_analysis || (url === AVATAR_SIN_FOTO && !opts.sinFoto)) return 'saltado'
    if (row.avatar_para === url && row.avatar_estado === 'listo') return 'listo'
    if (!(await (url === AVATAR_SIN_FOTO ? reclamarAvatarSinFoto(id, url) : reclamarAvatar(id, url)))) return 'saltado'
    const r = await construirPersonaje(id, row.user_id, row.character_url ?? undefined, { sinFoto: url === AVATAR_SIN_FOTO })
    // Mientras se construía pudo llegar otra foto: el resultado es de ESTA y así queda marcado.
    if (r.ok) {
      await actualizarSesion(id, { avatar_estado: 'listo', avatar_error: null, avatar_para: url })
      return 'listo'
    }
    await actualizarSesion(id, { avatar_estado: 'error', avatar_error: `${await mensajeDe(r)} ${url === AVATAR_SIN_FOTO ? 'Vuelve a adaptar o sube una foto.' : 'Sube otra foto o vuelve a intentarlo.'}` })
    return 'error'
  } catch (e) {
    console.error(`[video] avatar de ${id} falló`, e)
    await actualizarSesion(id, { avatar_estado: 'error', avatar_error: 'No salió el avatar. Sube otra foto del personaje.' }).catch(() => {})
    return 'error'
  }
}

/**
 * Cómo está el avatar de la foto actual (para que la adaptación lo espere). 'sin_foto' = no hay foto
 * y el de la descripción todavía no se pidió.
 */
export async function estadoAvatar(id: string): Promise<'listo' | 'construyendo' | 'error' | 'sin_foto'> {
  'use step'
  const row = await cargar(id)
  const clave = claveAvatar(row)
  if (row.avatar_para !== clave) return clave === AVATAR_SIN_FOTO ? 'sin_foto' : 'construyendo'
  return row.avatar_estado === 'listo' ? 'listo' : row.avatar_estado === 'error' ? 'error' : 'construyendo'
}

// ─── La adaptación ───────────────────────────────────────────────────────────

/**
 * El producto y la validación de la FASE 0, desde la ficha (la vista nueva no los pregunta). El
 * escaneo se repite solo si cambió la foto del producto. Devuelve un mensaje si no se puede seguir.
 */
export async function pasoPrepararAdaptacion(id: string): Promise<string | null> {
  'use step'
  const row = await cargar(id)
  const fichaRow = row.ficha_id ? await getFichaRow(row.ficha_id, row.user_id ?? '') : null
  if (!fichaRow) return 'No encontramos la ficha de este video. Ábrela otra vez.'
  const foto = fotoPropia(toFicha(fichaRow).fotos)
  if (!foto) return 'Tu ficha no tiene foto del producto. Agrégala en la ficha o genera tu marca en Branding.'

  const datos = { productName: row.product_name ?? '', whatItDoes: row.what_it_does ?? '', targetAudience: row.target_audience ?? '' }
  if (row.product_url !== foto.url || !row.product_scan) {
    const { blocked } = await checkGenQuota('video-product')
    if (blocked) return ((await blocked.json().catch(() => ({}))) as { error?: string }).error ?? 'No se pudo analizar el producto. Vuelve a intentarlo.'
    const img = await fetchAsBase64(foto.url, MAX_FOTO)
    const scan = await escanearProducto(img, datos)
    await actualizarSesion(id, { product_url: foto.url, product_scan: scan })
    await recordGenQuota(id, 'video-product', row.user_id)
  }

  // La matriz de la FASE 0: el servidor sabe qué entregó el usuario, no hace falta un modelo.
  const validation = buildValidationMatrix(
    {
      productName: datos.productName, productDescription: datos.whatItDoes, angle: row.angle ?? '',
      targetAudience: datos.targetAudience, problem: row.problem ?? '', characterDesc: '',
      characterEthnicity: '', accent: '', voice: '', constraints: row.constraints ?? '',
    },
    !!row.character_url,
    true,
  )
  await actualizarSesion(id, { validation })
  return null
}

/** La plantilla sale del desglose: se extrae una vez por referencia. */
export async function pasoPlantilla(id: string): Promise<string | null> {
  'use step'
  const row = await cargar(id)
  if (row.template) return null
  const r = await extraerPlantilla(id, row.user_id)
  return r.ok ? null : mensajeDe(r)
}

export async function pasoGuion(id: string): Promise<string | null> {
  'use step'
  const row = await cargar(id)
  const r = await adaptarGuion(id, row.user_id)
  if (!r.ok) return mensajeDe(r)
  // La adaptación NO se cierra acá: falta preparar las escenas (`pasoAnclas`), y la vista tiene que
  // seguir en "adaptando" hasta que estén. La cierra `cerrarAdaptacion`.
  return null
}

/** El motivo que dejó `pasoAnclas` al fallar, para la vista. */
export async function errorDeAnclas(id: string): Promise<string | null> {
  'use step'
  return (await cargar(id)).anclas_error
}

/** Cierra la adaptación: guion y escenas listos, la vista pasa al plan. */
export async function cerrarAdaptacion(id: string): Promise<void> {
  'use step'
  await actualizarSesion(id, { adaptacion_estado: null, adaptacion_error: null })
}

export async function fallarAdaptacion(id: string, mensaje: string): Promise<void> {
  'use step'
  await actualizarSesion(id, { adaptacion_estado: 'error', adaptacion_error: mensaje })
}

// ─── El sondeo de KIE ────────────────────────────────────────────────────────

const TRAMO_MS = 3 * 60_000

export async function pasoReclamarSondeo(id: string): Promise<boolean> {
  'use step'
  return reclamarSondeo(id, new Date(Date.now() + TRAMO_MS))
}

/** Una vuelta: consulta KIE, copia los mp4 al bucket y extiende el reclamo. */
export async function pasoSondear(id: string): Promise<{ enCurso: boolean }> {
  'use step'
  const row = await cargar(id)
  const userId = row.user_id
  const r = await sondearLotes(id, userId, async () => (userId ? getKieKey(userId) : null))
  if (!r.ok) throw new Error(`sondeo de ${id}: ${r.error}`)
  const enCurso = r.data.lotes.some(isInFlight)
  if (enCurso) await actualizarSesion(id, { sondeo_hasta: new Date(Date.now() + TRAMO_MS).toISOString() })
  return { enCurso }
}

export async function pasoSoltarSondeo(id: string): Promise<void> {
  'use step'
  await actualizarSesion(id, { sondeo_hasta: null })
}

// ─── El guion original desde blueprint (plantillas del catálogo) ────────────

/**
 * Cuando la sesión viene de una plantilla del catálogo (`plantillaIdDeUrl`), redacta un guion
 * 100 % original con su propia duración, escenarios, paleta y voz a partir del `BlueprintFormato`,
 * evitando clonar el MP4 demo. Devuelve `esPlantilla: false` para referencias subidas por el
 * usuario (siguen el camino forense + Fill-in-the-Blank intacto). NO tira: es una llamada pagada.
 */
export async function pasoGuionDePlantilla(
  id: string,
): Promise<
  | { esPlantilla: false }
  | { esPlantilla: true; ok: true; storyboard: Storyboard; requierePersona: boolean }
  | { esPlantilla: true; ok: false; error: string }
> {
  'use step'
  try {
    const row = await cargar(id)
    const pid = plantillaIdDeUrl(row.reference_video_url)
    if (!pid) return { esPlantilla: false }
    const plantilla = plantillaVideoDe(pid)
    if (!plantilla) return { esPlantilla: false }

    const { blocked } = await checkGenQuota('video-adapt')
    if (blocked) {
      const error = ((await blocked.json().catch(() => ({}))) as { error?: string }).error ?? 'No se pudo escribir el guion desde la plantilla. Vuelve a intentarlo.'
      return { esPlantilla: true, ok: false, error }
    }

    const r = await escribirGuionDesdeFormato({
      plantilla,
      producto: {
        nombre: row.product_name ?? 'el producto',
        queHace: row.what_it_does ?? '',
        descripcionFisica: productoFisico(row.product_scan?.productDescription ?? ''),
        publico: row.target_audience ?? '',
      },
      entrada: {
        angulo: row.angle ?? '',
        problema: row.problem ?? '',
        restricciones: row.constraints ?? '',
        duracion: leerDuracionObjetivo(row.reference_meta?.duracionObjetivo),
        voz: row.character_url ? 'auto' : leerVozPreferida(row.voice),
      },
    })

    await actualizarSesion(id, {
      forensic_analysis: r.forensic,
      adapted: r.adapted,
      template: null,
      step: STEP.SCRIPT,
      tomas_visuales: null,
      anclas_estado: null,
      anclas_error: null,
      ...(row.character_url ? {} : { voice_profile: r.voiceProfile }),
    })
    await recordGenQuota(id, 'video-adapt', row.user_id)

    return {
      esPlantilla: true,
      ok: true,
      storyboard: r.storyboard,
      requierePersona: plantilla.blueprint.requierePersona,
    }
  } catch (e) {
    console.error(`[video] guion desde plantilla de ${id} falló`, e)
    return {
      esPlantilla: true,
      ok: false,
      error: 'No pudimos escribir el guion desde la plantilla. Vuelve a adaptar.',
    }
  }
}

// ─── El storyboard (qué se ve, estilo y si hay rostro) ──────────────────────

/**
 * Storyboard ANTES del avatar (2026-12-19): así las referencias sin persona real (b-roll de
 * producto, animación 3D, motion graphics) no generan un avatar humano innecesario. Reusa el
 * storyboard vigente si ya está guardado; NO tira (es una llamada de video del hub).
 */
export async function pasoStoryboard(
  id: string,
): Promise<{ ok: true; storyboard: Storyboard; requierePersona: boolean } | { ok: false; error: string }> {
  'use step'
  try {
    const row = await cargar(id)
    if (!row.forensic_analysis || !row.reference_video_url) {
      return { ok: false, error: 'Falta la referencia desglosada. Sube el video de referencia.' }
    }
    const previo = visualesVigentes(row)?.storyboard ?? null
    const storyboard = previo ?? await obtenerStoryboard(row.reference_video_url, row.forensic_analysis.cortes, row.id, row.user_id)
    return { ok: true, storyboard, requierePersona: necesitaAvatar(storyboard.cortes) }
  } catch (e) {
    console.error(`[video] storyboard de ${id} falló`, e)
    return { ok: false, error: 'No pudimos leer las escenas del video de referencia. Vuelve a adaptar.' }
  }
}

/** Perfil vocal por defecto cuando la referencia no tiene persona en cuadro y no se subió foto. */
export async function pasoVozSinPersonaje(id: string): Promise<void> {
  'use step'
  const row = await cargar(id)
  if (row.voice_profile) return
  await actualizarSesion(id, { voice_profile: VOZ_SIN_PERSONA })
}

// ─── Las anclas por toma (2026-12-11) ────────────────────────────────────────

/**
 * Storyboard → prompts de toma → una imagen ancla por toma, en `tomas_visuales`. Gasta (video, texto
 * e imágenes del hub), así que NO tira: deja el estado para la vista. Un reintento genera solo las
 * anclas que faltan (`prepararVisuales` reusa lo guardado si la huella coincide).
 *
 * Es el último paso de `adaptarWorkflow` (cableado el 2026-12-11, tras la sonda P10 de
 * docs/refactors/video-ads-2026-12-11.md): toda sesión adaptada desde entonces renderiza un clip por
 * toma (`plan-render.ts`).
 */
export async function pasoAnclas(id: string, storyboard?: Storyboard): Promise<'listas' | 'error' | 'saltado'> {
  'use step'
  try {
    if (!(await reclamarAnclas(id))) return 'saltado'
    const row = await cargar(id)
    const r = await prepararVisuales(row, row.user_id, undefined, storyboard)
    const falla = r.fallidas.length
      ? `No salieron las escenas de ${r.fallidas.length === 1 ? 'la toma' : 'las tomas'} ${r.fallidas.join(', ')}. Vuelve a intentarlo.`
      : null
    await actualizarSesion(id, { tomas_visuales: r.visuales, anclas_estado: falla ? 'error' : 'listas', anclas_error: falla })
    return falla ? 'error' : 'listas'
  } catch (e) {
    console.error(`[video] anclas de ${id} fallaron`, e)
    await actualizarSesion(id, { anclas_estado: 'error', anclas_error: 'No pudimos preparar las escenas del video. Vuelve a intentarlo.' }).catch(() => {})
    return 'error'
  }
}
