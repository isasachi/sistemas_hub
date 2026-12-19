// La vista NUEVA del generador de video (front 2026-10-19): las reglas de cada acción del puerto
// (`lib/client/ports/video.ts`). Las rutas son delgadas y llaman acá. Lo lento corre en workflows
// (`workflows/`), que esto lanza por `ctx.lanzar`; lo que cada paso HACE vive en `motor.ts`, el mismo
// código que usan las rutas de siempre.
//
// ⚠️ Lo único que gasta dinero del usuario es el render (su key de KIE). Aprobar crea las tareas EN
// la request (`generarLotes`: rápido, y así el error —sin key, prompt largo— vuelve a la vista) y un
// workflow sondea KIE hasta que terminan.
import { fotoPropia } from '@ph/shared'
import type { ClipPlan, MetaVideo, VideoCuenta, VideoEntrada, VideoSesion } from '@/lib/client/ports/video'
import { getFichaRow, toFicha } from '@/lib/fichas/db'
import { createSignedUpload, fetchAsBuffer, storagePublicUrl } from '@/lib/storage'
import { getKieKey } from '@/lib/user-settings'
import { applyScriptEdits, AdaptedScriptSchema } from './adapt'
import { generarLotes, rehacerLote, mensajeDe } from './motor'
import { isInFlight } from './lote-ui'
import {
  actualizarSesion, borrarSesion, crearSesionRow, getSesionRow, listarSesionRows, type ReferenceMetaRow, type SesionRow,
} from './sesiones-db'
import { aVideoSesion, clipsDelPlan, edicionesDe, estadoDe, renderLanzadoEn } from './sesion-vista'
import { claveDelUnido, hayRecortes, MontajeSchema, montajePorDefecto, validarMontaje, type Segmento } from './montaje'
import type { ClipListo } from './concat'
import { ForensicReportSchema, type ForensicReport } from './forensic'
import { archivoPlantillaVideo } from './plantillas-db'
import { leerVozPreferida, plantillaVideoDe } from './plantillas'

function metaConDuracion(meta: ReferenceMetaRow | null, duracion: VideoEntrada['duracion']): ReferenceMetaRow | null {
  if (!meta) return null
  if (duracion === 'corto' || duracion === 'estandar' || duracion === 'largo') {
    return { duracionSeg: meta.duracionSeg, ancho: meta.ancho, alto: meta.alto, duracionObjetivo: duracion }
  }
  return { duracionSeg: meta.duracionSeg, ancho: meta.ancho, alto: meta.alto }
}

const vozParaColumna = (voz: VideoEntrada['voz']): string | null =>
  voz === 'mujer' || voz === 'varon' ? voz : null

export class VideoError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message)
  }
  get body() {
    return { error: this.message }
  }
}

export type LanzamientoVideo =
  | { tipo: 'analisis'; id: string }
  | { tipo: 'avatar'; id: string }
  | { tipo: 'adaptar'; id: string }
  | { tipo: 'sondeo'; id: string }

export interface Ctx {
  userId: string
  lanzar: (l: LanzamientoVideo) => Promise<string>
}

const VIDEOS = ['video/mp4', 'video/quicktime', 'video/webm']
const FOTOS = ['image/jpeg', 'image/png', 'image/webp']

// ─── Lecturas ────────────────────────────────────────────────────────────────

async function filaDe(userId: string, id: string): Promise<SesionRow> {
  const row = await getSesionRow(id, userId)
  if (!row || !row.ficha_id) throw new VideoError('No encontramos ese video. Ábrelo otra vez desde el historial.', 404)
  return row
}

async function fichaDe(row: Pick<SesionRow, 'ficha_id'>, userId: string) {
  const f = row.ficha_id ? await getFichaRow(row.ficha_id, userId) : null
  return f ? toFicha(f) : null
}

async function vista(row: SesionRow, userId: string): Promise<VideoSesion> {
  const ficha = await fichaDe(row, userId)
  return aVideoSesion(row, { tieneFoto: !!(ficha && fotoPropia(ficha.fotos)) })
}

/**
 * Una sesión por id. Si hay clips en curso en KIE y ningún sondeo vivo (el workflow se cayó, o
 * terminó justo cuando se lanzó otro clip), se lanza uno: la vista que relee cura el render.
 */
