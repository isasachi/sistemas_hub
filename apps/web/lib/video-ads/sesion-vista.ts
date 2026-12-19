// La fila de `video_sessions` → la `VideoSesion` que lee la vista nueva (lib/client/ports/video.ts).
// PURO: sin base ni red, para probarlo solo. Lo usa `sesiones.ts`.
//
// Todo lo que la vista muestra como estado se DERIVA de columnas que escribe el motor (forense,
// guion, lotes) o los workflows (analizando, adaptando, avatar). Nada se guarda dos veces.
import type { CheckPlan, ClipPlan, ClipRender, PlanRender, VideoEstado, VideoSesion } from '@/lib/client/ports/video'
import type { Lote } from './lotes'
import { lotesDelPlan, vaPorToma } from './plan-render'
import { anclasListas, visualesVigentes } from './visuales'
import { necesitaAvatar } from './storyboard'
import { TomasVisualesSchema } from './anclas'
import { MontajeSchema } from './montaje'
import { isInFlight } from './lote-ui'
import { claveAvatar } from './character'
import { extractPending } from './pending'
import { leerDuracionObjetivo, leerVozPreferida, plantillaIdDeUrl } from './plantillas'
import type { SesionRow } from './sesiones-db'

/**
 * Un trabajo en segundo plano que no terminó en este tiempo se da por muerto: la vista deja de
 * esperarlo y deja volver a intentar. El forense de un video de 14 MB tarda ~1-2 min; adaptar
 * (producto + plantilla + guion, esperando al avatar) ~2-4 min. 12 min es holgado.
 */
export const VENCE_MS = 12 * 60_000

/** Lo que la vista necesita de la ficha para los checks del plan. */
export interface FichaParaVideo {
  /** Hay foto propia del producto (mockup de marca o subida). */
  tieneFoto: boolean
}

const vivo = (desde: string | null, ahora: number) => !!desde && ahora - Date.parse(desde) <= VENCE_MS
const avance = (desde: string | null, ahora: number, tipicoMs: number) =>
  Math.min(0.95, Math.max(0.02, desde ? (ahora - Date.parse(desde)) / tipicoMs : 0))

/** Un lote ya se lanzó en KIE (tiene tarea): el plan quedó aprobado. */
export const renderLanzadoEn = (lotes: Lote[] | null) => (lotes ?? []).some((l) => !!l.taskId)

export function estadoDe(row: SesionRow, ahora = Date.now()): VideoEstado {
  const lotes = row.lotes ?? []
  if (renderLanzadoEn(lotes)) {
    if (lotes.some(isInFlight)) return 'renderizando'
    return lotes.every((l) => l.videoUrl) ? 'listo' : 'parcial'
  }
  if (row.analisis_estado === 'analizando' && vivo(row.analisis_desde, ahora)) return 'analizando'
  if (row.adaptacion_estado === 'adaptando' && vivo(row.adaptacion_desde, ahora)) return 'adaptando'
  if (row.adapted && row.forensic_analysis) return 'esperando_aprobacion'
  return 'lista_para_adaptar'
}

/**
 * Los clips del plan. Antes del render se agrupan con la MISMA función que usa el render
 * (`groupIntoLotes`, sobre el guion y los cortes): lo que se aprueba es lo que se renderiza. Después,
 * son los lotes guardados.
 *
 * Una toma larga se parte en varias (y se renumera): `indice` dice de qué toma del guion sale cada
 * parte, para que lo editado vuelva a su lugar (`edicionesDe`). Cuántas partes da cada toma se
 * cuenta con la MISMA función sobre esa toma sola: el reparto de una toma no depende de las otras
 * (`groupIntoLotes` hace un `flatMap` toma por toma), así que la cuenta es exacta. Emparejar por
 * `tiempoOriginal` no sirve: dos tomas pueden compartir ventana.
 */
export function clipsDelPlan(row: Pick<SesionRow, 'adapted' | 'forensic_analysis' | 'lotes' | 'tomas_visuales'>): ClipPlan[] {
  if (!row.adapted) return []
  const tomas = row.adapted.tomas
  const cortes = row.forensic_analysis?.cortes ?? []
  // El reparto del plan sale de la MISMA decisión que el render (`lotesDelPlan`, plan-render.ts):
  // lotes de siempre, o un clip por toma en las sesiones con escenas.
  const lotes = renderLanzadoEn(row.lotes) ? row.lotes! : lotesDelPlan(row, tomas, cortes)
  const duenos = tomas.flatMap((t, j) => {
    const partes = lotesDelPlan(row, [t], cortes).reduce((n, l) => n + l.tomas.length, 0)
    return Array.from({ length: partes }, () => j)
  })
  // La escena (imagen ancla) de cada toma, si ya está: el usuario aprueba viendo de dónde arranca
  // cada clip.
  const tv = TomasVisualesSchema.safeParse(row.tomas_visuales)
  const anclaDe = new Map(tv.success ? tv.data.tomas.map((t) => [t.n, t.ancla]) : [])
  let k = 0
  return lotes.map((l) => ({
    n: l.n,
    duracionSeg: l.duracionSeg,
    tomas: l.tomas.map((t) => ({ n: t.n, indice: duenos[k++] ?? tomas.length - 1, dice: t.locucion, seVe: t.accionVisual })),
    anclaUrl: anclaDe.get(l.tomas[0]?.n) ?? null,
  }))
}

