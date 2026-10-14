import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { isCategoryId } from '@ph/shared'
import type { Ficha, FichaInput } from '@/lib/client/types'

// Fichas de producto (tabla `fichas`, 20261014000001). Es el contrato que lee
// toda la UI: el tipo `Ficha` de `lib/client/types.ts` es la forma de salida.
//
// ⚠️ Toda lectura y escritura va con `user_id`: es service role (bypassa RLS),
// así que la pertenencia la comprueba ESTA capa, no la base. Un update que no
// matchea devuelve null — nunca "ok" sobre la ficha de otro.

let _db: SupabaseClient | null = null
function getDb(): SupabaseClient {
  if (!_db) _db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  return _db
}

const texto = (max: number) => z.string().trim().max(max)
const lista = (max: number, len: number) => z.array(texto(len)).max(max)

/** Lo que el editor puede escribir. `margen` NO: lo escribe la calculadora. */
export const fichaInputSchema = z.object({
  nombre: texto(120).min(1, 'Ponle un nombre a la ficha.'),
  precio: z.number().min(0).max(1_000_000),
  costo: z.number().min(0).max(1_000_000),
  problema: texto(400),
  beneficios: lista(12, 200),
  publico: texto(300),
  nicho: z.string().nullable().refine((v) => v === null || isCategoryId(v), 'Nicho desconocido.'),
  fotos: lista(12, 1000),
  testimonios: lista(12, 600),
  confianza: z.object({
    pagos: lista(12, 40),
    entrega: texto(60),
    envio: texto(60),
    garantia: texto(60),
  }),
})

export const fichaPatchSchema = fichaInputSchema.partial()

interface FichaRow {
  id: string
  user_id: string
  nombre: string
  precio: number | string
  costo: number | string
  margen: number | string | null
  problema: string
  beneficios: string[]
  publico: string
  nicho: string | null
  fotos: string[]
  testimonios: string[]
  confianza: Ficha['confianza']
  created_at: string
}

// PostgREST devuelve `numeric` como string: se normaliza acá, una vez.
const num = (v: number | string) => (typeof v === 'number' ? v : Number(v))
const CONFIANZA_VACIA: Ficha['confianza'] = { pagos: [], entrega: '', envio: '', garantia: '' }

export function toFicha(r: FichaRow): Ficha {
  return {
    id: r.id,
    nombre: r.nombre,
    precio: num(r.precio),
    costo: num(r.costo),
    margen: r.margen === null ? null : num(r.margen),
    problema: r.problema,
    beneficios: r.beneficios ?? [],
    publico: r.publico,
    nicho: r.nicho && isCategoryId(r.nicho) ? r.nicho : null,
    fotos: r.fotos ?? [],
    testimonios: r.testimonios ?? [],
    confianza: { ...CONFIANZA_VACIA, ...(r.confianza as Partial<Ficha['confianza']> | null) },
    creadaEn: r.created_at,
  }
}

export async function listFichas(userId: string): Promise<Ficha[]> {
  const { data, error } = await getDb()
    .from('fichas').select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return ((data ?? []) as FichaRow[]).map(toFicha)
}

export async function createFicha(
  userId: string,
  input: FichaInput,
  origen?: { pageId: string; clusterKey: string } | null,
): Promise<Ficha> {
  const { data, error } = await getDb()
    .from('fichas')
    .insert({
      ...input,
      user_id: userId,
      origen_page_id: origen?.pageId ?? null,
      origen_cluster_key: origen ? origen.clusterKey : null,
    })
    .select('*')
    .single()
  if (error) throw new Error(error.message)
  return toFicha(data as FichaRow)
}

export async function updateFicha(id: string, userId: string, patch: Partial<FichaInput>): Promise<Ficha | null> {
  const { data, error } = await getDb()
    .from('fichas')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', userId)
    .select('*')
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data ? toFicha(data as FichaRow) : null
}

/** La ficha que nació de este producto del buscador, si hay. */
export async function fichaPorOrigen(userId: string, pageId: string, clusterKey: string): Promise<{ id: string; nombre: string } | null> {
  const { data, error } = await getDb()
    .from('fichas').select('id,nombre')
    .eq('user_id', userId).eq('origen_page_id', pageId).eq('origen_cluster_key', clusterKey)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return (data as { id: string; nombre: string } | null) ?? null
}

/** Nombre de cada ficha del usuario, para el panel de guardados. */
export async function nombresDeFichas(userId: string, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map()
  const { data, error } = await getDb()
    .from('fichas').select('id,nombre')
    .eq('user_id', userId).in('id', ids)
  if (error) throw new Error(error.message)
  return new Map(((data ?? []) as { id: string; nombre: string }[]).map((f) => [f.id, f.nombre]))
}

/** ¿Esta ficha es del usuario? (antes de colgarle un análisis). */
export async function esFichaDe(id: string, userId: string): Promise<boolean> {
  const { data, error } = await getDb()
    .from('fichas').select('id').eq('id', id).eq('user_id', userId).maybeSingle()
  if (error) throw new Error(error.message)
  return !!data
}

/**
 * Margen neto de la ficha (0–100). Lo escribe SOLO la calculadora, con el
 * margen que calculó el modelo al guardar una rentabilidad — el editor de la
 * ficha no lo toca (`fichaInputSchema` no lo acepta).
 */
export async function setMargenFicha(id: string, userId: string, margen: number): Promise<void> {
  const { error } = await getDb()
    .from('fichas').update({ margen, updated_at: new Date().toISOString() })
    .eq('id', id).eq('user_id', userId)
  if (error) throw new Error(error.message)
}