export async function obtener(ctx: Ctx, id: string): Promise<VideoSesion> {
  const row = await filaDe(ctx.userId, id)
  if ((row.lotes ?? []).some(isInFlight) && (!row.sondeo_hasta || Date.parse(row.sondeo_hasta) < Date.now())) {
    await ctx.lanzar({ tipo: 'sondeo', id }).catch((e) => console.error('[video] no se pudo relanzar el sondeo', e))
  }
  return vista(row, ctx.userId)
}

export async function actual(ctx: Ctx, fichaId: string): Promise<VideoSesion | null> {
  const [row] = await listarSesionRows(ctx.userId, fichaId, 1)
  return row ? obtener(ctx, row.id) : null
}

export async function listar(userId: string, fichaId: string | null, limit: number) {
  const rows = await listarSesionRows(userId, fichaId, limit)
  return rows.map((r) => ({
    sesion: aVideoSesion(r, { tieneFoto: true }),
    actualizadaEn: r.actualizada_en,
  }))
}

export async function cuenta(userId: string): Promise<VideoCuenta> {
  return { kieConectada: !!(await getKieKey(userId)) }
}

export async function borrar(userId: string, id: string): Promise<void> {
  if (!(await borrarSesion(id, userId))) throw new VideoError('No encontramos ese video. Recarga el historial.', 404)
}

// ─── La referencia ───────────────────────────────────────────────────────────

/**
 * Prepara la subida de una referencia. Con `base` sin renderizar, la reemplaza en esa misma sesión
 * (descarta desglose, plantilla y guion; conserva la entrada y el personaje). Si la base ya se
 * renderizó, o no hay base, crea una sesión nueva que hereda la entrada y el avatar ya pagado
 * (decisión del dueño, 2026-10-19).
 */
export async function prepararReferencia(
  ctx: Ctx,
  a: { fichaId: string; base: string | null; nombre: string; mimeType: string; meta: MetaVideo | null; entrada: VideoEntrada },
): Promise<{ sesion: VideoSesion; subida: { signedUrl: string; publicUrl: string } }> {
  if (!VIDEOS.includes(a.mimeType)) throw new VideoError('Ese archivo no es un video que podamos leer. Súbelo en MP4, MOV o WEBM.')
  if (a.meta && a.meta.ancho > a.meta.alto) throw new VideoError('El video es horizontal. Sube una referencia vertical (9:16), como las de TikTok o Reels.')
  const row = await sesionParaReferencia(ctx, a)
  const subida = await createSignedUpload(row.id, 'reference-video', a.mimeType)
  return { sesion: await vista(row, ctx.userId), subida }
}

/**
 * Una PLANTILLA del catálogo como referencia (2026-12-15): la sesión arranca con el video y su
 * desglose ya hechos (`scripts/generar-plantillas-video.ts`), así que no se analiza ni se paga el
 * forense. Mismas reglas de base que `prepararReferencia`. Si la foto del personaje ya estaba, arranca
 * su avatar, que es lo que hace el análisis al terminar.
 */
export async function usarPlantilla(
  ctx: Ctx,
  a: { fichaId: string; base: string | null; plantillaId: string; entrada: VideoEntrada },
): Promise<VideoSesion> {
  const p = plantillaVideoDe(a.plantillaId)
  if (!p) throw new VideoError('Esa plantilla ya no existe. Elige otra.', 404)
  const forense = await leerForense(archivoPlantillaVideo(p.id, 'forense.json'))
  const row = await sesionParaReferencia(
    ctx,
    {
      ...a, nombre: p.nombreReferencia,
      meta: { duracionSeg: forense.duracionTotalSeg, ancho: 720, alto: 1280 },
    },
    {
      reference_video_url: archivoPlantillaVideo(p.id, 'mp4'),
      forensic_analysis: forense,
      analisis_estado: 'lista', analisis_desde: new Date().toISOString(), analisis_error: null,
    },
  )
  if (row.character_url) await ctx.lanzar({ tipo: 'avatar', id: row.id }).catch((e) => console.error('[video] no se pudo lanzar el avatar', e))
  return obtener(ctx, row.id)
}

