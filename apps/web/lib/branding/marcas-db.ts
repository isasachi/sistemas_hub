// Las MARCAS de la herramienta nueva de branding, sobre `branding_sessions` (migración
// 20261019000001_branding_marcas.sql). Solo lectura y escritura de filas: las reglas viven en
// `marcas.ts` y la generación en `workflows/`.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { EtapaMarca, PiezaMarca } from '@/lib/client/ports/branding'
import type { BrandSystem } from './brand-system'

let _db: SupabaseClient | null = null
function getDb(): SupabaseClient {
  if (!_db) _db = createClient((process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL)!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } })
  return _db
}

export interface LogoGuardado {
  id: string
  url: string
  /** Número de tanda (0 = la primera). */
  ronda: number
  /** Qué modelo dibujó el logo (el respaldo no es silencioso). */
  modelo: string
}

export interface EnCursoGuardado {
  etapa: EtapaMarca
  runId: string
  hecho: number
  total: number
  /** ISO: cuándo arrancó. Un trabajo colgado se da por muerto pasado `VENCE_MS` (ver `marcas.ts`). */
  desde: string
  /** Solo logos: la tanda que se está generando. */
  ronda?: number
}

export type ClavePieza = 'etiqueta' | 'mockup'

export interface MarcaRow {
  id: string
  user_id: string
  created_at: string
  actualizada_en: string
  ficha_id: string | null
  brand_name: string | null
  vibras: string[]
  estilos: string[]
  concepto: string | null
  brand_system: BrandSystem | null
  direccion_error: string | null
  logos: LogoGuardado[]
  logo_elegido: string | null
  piezas: Partial<Record<ClavePieza, PiezaMarca>>
  en_curso: EnCursoGuardado | null
  /** La IDENTIDAD (el board), por la convención de columnas legadas. */
  mockup_url: string | null
  logo_url: string | null
  label_url: string | null
  container_url: string | null
}

const COLS = 'id,user_id,created_at,actualizada_en,ficha_id,brand_name,vibras,estilos,concepto,brand_system,direccion_error,logos,logo_elegido,piezas,en_curso,mockup_url,logo_url,label_url,container_url'

export async function crearMarcaRow(row: Pick<MarcaRow, 'user_id' | 'ficha_id' | 'brand_name' | 'vibras' | 'estilos' | 'en_curso'> & { target_audience: string | null; product_type: string | null }): Promise<MarcaRow> {
  const { data, error } = await getDb()
    .from('branding_sessions')
    // `step` y `generation_status` por las columnas del flujo viejo (el historial viejo las lee).
    .insert({ ...row, step: 1, generation_status: 'running' })
    .select(COLS)
    .single()
  if (error) throw new Error(error.message)
  return data as MarcaRow
}

/** Una marca del usuario (null si no existe o es de otro). */
export async function getMarcaRow(id: string, userId: string): Promise<MarcaRow | null> {
  const { data, error } = await getDb().from('branding_sessions').select(COLS).eq('id', id).eq('user_id', userId).maybeSingle()
  if (error) throw new Error(error.message)
  return (data as MarcaRow | null) ?? null
}

/** Sin dueño: la usan los pasos del workflow, que ya recibieron un id validado por la ruta. */
export async function getMarcaInterna(id: string): Promise<MarcaRow | null> {
  const { data, error } = await getDb().from('branding_sessions').select(COLS).eq('id', id).maybeSingle()
  if (error) throw new Error(error.message)
  return (data as MarcaRow | null) ?? null
}

/** Las marcas de la herramienta nueva (con ficha), la última tocada primero. */
export async function listarMarcaRows(userId: string, fichaId: string | null, limit: number): Promise<MarcaRow[]> {
  let q = getDb().from('branding_sessions').select(COLS).eq('user_id', userId).not('ficha_id', 'is', null)
  if (fichaId) q = q.eq('ficha_id', fichaId)
  const { data, error } = await q.order('actualizada_en', { ascending: false }).limit(limit)
  if (error) throw new Error(error.message)
  return (data ?? []) as MarcaRow[]
}

export async function updateMarca(id: string, patch: Record<string, unknown>): Promise<void> {
  const { error } = await getDb().from('branding_sessions').update({ ...patch, actualizada_en: new Date().toISOString() }).eq('id', id)
  if (error) throw new Error(error.message)
}

/** Un logo terminó (o falló, con `logo` null): se agrega y la tanda avanza. Atómico (función SQL). */
export async function logoAvance(id: string, logo: LogoGuardado | null): Promise<void> {
  const { error } = await getDb().rpc('branding_logo_avance', { p_id: id, p_logo: logo })
  if (error) throw new Error(error.message)
}

/** Una pieza cambió de estado; `avanza` = terminó (bien o mal). Atómico (función SQL). */
export async function piezaAvance(id: string, clave: ClavePieza, pieza: PiezaMarca, avanza: boolean): Promise<void> {
  const { error } = await getDb().rpc('branding_pieza_avance', { p_id: id, p_clave: clave, p_pieza: pieza, p_avanza: avanza })
  if (error) throw new Error(error.message)
}

/**
 * Créditos gastados por marca: las filas de `ph_gen_usage` de la marca (identidad, etiqueta, mockup)
 * y de cada logo (cada logo es su propio `session_id`, así el tope por paso no frena la tanda).
 */
export async function creditosDe(marcas: Pick<MarcaRow, 'id' | 'logos'>[]): Promise<Map<string, number>> {
  const dueno = new Map<string, string>()
  for (const m of marcas) {
    dueno.set(m.id, m.id)
    for (const l of m.logos ?? []) dueno.set(l.id, m.id)
  }
  const out = new Map(marcas.map((m) => [m.id, 0]))
  const ids = [...dueno.keys()]
  for (let i = 0; i < ids.length; i += 300) {
    const { data, error } = await getDb().from('ph_gen_usage').select('session_id').in('session_id', ids.slice(i, i + 300)).like('kind', 'branding-%')
    if (error) throw new Error(error.message)
    for (const r of data ?? []) {
      const m = dueno.get(r.session_id as string)
      if (m) out.set(m, (out.get(m) ?? 0) + 1)
    }
  }
  return out
}
