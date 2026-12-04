// Los TRABAJOS EN CURSO del usuario en todas las herramientas: la píldora "N en curso" de la barra
// superior y "En curso ahora" del inicio. Solo lectura: cada herramienta ya guarda qué está
// corriendo (sus workflows lo marcan), acá se junta.
//
// Cada fuente tiene su propio "colgado": un trabajo que no se movió en su plazo se da por muerto y
// no se muestra (los mismos plazos con que cada vista deja de mostrarlo como "generando").
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Job } from '@/lib/client/types'
import { SECTION_BY_ID, type SectionId } from '@/lib/landing-v2/catalog'
import { VENCE_ANALISIS_MS, VENCE_SECCION_MS } from '@/lib/landing-v2/landings-vista'
import { VENCE_MS as VENCE_MARCA_MS } from '@/lib/branding/marcas'
import { MODO_REBRANDING } from '@/lib/branding/marcas-db'
import { VENCE_MS as VENCE_VIDEO_MS } from '@/lib/video-ads/sesion-vista'
import { isInFlight } from '@/lib/video-ads/lote-ui'
import type { Lote } from '@/lib/video-ads/lotes'
import { sessionHref } from '@/lib/tools'

let _db: SupabaseClient | null = null
function getDb(): SupabaseClient {
  if (!_db) _db = createClient((process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL)!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } })
  return _db
}

/** Una pieza de anuncio que no se movió en este plazo se da por colgada. */
const VENCE_PIEZA_MS = 15 * 60_000
/** El render de video sondea KIE hasta 1 h; un poco más de margen. */
const VENCE_RENDER_MS = 75 * 60_000

const desde = (ms: number, ahora: number) => new Date(ahora - ms).toISOString()
const vivo = (iso: string | null | undefined, ms: number, ahora: number) => !!iso && ahora - Date.parse(iso) < ms

type Fuente = (userId: string, ahora: number) => Promise<Job[]>

const anuncios: Fuente = async (userId, ahora) => {
  const db = getDb()
  const { data: lotes, error } = await db.from('anuncio_lotes').select('id, titulo, created_at')
    .eq('user_id', userId).gte('created_at', desde(24 * 60 * 60_000, ahora))
  if (error) throw new Error(`anuncio_lotes: ${error.message}`)
  if (!lotes?.length) return []
  const { data: piezas, error: e2 } = await db.from('anuncio_piezas').select('lote_id, estado, updated_at').in('lote_id', lotes.map((l) => l.id))
  if (e2) throw new Error(`anuncio_piezas: ${e2.message}`)
  const out: Job[] = []
  for (const l of lotes) {
    const suyas = (piezas ?? []).filter((p) => p.lote_id === l.id && p.estado !== 'cancelado')
    const vivas = suyas.filter((p) => (p.estado === 'en_cola' || p.estado === 'generando') && vivo(p.updated_at, VENCE_PIEZA_MS, ahora))
    if (!vivas.length) continue
    const hecho = suyas.filter((p) => p.estado === 'listo').length
    out.push({
      id: `anuncios:${l.id}`, tool: 'generador-anuncios', titulo: l.titulo, estado: 'generando',
      hecho, total: suyas.length, detalle: `${hecho} de ${suyas.length} anuncios listos`,
      href: sessionHref('generador-anuncios', l.id), creadoEn: l.created_at,
    })
  }
  return out
}

const branding: Fuente = async (userId, ahora) => {
  const { data, error } = await getDb().from('branding_sessions').select('id, brand_name, en_curso, actualizada_en')
    .eq('user_id', userId).not('en_curso', 'is', null).not('ficha_id', 'is', null)
  if (error) throw new Error(`branding_sessions: ${error.message}`)
  return (data ?? [])
    .filter((m) => vivo(m.en_curso?.desde, VENCE_MARCA_MS, ahora))
    .map((m): Job => {
      const e = m.en_curso as { etapa: 'direccion' | 'logos' | 'piezas'; hecho: number; total: number; desde: string }
      const detalle = e.etapa === 'direccion' ? 'Proponiendo la dirección de marca'
        : e.etapa === 'logos' ? `Generando logos · ${e.hecho} de ${e.total}`
          : `Generando etiqueta y mockup · ${e.hecho} de ${e.total}`
      return {
        id: `branding:${m.id}`, tool: 'generador-branding', titulo: m.brand_name?.trim() || 'Tu marca', estado: 'generando',
        ...(e.etapa === 'direccion' ? {} : { hecho: e.hecho, total: e.total }),
        detalle, href: sessionHref('generador-branding', m.id), creadoEn: e.desde,
      }
    })
}