async function leerForense(url: string): Promise<ForensicReport> {
  try {
    const { buffer } = await fetchAsBuffer(url)
    return ForensicReportSchema.parse(JSON.parse(buffer.toString('utf-8')))
  } catch (e) {
    console.error('[video] no se pudo leer el desglose de la plantilla', url, e)
    throw new VideoError('Esa plantilla no está disponible ahora. Elige otra o sube tu referencia.', 503)
  }
}

/** La sesión que recibe una referencia nueva: la base sin renderizar se reusa; si no, una nueva que hereda. */
async function sesionParaReferencia(
  ctx: Ctx,
  a: { fichaId: string; base: string | null; nombre: string; meta: MetaVideo | null; entrada: VideoEntrada },
  extra?: Partial<SesionRow>,
): Promise<SesionRow> {
  const fichaRow = await getFichaRow(a.fichaId, ctx.userId)
  if (!fichaRow) throw new VideoError('No encontramos esa ficha. Elige otra en la barra de arriba.', 404)
  const ficha = toFicha(fichaRow)

  const base = a.base ? await getSesionRow(a.base, ctx.userId) : null
  if (base && base.ficha_id === a.fichaId && estadoDe(base) === 'analizando')
    throw new VideoError('Todavía estamos desglosando la referencia anterior. Espera a que termine.', 409)

  const comun: Partial<SesionRow> = {
    reference_name: a.nombre.slice(0, 200),
    reference_meta: metaConDuracion(a.meta, a.entrada.duracion),
    reference_video_url: null,
    analisis_estado: null, analisis_desde: null, analisis_error: null,
    // Lo que el avatar y el guion leen del producto: sale de la ficha.
    product_name: ficha.nombre,
    what_it_does: [ficha.problema, ...ficha.beneficios].filter(Boolean).join('. '),
    target_audience: ficha.publico,
    angle: a.entrada.angulo.trim(), problem: a.entrada.problema.trim(), constraints: a.entrada.restricciones.trim(),
    voice: vozParaColumna(a.entrada.voz),
  }

  let row: SesionRow
  if (base && base.ficha_id === a.fichaId && !renderLanzadoEn(base.lotes)) {
    const limpiarAvatar: Partial<SesionRow> = !base.character_url
      ? {
          avatar_url: null, avatar_para: null, avatar_estado: null, avatar_error: null,
          consistency_block: null, voice_profile: null, character_prompt: null,
        }
      : {}
    await actualizarSesion(base.id, {
      ...comun,
      forensic_analysis: null, template: null, adapted: null, validation: null, lotes: null,
      tomas_visuales: null, anclas_estado: null, anclas_desde: null, anclas_error: null, montaje: null,
      render_done: false, video_url: null, adaptacion_estado: null, adaptacion_error: null, step: 0,
      ...limpiarAvatar,
      ...extra,
    })
    row = (await getSesionRow(base.id, ctx.userId))!
  } else {
    const hereda: Partial<SesionRow> = base && base.ficha_id === a.fichaId && base.character_url
      ? {
          character_url: base.character_url, avatar_url: base.avatar_url, avatar_para: base.avatar_para,
          avatar_estado: base.avatar_estado, consistency_block: base.consistency_block,
          voice_profile: base.voice_profile, character_prompt: base.character_prompt,
        }
      : {}
    row = await crearSesionRow({ ...comun, ...hereda, ...extra, user_id: ctx.userId, ficha_id: a.fichaId })
  }
  return row
}

/** La URL que se aceptan como subida: del bucket y de la carpeta de ESTA sesión. */
const esDeLaSesion = (id: string, url: string) => url.startsWith(storagePublicUrl(`${id}/`))

/** La referencia ya está en el bucket: arranca el desglose. */
export async function confirmarReferencia(ctx: Ctx, id: string, url: string): Promise<VideoSesion> {
  const row = await filaDe(ctx.userId, id)
  if (!esDeLaSesion(id, url)) throw new VideoError('La subida no es de este video. Vuelve a subir la referencia.')
  if (renderLanzadoEn(row.lotes)) throw new VideoError('Este video ya se renderizó. Sube la referencia para empezar uno nuevo.', 409)
  await actualizarSesion(id, {
    reference_video_url: url, analisis_estado: 'analizando', analisis_desde: new Date().toISOString(), analisis_error: null,
  })
  await ctx.lanzar({ tipo: 'analisis', id }).catch(async (e) => {
    console.error('[video] no se pudo lanzar el análisis', e)
    await actualizarSesion(id, { analisis_estado: 'error', analisis_error: 'No pudimos empezar el desglose. Vuelve a subir el video.' })
  })
  return obtener(ctx, id)
}

