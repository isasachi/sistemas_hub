// Las sesiones de la vista NUEVA de video sobre `video_sessions` (migración
// 20261019000002_video_sesiones.sql): las columnas de siempre más el estado de los trabajos en
// segundo plano. Solo filas: las reglas viven en `sesiones.ts` y los pasos en `motor.ts`.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { MetaVideo } from '@/lib/client/ports/video'
import type { VideoDuracionObjetivo } from './plantillas'
import type { VideoSessionResponse } from './types'

export type ReferenceMetaRow = MetaVideo & { duracionObjetivo?: VideoDuracionObjetivo }

let _db: SupabaseClient | null = null
function getDb(): SupabaseClient {
  if (!_db) _db = createClient((process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL)!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } })
  return _db
}

export interface SesionRow extends VideoSessionResponse {
  user_id: string | null
  ficha_id: string | null
  reference_name: string | null
  reference_meta: ReferenceMetaRow | null
  analisis_estado: 'analizando' | 'lista' | 'error' | null
  analisis_desde: string | null
  analisis_error: string | null
  avatar_para: string | null
  avatar_estado: 'construyendo' | 'listo' | 'error' | null
  avatar_error: string | null
  adaptacion_estado: 'adaptando' | 'error' | null
  adaptacion_desde: string | null
  adaptacion_error: string | null
  sondeo_hasta: string | null
  /** Las anclas por toma (migración 20261211000001): generando | listas | error. */
  anclas_estado: 'generando' | 'listas' | 'error' | null
  anclas_desde: string | null
  anclas_error: string | null
  /** El montaje del editor (migración 20261211000002): orden y recortes; null = el de siempre. */
  montaje: import('./montaje').Segmento[] | null
  actualizada_en: string
}

export async function crearSesionRow(patch: Partial<SesionRow> & { user_id: string; ficha_id: string }): Promise<SesionRow> {
  const { data, error } = await getDb().from('video_sessions').insert({ step: 0, ...patch }).select('*').single()
  if (error) throw new Error(error.message)
  return data as SesionRow
}

export async function getSesionRow(id: string, userId: string): Promise<SesionRow | null> {
  const { data, error } = await getDb().from('video_sessions').select('*').eq('id', id).eq('user_id', userId).maybeSingle()
  if (error) throw new Error(error.message)
  return (data as SesionRow | null) ?? null
}

/** Sin dueño: la usan los pasos del workflow, que ya recibieron un id validado por la ruta. */
export async function getSesionInterna(id: string): Promise<SesionRow | null> {
  const { data, error } = await getDb().from('video_sessions').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(error.message)
  return (data as SesionRow | null) ?? null
}

/** Las sesiones de la vista nueva (con ficha), la última tocada primero. */
export async function listarSesionRows(userId: string, fichaId: string | null, limit: number): Promise<SesionRow[]> {
  let q = getDb().from('video_sessions').select('*').eq('user_id', userId).not('ficha_id', 'is', null)
  if (fichaId) q = q.eq('ficha_id', fichaId)
  const { data, error } = await q.order('actualizada_en', { ascending: false }).limit(limit)
  if (error) throw new Error(error.message)
  return (data ?? []) as SesionRow[]
}

export async function actualizarSesion(id: string, patch: Partial<SesionRow>): Promise<void> {
  const { error } = await getDb().from('video_sessions').update({ ...patch, actualizada_en: new Date().toISOString() }).eq('id', id)
  if (error) throw new Error(error.message)
}

export async function borrarSesion(id: string, userId: string): Promise<boolean> {
  const { error, count } = await getDb().from('video_sessions').delete({ count: 'exact' }).eq('id', id).eq('user_id', userId)
  if (error) throw new Error(error.message)
  return (count ?? 0) > 0
}

/** El avatar de ESTA foto lo construye un solo trabajo (función SQL atómica). */
export async function reclamarAvatar(id: string, url: string): Promise<boolean> {
  const { data, error } = await getDb().rpc('video_reclamar_avatar', { p_id: id, p_url: url })
  if (error) throw new Error(error.message)
  return data === true
}

/**
 * El avatar SIN foto (`AVATAR_SIN_FOTO`): el mismo reclamo que `video_reclamar_avatar`, en UN
 * update condicional — solo si sigue sin foto y nadie lo construyó ya (o el anterior falló).
 */
export async function reclamarAvatarSinFoto(id: string, clave: string): Promise<boolean> {
  const { data, error } = await getDb().from('video_sessions')
    .update({ avatar_para: clave, avatar_estado: 'construyendo', avatar_error: null, actualizada_en: new Date().toISOString() })
    .eq('id', id).is('character_url', null)
    .or(`avatar_para.is.null,avatar_para.neq.${clave},avatar_estado.eq.error`)
    .select('id')
  if (error) throw new Error(error.message)
  return (data?.length ?? 0) > 0
}

/** Las anclas de una sesión las genera un solo trabajo (función SQL atómica; uno caído vence a los 15 min). */
export async function reclamarAnclas(id: string): Promise<boolean> {
  const { data, error } = await getDb().rpc('video_reclamar_anclas', { p_id: id })
  if (error) throw new Error(error.message)
  return data === true
}

/** Un solo sondeo de KIE por sesión (función SQL atómica). */
export async function reclamarSondeo(id: string, hasta: Date): Promise<boolean> {
  const { data, error } = await getDb().rpc('video_reclamar_sondeo', { p_id: id, p_hasta: hasta.toISOString() })
  if (error) throw new Error(error.message)
  return data === true
}