/**
 * Lo editado en el plan → las ediciones por toma del guion (`applyScriptEdits`). Las partes de una
 * misma toma se juntan en orden; solo cuenta como edición si el texto de la toma cambió.
 */
export function edicionesDe(actuales: ClipPlan[], editados: ClipPlan[]): Record<number, string> {
  const juntar = (clips: ClipPlan[]) => {
    const m = new Map<number, string[]>()
    for (const c of clips) for (const t of c.tomas) m.set(t.indice, [...(m.get(t.indice) ?? []), t.dice.trim()])
    return new Map([...m].map(([k, v]) => [k, v.join(' ')]))
  }
  const antes = juntar(actuales)
  const ahora = juntar(editados)
  const out: Record<number, string> = {}
  for (const [i, texto] of ahora) if (antes.has(i) && antes.get(i) !== texto) out[i] = texto
  return out
}

function checksDe(row: SesionRow, ficha: FichaParaVideo, avatarListo: boolean): CheckPlan[] {
  const cortes = row.forensic_analysis?.cortes.length ?? 0
  const meta = row.reference_meta
  const vertical = !meta || meta.alto >= meta.ancho
  const pendientes = row.adapted ? [...new Set([...extractPending(row.adapted.guionFinal), ...row.adapted.variablesPendientes])] : []
  const tvVigente = vaPorToma(row) ? visualesVigentes(row) : null
  const sinPersonaje = !!tvVigente && !necesitaAvatar(tvVigente.tomas) && !row.character_url
  return [
    {
      id: 'referencia', ok: !!row.forensic_analysis && vertical, bloquea: true,
      label: `Referencia desglosada en ${cortes} cortes`,
      ayuda: vertical ? 'Sube el video de referencia y espera a que se desglose' : 'Sube una referencia vertical (9:16)',
    },
    { id: 'producto', ok: !!row.product_name, bloquea: false, label: 'Producto de tu ficha', ayuda: 'Completa el nombre del producto en la ficha' },
    {
      id: 'foto', ok: !!row.product_url || ficha.tieneFoto, bloquea: true, label: 'Foto de tu producto',
      ayuda: 'Agrega una foto de tu producto en la ficha o genera tu marca en Branding',
    },
    sinPersonaje && !!row.voice_profile
      ? { id: 'personaje', ok: true, bloquea: false, label: 'Sin personaje en cámara' }
      : {
          id: 'personaje', ok: avatarListo, bloquea: true, label: 'Avatar del personaje listo',
          ayuda: row.character_url ? 'Espera a que el avatar esté listo' : 'Vuelve a adaptar para crear el avatar desde la referencia, o sube una foto',
        },
    {
      id: 'guion', ok: pendientes.length === 0, bloquea: true, label: 'Guion completo',
      ayuda: `Completa en "Editar guion" lo que falta: ${pendientes.join(', ')}`,
    },
    // Solo en las sesiones de un clip por toma: sin la escena de cada toma no hay de dónde arrancar.
    ...(vaPorToma(row)
      ? [{
          id: 'escenas' as const, ok: anclasListas(tvVigente), bloquea: true,
          label: 'Escenas del video preparadas',
          ayuda: row.anclas_error ?? 'Vuelve a adaptar para preparar las escenas que faltan',
        }]
      : []),
    {
      id: 'restricciones', ok: true, bloquea: false,
      label: row.constraints?.trim() ? 'Restricciones aplicadas al guion' : 'Sin restricciones',
    },
  ]
}

function clipRender(l: Lote): ClipRender {
  if (l.videoUrl) return { estado: 'listo', videoUrl: l.videoUrl, posterUrl: null }
  if (!l.taskId) return { estado: 'sin_iniciar' }
  if (l.status === 'fail') return { estado: 'error', mensaje: l.failMsg ?? 'KIE no pudo renderizar este clip. Reintenta.' }
  if (l.status === 'generating') return { estado: 'renderizando', progreso: l.progreso ?? 0 }
  return { estado: 'en_cola' }
}