// ─── El personaje ────────────────────────────────────────────────────────────

export async function prepararPersonaje(ctx: Ctx, id: string, mimeType: string): Promise<{ signedUrl: string; publicUrl: string }> {
  const row = await filaDe(ctx.userId, id)
  if (!FOTOS.includes(mimeType)) throw new VideoError('Esa foto no la podemos leer. Súbela en JPG, PNG o WEBP.')
  if (renderLanzadoEn(row.lotes)) throw new VideoError('Este video ya se renderizó con su personaje. Empieza uno nuevo para cambiarlo.', 409)
  return createSignedUpload(id, `character-${Date.now()}`, mimeType)
}

/**
 * La foto ya está en el bucket. Si el desglose está listo, se construye el avatar; si todavía corre,
 * queda en cola y lo construye el workflow del análisis al terminar (la identidad copia vestuario y
 * escena del original, así que necesita el desglose).
 */
export async function confirmarPersonaje(ctx: Ctx, id: string, url: string): Promise<VideoSesion> {
  const row = await filaDe(ctx.userId, id)
  if (!esDeLaSesion(id, url)) throw new VideoError('La subida no es de este video. Vuelve a subir la foto.')
  if (renderLanzadoEn(row.lotes)) throw new VideoError('Este video ya se renderizó con su personaje. Empieza uno nuevo para cambiarlo.', 409)
  await actualizarSesion(id, { character_url: url })
  if (row.forensic_analysis && estadoDe(row) !== 'analizando') {
    await ctx.lanzar({ tipo: 'avatar', id }).catch((e) => console.error('[video] no se pudo lanzar el avatar', e))
  }
  return obtener(ctx, id)
}

// ─── El guion ────────────────────────────────────────────────────────────────

/** Escribe el guion con la estructura de la referencia (no gasta). Corre en un workflow. */
export async function adaptar(ctx: Ctx, id: string, e: VideoEntrada): Promise<VideoSesion> {
  const row = await filaDe(ctx.userId, id)
  const estado = estadoDe(row)
  if (renderLanzadoEn(row.lotes)) throw new VideoError('Este video ya se renderizó. Sube otra referencia para empezar uno nuevo.', 409)
  if (estado === 'analizando') throw new VideoError('Todavía estamos desglosando la referencia. Espera a que termine.', 409)
  if (estado === 'adaptando') throw new VideoError('El guion ya se está escribiendo. Espera a que termine.', 409)
  if (!row.forensic_analysis) throw new VideoError('Falta la referencia desglosada. Sube el video de referencia.', 409)
  if (!e.angulo.trim() || !e.problema.trim()) throw new VideoError('Faltan el ángulo o el problema. Escríbelos en el panel.')
  const ficha = await fichaDe(row, ctx.userId)
  if (!ficha || !fotoPropia(ficha.fotos))
    throw new VideoError('Tu ficha no tiene foto del producto. Agrégala en la ficha o genera tu marca en Branding.', 409)
  const vozNueva = leerVozPreferida(e.voz)
  const vozPrevia = leerVozPreferida(row.voice)
  const metaBase: ReferenceMetaRow | null = row.reference_meta ?? (
    row.forensic_analysis
      ? { duracionSeg: row.forensic_analysis.duracionTotalSeg, ancho: 720, alto: 1280 }
      : null
  )
  const limpiarAvatarPorVoz: Partial<SesionRow> = !row.character_url && vozNueva !== vozPrevia
    ? {
        avatar_url: null, avatar_para: null, avatar_estado: null, avatar_error: null,
        consistency_block: null, voice_profile: null, character_prompt: null,
      }
    : {}
  await actualizarSesion(id, {
    angle: e.angulo.trim(), problem: e.problema.trim(), constraints: e.restricciones.trim(),
    reference_meta: metaConDuracion(metaBase, e.duracion),
    voice: vozParaColumna(e.voz),
    product_name: ficha.nombre, what_it_does: [ficha.problema, ...ficha.beneficios].filter(Boolean).join('. '),
    target_audience: ficha.publico,
    adaptacion_estado: 'adaptando', adaptacion_desde: new Date().toISOString(), adaptacion_error: null,
    ...limpiarAvatarPorVoz,
  })
  await ctx.lanzar({ tipo: 'adaptar', id }).catch(async (err) => {
    console.error('[video] no se pudo lanzar la adaptación', err)
    await actualizarSesion(id, { adaptacion_estado: 'error', adaptacion_error: 'No pudimos empezar a escribir el guion. Vuelve a intentarlo.' })
  })
  return obtener(ctx, id)
}