/** Los rebrandings (sin ficha, `source_mode = 'rebranding'`): la fuente de marcas exige `ficha_id`. */
const rebranding: Fuente = async (userId, ahora) => {
  const { data, error } = await getDb().from('branding_sessions').select('id, brand_name, en_curso')
    .eq('user_id', userId).eq('source_mode', MODO_REBRANDING).is('ficha_id', null).not('en_curso', 'is', null)
  if (error) throw new Error(`branding_sessions (rebranding): ${error.message}`)
  return (data ?? [])
    .filter((r) => vivo(r.en_curso?.desde, VENCE_MARCA_MS, ahora))
    .map((r): Job => {
      const e = r.en_curso as { hecho: number; total: number; desde: string }
      return {
        id: `rebranding:${r.id}`, tool: 'generador-branding', titulo: r.brand_name?.trim() || 'Tu rebranding', estado: 'generando',
        hecho: e.hecho, total: e.total, detalle: `Rebranding · ${e.hecho} de ${e.total}`,
        href: `/tools/generador-branding?modo=rebranding&r=${encodeURIComponent(r.id)}`, creadoEn: e.desde,
      }
    })
}

const video: Fuente = async (userId, ahora) => {
  const { data, error } = await getDb().from('video_sessions')
    .select('id, angle, reference_name, lotes, analisis_estado, analisis_desde, adaptacion_estado, adaptacion_desde, avatar_estado, actualizada_en')
    .eq('user_id', userId).not('ficha_id', 'is', null).gte('actualizada_en', desde(VENCE_RENDER_MS, ahora))
  if (error) throw new Error(`video_sessions: ${error.message}`)
  const out: Job[] = []
  for (const v of data ?? []) {
    const lotes = (v.lotes ?? []) as Lote[]
    const base = {
      id: `video:${v.id}`, tool: 'generador-video-ads' as const, estado: 'generando' as const,
      titulo: v.angle?.trim() || v.reference_name || 'Video', href: sessionHref('generador-video-ads', v.id), creadoEn: v.actualizada_en,
    }
    if (lotes.some(isInFlight)) {
      const hecho = lotes.filter((l) => l.videoUrl).length
      out.push({ ...base, hecho, total: lotes.length, detalle: `Renderizando · ${hecho} de ${lotes.length} clips` })
    } else if (v.analisis_estado === 'analizando' && vivo(v.analisis_desde, VENCE_VIDEO_MS, ahora)) {
      out.push({ ...base, detalle: 'Desglosando la referencia' })
    } else if (v.adaptacion_estado === 'adaptando' && vivo(v.adaptacion_desde, VENCE_VIDEO_MS, ahora)) {
      out.push({ ...base, detalle: 'Escribiendo el guion' })
    } else if (v.avatar_estado === 'construyendo' && vivo(v.actualizada_en, VENCE_VIDEO_MS, ahora)) {
      out.push({ ...base, detalle: 'Construyendo el avatar' })
    }
  }
  return out
}

const landing: Fuente = async (userId, ahora) => {
  const { data, error } = await getDb().from('landing_v2_sessions').select('id, session, en_curso, updated_at')
    .eq('user_id', userId).not('ficha_id', 'is', null).neq('en_curso', '{}').gte('updated_at', desde(VENCE_SECCION_MS, ahora))
  if (error) throw new Error(`landing_v2_sessions: ${error.message}`)
  const out: Job[] = []
  for (const l of data ?? []) {
    const curso = l.en_curso as { analisis?: { desde: string }; secciones?: Record<string, { desde: string; pedido: string | null }> }
    const nombre = (l.session as { inputs?: { productName?: string } })?.inputs?.productName?.trim()
    const base = {
      id: `landing:${l.id}`, tool: 'generador-landing' as const, estado: 'generando' as const,
      titulo: `Landing de ${nombre || 'tu producto'}`, href: sessionHref('generador-landing', l.id),
    }
    if (vivo(curso.analisis?.desde, VENCE_ANALISIS_MS, ahora)) {
      out.push({ ...base, detalle: 'Analizando el producto', creadoEn: curso.analisis!.desde })
      continue
    }
    const sec = Object.entries(curso.secciones ?? {}).find(([, s]) => vivo(s.desde, VENCE_SECCION_MS, ahora))
    if (sec) {
      const label = SECTION_BY_ID[sec[0] as SectionId]?.es ?? 'una sección'
      out.push({ ...base, detalle: sec[1].pedido ? `Aplicando tu cambio en ${label}` : `Generando ${label}`, creadoEn: sec[1].desde })
    }
  }
  return out
}

const FUENTES: Fuente[] = [anuncios, branding, rebranding, video, landing]

/** Lo que está corriendo ahora, el más reciente primero. Una fuente que falla no tumba a las otras. */
export async function trabajosEnCurso(userId: string, ahora = Date.now()): Promise<Job[]> {
  const res = await Promise.allSettled(FUENTES.map((f) => f(userId, ahora)))
  for (const r of res) if (r.status === 'rejected') console.error('[trabajos]', r.reason)
  return res
    .flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
    .sort((a, b) => b.creadoEn.localeCompare(a.creadoEn))
}
