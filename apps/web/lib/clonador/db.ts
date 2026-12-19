// CRUD de `public.clonador_sessions` para apps/web (2026-12-19, Fase 2).
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { ClonadorSesionRow } from '@ph/shared'

let _db: SupabaseClient | null = null
function getDb(): SupabaseClient {
  if (!_db) {
    _db = createClient(
      (process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL)!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false } },
    )
  }
  return _db
}

export async function crearClonadorRow(
  patch: Partial<ClonadorSesionRow> & {
    user_id: string
    ficha_id: string
    source_url: string
    source_domain: string
  },
): Promise<ClonadorSesionRow> {
  const { data, error } = await getDb().from('clonador_sessions').insert(patch).select('*').single()
  if (error) throw new Error(error.message)
  return data as ClonadorSesionRow
}

export async function getClonadorRow(id: string, userId: string): Promise<ClonadorSesionRow | null> {
  const { data, error } = await getDb()
    .from('clonador_sessions')
    .select('*')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return (data as ClonadorSesionRow | null) ?? null
}

/** Sin dueño: para pasos de workflow que ya recibieron un id validado. */
export async function getClonadorInterno(id: string): Promise<ClonadorSesionRow | null> {
  const { data, error } = await getDb()
    .from('clonador_sessions')
    .select('*')
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return (data as ClonadorSesionRow | null) ?? null
}

export async function listarClonadorRows(
  userId: string,
  fichaId: string | null,
  limit = 50,
): Promise<ClonadorSesionRow[]> {
  let q = getDb().from('clonador_sessions').select('*').eq('user_id', userId)
  if (fichaId) q = q.eq('ficha_id', fichaId)
  const { data, error } = await q.order('actualizada_en', { ascending: false }).limit(limit)
  if (error) throw new Error(error.message)
  return (data ?? []) as ClonadorSesionRow[]
}

export async function actualizarClonador(id: string, patch: Partial<ClonadorSesionRow>): Promise<void> {
  const { error } = await getDb()
    .from('clonador_sessions')
    .update({ ...patch, actualizada_en: new Date().toISOString() })
    .eq('id', id)
  if (error) throw new Error(error.message)
}

/** Reclamo atómico del análisis inicial (o vencido tras 12 min) para evitar workflows duplicados. */
export async function reclamarAnalisisClonador(id: string): Promise<boolean> {
  const limite = new Date(Date.now() - 12 * 60_000).toISOString()
  const { data, error } = await getDb()
    .from('clonador_sessions')
    .update({
      analisis_estado: 'analizando',
      analisis_desde: new Date().toISOString(),
      analisis_error: null,
      actualizada_en: new Date().toISOString(),
    })
    .eq('id', id)
    .or(`analisis_estado.is.null,and(analisis_estado.eq.analizando,analisis_desde.lt.${limite})`)
    .select('id')
  if (error) throw new Error(error.message)
  return (data?.length ?? 0) > 0
}

export async function borrarClonador(id: string, userId: string): Promise<boolean> {
  const { error, count } = await getDb()
    .from('clonador_sessions')
    .delete({ count: 'exact' })
    .eq('id', id)
    .eq('user_id', userId)
  if (error) throw new Error(error.message)
  return (count ?? 0) > 0
}