/**
 * Lo que se DICE, editado a mano. Lo que SE VE no se edita (entra en la huella del render). Las
 * partes de una toma partida vuelven juntas a su toma (`edicionesDe`).
 */
export async function guardarGuion(ctx: Ctx, id: string, clips: ClipPlan[]): Promise<VideoSesion> {
  const row = await filaDe(ctx.userId, id)
  if (renderLanzadoEn(row.lotes)) throw new VideoError('Este guion ya se renderizó: no se puede editar.', 409)
  if (!row.adapted || !row.forensic_analysis) throw new VideoError('Todavía no hay guion. Adáptalo primero.', 409)
  if (clips.some((c) => c.tomas.some((t) => !t.dice.trim())))
    throw new VideoError('Hay una toma sin texto. Escribe lo que dice o descarta los cambios.')
  if (clips.some((c) => c.tomas.some((t) => t.dice.length > 600)))
    throw new VideoError('Una toma pasa de 600 caracteres. Acórtala: no entra en el clip.')
  let adapted
  try {
    adapted = AdaptedScriptSchema.parse(row.adapted)
  } catch {
    throw new VideoError('El guion guardado no es válido. Vuelve a adaptarlo.', 500)
  }
  const ediciones = edicionesDe(clipsDelPlan(row), clips)
  if (Object.keys(ediciones).length) {
    // La diferencia se mide contra el original del forense, no contra la versión anterior.
    const editado = applyScriptEdits(adapted, ediciones, row.forensic_analysis.guionOriginal.length)
    await actualizarSesion(id, { adapted: editado })
  }
  return obtener(ctx, id)
}

// ─── El render ───────────────────────────────────────────────────────────────

/** Aprueba el plan: crea las tareas en KIE (su key) y lanza el sondeo. */
export async function aprobar(ctx: Ctx, id: string): Promise<VideoSesion> {
  const row = await filaDe(ctx.userId, id)
  const v = await vista(row, ctx.userId)
  if (v.estado !== 'esperando_aprobacion' || !v.plan) throw new VideoError('Este plan ya no está esperando aprobación. Recarga la página.', 409)
  const bloqueo = v.plan.checks.find((c) => !c.ok && c.bloquea)
  if (bloqueo) throw new VideoError(`Falta un paso antes de renderizar: ${bloqueo.ayuda ?? bloqueo.label}.`, 409)
  // La foto del producto entra al render: si el guion se escribió antes de tenerla, se toma ahora.
  if (!row.product_url) {
    const ficha = await fichaDe(row, ctx.userId)
    const foto = ficha ? fotoPropia(ficha.fotos) : null
    if (foto) await actualizarSesion(id, { product_url: foto.url })
  }
  const r = await generarLotes(id, ctx.userId, !!row.lotes, () => getKieKey(ctx.userId))
  if (!r.ok) throw new VideoError(await mensajeDe(r), r.status)
  await ctx.lanzar({ tipo: 'sondeo', id }).catch((e) => console.error('[video] no se pudo lanzar el sondeo', e))
  return obtener(ctx, id)
}

/**
 * Un clip: sin iniciar (nunca se creó su tarea) → reanuda el render; con error o ya listo → se
 * rehace solo ese clip. Cada render gasta en la cuenta de KIE del usuario.
 */
export async function reintentarClip(ctx: Ctx, id: string, clip: number): Promise<VideoSesion> {
  const row = await filaDe(ctx.userId, id)
  const lotes = row.lotes ?? []
  const lote = lotes[clip - 1]
  if (!renderLanzadoEn(lotes) || !lote) throw new VideoError('Ese clip no existe en este video. Recarga la página.', 404)
  if (isInFlight(lote)) throw new VideoError('Ese clip todavía se está renderizando. Espera a que termine.', 409)
  const key = () => getKieKey(ctx.userId)
  const r = lote.taskId ? await rehacerLote(id, ctx.userId, lote.n, key) : await generarLotes(id, ctx.userId, true, key)
  if (!r.ok) throw new VideoError(await mensajeDe(r), r.status)
  await ctx.lanzar({ tipo: 'sondeo', id }).catch((e) => console.error('[video] no se pudo lanzar el sondeo', e))
  return obtener(ctx, id)
}

