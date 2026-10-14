import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { snapshotDe, type StoredInputs, type StoredSnapshot } from './stored'
import { tituloPara, type AnalisisFila } from './historial'

// Análisis guardados de la calculadora (`calc_sessions`).
//
// Desde 2026-10-14 cada análisis cuelga de una FICHA (`ficha_id`), se
// sobrescribe al volver a guardar y lleva título propio (migración
// 20261014000002). Las filas anteriores tienen `ficha_id` null y `titulo` null:
// se siguen abriendo y el título se deriva al leer.
//
// ⚠️ PERTENENCIA: es service role (bypassa RLS), así que TODA lectura y
// escritura filtra por `user_id`. Un UPDATE/DELETE que no matchea no es error en
// PostgREST: por eso se pide `count`/`select` y se devuelve null/false — nunca
// "ok" sobre la fila de otro (el bug que tenía el PUT viejo, ver git log).

let _db: SupabaseClient | null = null
function getDb(): SupabaseClient {
  if (!_db) _db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  return _db
}

interface CalcRow {
  id: string
  created_at: string
  updated_at: string | null
  ficha_id: string | null
  titulo: string | null
  inputs: StoredInputs
  snapshot: StoredSnapshot
}

const COLS = 'id, created_at, updated_at, ficha_id, titulo, inputs, snapshot'

export function toAnalisis(r: CalcRow): AnalisisFila {
  return {
    id: r.id,
    fichaId: r.ficha_id,
    titulo: r.titulo ?? tituloPara(r.inputs),
    inputs: r.inputs,
    guardadoEn: r.updated_at ?? r.created_at,
  }
}

/**
 * Los análisis del usuario, el más reciente primero. `fichaId` acota a una
 * ficha; sin él son todos (incluidas las sesiones viejas sin ficha).
 */
export async function listAnalisis(uid: string, fichaId: string | null, limit = 50): Promise<AnalisisFila[]> {
  let q = getDb().from('calc_sessions').select(COLS).eq('user_id', uid)
  if (fichaId) q = q.eq('ficha_id', fichaId)
  const { data, error } = await q.order('updated_at', { ascending: false }).limit(limit)
  if (error) throw new Error(error.message)
  return ((data ?? []) as CalcRow[]).map(toAnalisis)
}

export async function getAnalisis(id: string, uid: string): Promise<AnalisisFila | null> {
  const { data, error } = await getDb().from('calc_sessions').select(COLS)
    .eq('id', id).eq('user_id', uid).maybeSingle()
  if (error) throw new Error(error.message)
  return data ? toAnalisis(data as CalcRow) : null
}

/**
 * Crea un análisis. El `snapshot` (los KPIs de la card) lo calcula el servidor
 * con el modelo: no se acepta el que mande el cliente.
 */
export async function createAnalisis(
  uid: string, fichaId: string | null, inputs: StoredInputs, titulo: string,
): Promise<AnalisisFila> {
  const { data, error } = await getDb().from('calc_sessions')
    .insert({ user_id: uid, ficha_id: fichaId, titulo, inputs, snapshot: snapshotDe(inputs) })
    .select(COLS).single()
  if (error) throw new Error(error.message)
  return toAnalisis(data as CalcRow)
}

export async function updateAnalisis(
  id: string, uid: string, inputs: StoredInputs, titulo: string,
): Promise<AnalisisFila | null> {
  const { data, error } = await getDb().from('calc_sessions')
    .update({ inputs, titulo, snapshot: snapshotDe(inputs), updated_at: new Date().toISOString() })
    .eq('id', id).eq('user_id', uid)
    .select(COLS).maybeSingle()
  if (error) throw new Error(error.message)
  return data ? toAnalisis(data as CalcRow) : null
}

/** Devuelve si borró algo (un DELETE que no matchea no es error en PostgREST). */
export async function deleteAnalisis(id: string, uid: string): Promise<boolean> {
  const { error, count } = await getDb().from('calc_sessions')
    .delete({ count: 'exact' }).eq('id', id).eq('user_id', uid)
  if (error) throw new Error(error.message)
  return (count ?? 0) > 0
}