export function aVideoSesion(row: SesionRow, ficha: FichaParaVideo, ahora = Date.now()): VideoSesion {
  const estado = estadoDe(row, ahora)
  const meta = row.reference_meta

  // ── Referencia ──
  let referencia: VideoSesion['referencia'] = null
  if (row.reference_video_url || row.reference_name) {
    const analisis: NonNullable<VideoSesion['referencia']>['analisis'] =
      row.analisis_estado === 'analizando' && vivo(row.analisis_desde, ahora)
        ? { estado: 'analizando', progreso: avance(row.analisis_desde, ahora, 90_000) }
        : row.forensic_analysis && row.analisis_estado !== 'error'
          ? { estado: 'lista', cortes: row.forensic_analysis.cortes.length }
          : {
              estado: 'error',
              mensaje: row.analisis_estado === 'error' && row.analisis_error
                ? row.analisis_error
                : row.analisis_estado === 'analizando'
                  ? 'El desglose se cortó y no se cobró. Vuelve a subir el video.'
                  : 'La subida del video no terminó. Vuelve a subirlo.',
            }
    referencia = {
      nombre: row.reference_name ?? 'Video de referencia',
      duracionSeg: Math.round(row.forensic_analysis?.duracionTotalSeg ?? meta?.duracionSeg ?? 0),
      orientacion: meta && meta.ancho > meta.alto ? 'horizontal' : 'vertical',
      // Las plantillas del catálogo traen su póster al lado del video (`plantillas-db.ts`).
      posterUrl: row.reference_video_url?.includes('/video-plantillas/') ? row.reference_video_url.replace(/\.mp4(\?|$)/, '.jpg$1') : null,
      analisis,
    }
  }

  // ── Personaje ──
  // Sin foto, el avatar de la descripción (`AVATAR_SIN_FOTO`) solo existe una vez pedido al adaptar.
  const deEstaFoto = row.avatar_para === claveAvatar(row)
  const avatarListo = deEstaFoto && row.avatar_estado === 'listo' && !!row.avatar_url && !!row.consistency_block && !!row.voice_profile
  let personaje: VideoSesion['personaje'] = null
  if (row.character_url || deEstaFoto) {
    const avatar: NonNullable<VideoSesion['personaje']>['avatar'] = avatarListo
      ? { estado: 'listo' }
      : deEstaFoto && row.avatar_estado === 'error'
        ? { estado: 'error', mensaje: row.avatar_error ?? 'No salió el avatar y no se cobró. Sube otra foto.' }
        : { estado: 'construyendo' }
    personaje = {
      nombre: row.character_url ? 'Personaje' : 'Desde la referencia',
      // Sin foto se muestra el avatar mismo cuando ya está.
      fotoUrl: row.character_url ?? (avatarListo ? row.avatar_url : null),
      desdeReferencia: !row.character_url,
      avatar,
    }
  }

  // ── Plan y clips ──
  const clipsPlan = row.forensic_analysis ? clipsDelPlan(row) : []
  const plan: PlanRender | null = row.adapted && clipsPlan.length
    ? { clips: clipsPlan, duracionSeg: Math.round(clipsPlan.reduce((n, c) => n + c.duracionSeg, 0) * 10) / 10, checks: checksDe(row, ficha, avatarListo) }
    : null
  const clips: ClipRender[] = renderLanzadoEn(row.lotes)
    ? row.lotes!.map(clipRender)
    : plan ? plan.clips.map(() => ({ estado: 'sin_iniciar' as const })) : []

  const adaptandoVivo = row.adaptacion_estado === 'adaptando' && vivo(row.adaptacion_desde, ahora)
  const adaptacionError = row.adaptacion_estado === 'error'
    ? row.adaptacion_error ?? 'No salió el guion. Vuelve a adaptarlo.'
    : row.adaptacion_estado === 'adaptando' && !adaptandoVivo
      ? 'La adaptación se cortó y no se cobró. Vuelve a adaptar el guion.'
      : null

  const plantillaId = plantillaIdDeUrl(row.reference_video_url)

  return {
    id: row.id,
    fichaId: row.ficha_id ?? '',
    titulo: row.angle?.trim() || 'Video sin ángulo',
    creadaEn: row.created_at,
    estado,
    origen: 'referencia',
    plantillaId,
    referencia,
    personaje,
    entrada: {
      angulo: row.angle ?? '',
      problema: row.problem ?? '',
      restricciones: row.constraints ?? '',
      duracion: leerDuracionObjetivo(row.reference_meta?.duracionObjetivo),
      voz: leerVozPreferida(row.voice),
    },
    // Guion (~2,5 min) + escenas: storyboard ~30 s, prompts y dos olas de imágenes (~1,5 min).
    adaptacion: adaptandoVivo ? avance(row.adaptacion_desde, ahora, 240_000) : null,
    adaptacionError,
    plan,
    clips,
    montaje: (() => { const m = MontajeSchema.safeParse(row.montaje); return m.success ? m.data : null })(),
  }
}
