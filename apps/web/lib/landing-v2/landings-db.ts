// Las LANDINGS de la vista nueva sobre `landing_v2_sessions` (migración 20261020000001). Solo filas:
// las reglas viven en `landings.ts` y la generación en `workflows/`. Cada resultado de un workflow
// entra por una función SQL que toca SOLO su parte del jsonb (ver la migración).
import { randomUUID } from 'crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { limaSearchDay } from '@/lib/product-hunter/quota'
import type { SectionId } from './catalog'
import {
  emptySession, LandingSessionSchema,
  type LandingSession, type SectionDesign, type SectionVersion, type TestimonialSchema, type VisualSystem,
} from './schemas'
import type { z } from 'zod'

let _db: SupabaseClient | null = null
function getDb(): SupabaseClient {
  if (!_db) _db = createClient((process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL)!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } })
  return _db
}

const T = 'landing_v2_sessions'
const COLS = 'id, user_id, ficha_id, created_at, updated_at, session, en_curso, errores'

export interface EnCurso {
  analisis?: { desde: string; firma: string }
  secciones?: Partial<Record<SectionId, { desde: string; pedido: string | null }>>
}

export interface LandingRow {
  id: string
  user_id: string
  ficha_id: string | null
  created_at: string
  updated_at: string
  session: LandingSession
  en_curso: EnCurso
  errores: Record<string, string>
}

type Cruda = Omit<LandingRow, 'session'> & { session: unknown }

/** Una sesión guardada con otra forma (cambió el schema) no se rompe: se descartan sistema y diseños. */
function aRow(r: Cruda): LandingRow {
  const ok = LandingSessionSchema.safeParse(r.session)
  const session = ok.success
    ? ok.data
    : LandingSessionSchema.parse({ ...(r.session as object), visualSystem: null, designs: {} })
  return { ...r, session: { ...session, id: r.id }, en_curso: r.en_curso ?? {}, errores: r.errores ?? {} }
}

export async function crearLandingRow(userId: string, fichaId: string, init: (s: LandingSession) => LandingSession): Promise<LandingRow> {
  const id = randomUUID()
  const session = LandingSessionSchema.parse(init(emptySession(id, 'wizard')))
  const { data, error } = await getDb().from(T)
    .insert({ id, user_id: userId, ficha_id: fichaId, view: 'wizard', session })
    .select(COLS).single()
  if (error) throw new Error(error.message)
  return aRow(data as Cruda)
}

/** La landing del usuario, o null si no existe o no es suya. */
export async function getLandingRow(id: string, userId: string): Promise<LandingRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data, error } = await getDb().from(T).select(COLS).eq('id', id).eq('user_id', userId).maybeSingle()
  if (error) throw new Error(error.message)
  return data ? aRow(data as Cruda) : null
}

/** Para los workflows: sin filtro de usuario (el run ya fue autorizado al lanzarse). */
export async function getLandingInterna(id: string): Promise<LandingRow | null> {
  const { data, error } = await getDb().from(T).select(COLS).eq('id', id).maybeSingle()
  if (error) throw new Error(error.message)
  return data ? aRow(data as Cruda) : null
}

/** Las landings de la vista nueva (con ficha), la más reciente primero. */
export async function listarLandingRows(userId: string, fichaId: string | null, limit = 40): Promise<LandingRow[]> {
  let q = getDb().from(T).select(COLS).eq('user_id', userId).not('ficha_id', 'is', null)
  if (fichaId) q = q.eq('ficha_id', fichaId)
  const { data, error } = await q.order('updated_at', { ascending: false }).limit(limit)
  if (error) throw new Error(error.message)
  return ((data ?? []) as Cruda[]).map(aRow)
}

export async function borrarLandingRow(id: string, userId: string): Promise<boolean> {
  const { data, error } = await getDb().from(T).delete().eq('id', id).eq('user_id', userId).select('id')
  if (error) throw new Error(error.message)
  return !!data?.length
}

async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await getDb().rpc(fn, args)
  if (error) throw new Error(`${fn}: ${error.message}`)
  return data as T
}

export const guardarDatos = (id: string, inputs: LandingSession['inputs'], selected: SectionId[], reanalizar: boolean) =>
  rpc('landing_v2_guardar', { p_id: id, p_inputs: inputs, p_selected: selected, p_reanalizar: reanalizar })

export const reclamarAnalisis = (id: string, firma: string) =>
  rpc<boolean>('landing_v2_reclamar_analisis', { p_id: id, p_firma: firma })

export const finAnalisis = (
  id: string, firma: string,
  r: { visual: VisualSystem; testimonios: z.infer<typeof TestimonialSchema>[] } | { error: string },
) => rpc('landing_v2_fin_analisis', {
  p_id: id, p_firma: firma,
  p_visual: 'error' in r ? null : r.visual,
  p_testimonios: 'error' in r ? null : r.testimonios,
  p_error: 'error' in r ? r.error : null,
})

export const reclamarSeccion = (id: string, seccion: SectionId, pedido: string | null) =>
  rpc<boolean>('landing_v2_reclamar_seccion', { p_id: id, p_seccion: seccion, p_pedido: pedido })

export const finSeccion = (id: string, seccion: SectionId, r: { version: SectionVersion; design: SectionDesign | null } | { error: string }) =>
  rpc('landing_v2_fin_seccion', {
    p_id: id, p_seccion: seccion,
    p_version: 'error' in r ? null : r.version,
    p_design: 'error' in r ? null : r.design,
    p_error: 'error' in r ? r.error : null,
  })

export const aprobarSeccion = (id: string, seccion: SectionId) =>
  rpc<boolean>('landing_v2_aprobar', { p_id: id, p_seccion: seccion })

/** Créditos gastados por landing: una fila de `ph_gen_usage` por imagen (generación o cambio). */
export async function creditosDe(ids: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  if (!ids.length) return out
  const { data, error } = await getDb().from('ph_gen_usage').select('session_id').in('session_id', ids).like('kind', 'landing-section:v2-%')
  if (error) {
    console.error('[landing] créditos:', error.message)
    return out
  }
  for (const r of (data ?? []) as { session_id: string }[]) out.set(r.session_id, (out.get(r.session_id) ?? 0) + 1)
  return out
}

export const KIND_ANALISIS = 'landing-v2-analisis'

/** Análisis lanzados hoy (día de Lima) por el usuario: el tope diario de una llamada que no cobra. */
export async function analisisDeHoy(userId: string): Promise<number> {
  const { count, error } = await getDb().from('ph_gen_usage')
    .select('*', { count: 'exact', head: true }).eq('user_id', userId).eq('kind', KIND_ANALISIS).eq('gen_day', limaSearchDay())
  if (error) {
    console.error('[landing] análisis de hoy:', error.message)
    return 0
  }
  return count ?? 0
}