// ─── El editor: el montaje ───────────────────────────────────────────────────

/**
 * Guarda el orden y los recortes del video final. Solo con todos los clips listos (el editor se abre
 * ahí). No gasta: opera sobre clips ya pagados. Un montaje igual al de siempre se guarda como `null`.
 */
export async function guardarMontaje(ctx: Ctx, id: string, montaje: Segmento[]): Promise<VideoSesion> {
  const row = await filaDe(ctx.userId, id)
  if (estadoDe(row) !== 'listo') throw new VideoError('El editor se abre cuando todos los clips están listos. Espera a que terminen.', 409)
  const duraciones = (row.lotes ?? []).map((l) => l.duracionSeg)
  const error = validarMontaje(montaje, duraciones)
  if (error) throw new VideoError(error)
  const deSiempre = JSON.stringify(montaje) === JSON.stringify(montajePorDefecto(duraciones))
  await actualizarSesion(id, { montaje: deSiempre ? null : montaje })
  return obtener(ctx, id)
}

/**
 * Los tramos del video unido, ya resueltos a URLs, y la clave de su caché. `null` si falta algún
 * clip. Con montaje guardado, el video es el del editor; sin él, todos los clips en orden.
 */
export async function unidoDe(userId: string, id: string): Promise<{ tramos: ClipListo[]; clave: string } | null> {
  const row = await filaDe(userId, id)
  const urls = (row.lotes ?? []).map((l) => l.videoUrl ?? '')
  if (!urls.length || urls.some((u) => !u)) return null
  const m = MontajeSchema.safeParse(row.montaje)
  const montaje = m.success && !validarMontaje(m.data, (row.lotes ?? []).map((l) => l.duracionSeg)) ? m.data : null
  const tramos: ClipListo[] = montaje
    ? montaje.map((s) => ({ videoUrl: urls[s.clip - 1], ...(hayRecortes([s], (row.lotes ?? []).map((l) => l.duracionSeg)) ? { desde: s.desde, hasta: s.hasta } : {}) }))
    : urls.map((videoUrl) => ({ videoUrl }))
  return { tramos, clave: claveDelUnido(urls, montaje) }
}

// ─── Descargas ───────────────────────────────────────────────────────────────

const ruta = (id: string, q: string) => `/api/generador-video-ads/videos/${encodeURIComponent(id)}/archivo?${q}`

/** Los archivos para bajar. Pasan por la ruta `archivo`: `<a download>` no baja de otro origen. */
export async function descargas(userId: string, id: string, modo: 'clips' | 'unido', clip?: number): Promise<{ nombre: string; url: string }[]> {
  const row = await filaDe(userId, id)
  const lotes = row.lotes ?? []
  const listos = lotes.map((l, i) => ({ l, n: i + 1 })).filter(({ l }) => !!l.videoUrl)
  if (!listos.length) throw new VideoError('Todavía no hay clips listos para descargar. Espera a que terminen.', 409)
  if (modo === 'unido') {
    if (listos.length < lotes.length) throw new VideoError('Faltan clips por terminar. Reintenta los que faltan y vuelve a descargar.', 409)
    return [{ nombre: 'video-completo.mp4', url: ruta(id, 'unido=1') }]
  }
  const elegidos = clip ? listos.filter((x) => x.n === clip) : listos
  if (!elegidos.length) throw new VideoError('Ese clip todavía no está listo. Espera a que termine.', 409)
  return elegidos.map(({ n }) => ({ nombre: `clip-${n}.mp4`, url: ruta(id, `clip=${n}`) }))
}

/** Lo que baja la ruta `archivo`: la URL del clip o, para el unido, las de todos en orden. */
export async function videosDe(userId: string, id: string): Promise<string[]> {
  const row = await filaDe(userId, id)
  return (row.lotes ?? []).map((l) => l.videoUrl ?? '')
}
