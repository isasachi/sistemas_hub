import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import {
  CAMPOS_SUGERIBLES,
  MAX_FOTOS_FICHA,
  claveTienda,
  estadosDeTiendas,
  isCategoryId,
  leerFotos,
  sugeridosTrasEditar,
  type CampoSugerible,
  type EstadoTienda,
} from '@ph/shared'
import type { Ficha, FichaInput } from '@/lib/client/types'

// Fichas de producto (tabla `fichas`, 20261014000001 + 000003). Es el contrato
// que lee toda la UI: el tipo `Ficha` de `lib/client/types.ts` es la forma de salida.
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

/**
 * ⚠️ Las fotos de la ficha son SOLO URLs de nuestro Storage. Las herramientas
 * las bajan del lado del servidor para mandarlas a un modelo: una URL cualquiera
 * acá es una puerta para que el server le pegue a donde diga el usuario.
 */
export function esUrlDeStorage(url: string): boolean {
  const hosts = [process.env.SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_URL]
    .filter((u): u is string => !!u)
    .map((u) => new URL(u).host)
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && hosts.includes(u.host) && u.pathname.startsWith('/storage/v1/object/public/')
  } catch {
    return false
  }
}

const fotoSchema = z.object({
  url: z.string().max(1000).refine(esUrlDeStorage, 'Esa foto no se subió desde el hub. Vuelve a subirla.'),
  origen: z.enum(['subida', 'tienda', 'branding']),
})

/** Lo que el editor puede escribir. `margen` NO: lo escribe la calculadora. */
export const fichaInputSchema = z.object({
  nombre: texto(120).min(1, 'Ponle un nombre a la ficha.'),
  precio: z.number().min(0).max(1_000_000),
  costo: z.number().min(0).max(1_000_000),
  problema: texto(400),
  beneficios: lista(12, 200),
  publico: texto(300),
  nicho: z.string().nullable().refine((v) => v === null || isCategoryId(v), 'Nicho desconocido.'),
  fotos: z.array(fotoSchema).max(MAX_FOTOS_FICHA, `Hasta ${MAX_FOTOS_FICHA} fotos por ficha.`),
  testimonios: lista(12, 600),
  confianza: z.object({
    pagos: lista(12, 40),
    entrega: texto(60),
    envio: texto(60),
    garantia: texto(60),
  }),
})

/** `confirmar`: campos sugeridos que el usuario revisó y deja como están. */
export const fichaPatchSchema = fichaInputSchema.partial().extend({
  confirmar: z.array(z.enum(CAMPOS_SUGERIBLES)).max(CAMPOS_SUGERIBLES.length).optional(),
})
export type FichaPatch = z.infer<typeof fichaPatchSchema>

export interface FichaRow {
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
  fotos: unknown
  testimonios: string[]
  confianza: Ficha['confianza']
  sugeridos?: string[] | null
  origen_page_id?: string | null
  origen_cluster_key?: string | null
  created_at: string
}

// PostgREST devuelve `numeric` como string: se normaliza acá, una vez.
const num = (v: number | string) => (typeof v === 'number' ? v : Number(v))
const CONFIANZA_VACIA: Ficha['confianza'] = { pagos: [], entrega: '', envio: '', garantia: '' }

const esCampo = (k: string): k is CampoSugerible => (CAMPOS_SUGERIBLES as readonly string[]).includes(k)

/** El estado de la tienda, como lo ve la UI. */
export function tiendaDeFicha(estado: EstadoTienda | undefined): Ficha['tienda'] {
  if (!estado) return null
  if (estado === 'pendiente' || estado === 'procesando') return 'leyendo'
  return estado === 'listo' ? 'lista' : 'sin_datos'
}

export function toFicha(r: FichaRow, estadoTienda?: EstadoTienda): Ficha {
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
    fotos: leerFotos(r.fotos),
    testimonios: r.testimonios ?? [],
    confianza: { ...CONFIANZA_VACIA, ...(r.confianza as Partial<Ficha['confianza']> | null) },
    sugeridos: (r.sugeridos ?? []).filter(esCampo),
    tienda: tiendaDeFicha(estadoTienda),
    creadaEn: r.created_at,
  }
}

/** Las filas con el estado de la tienda de las que nacieron del buscador. */
async function conTienda(rows: FichaRow[]): Promise<Ficha[]> {
  const origenes = rows.flatMap((r) =>
    r.origen_page_id && r.origen_cluster_key ? [{ pageId: r.origen_page_id, clusterKey: r.origen_cluster_key }] : [],
  )
  // Fail-open: sin el estado, la ficha se muestra igual (sin "Completando…").
  const estados = await estadosDeTiendas(origenes).catch((err) => {
    console.error('[fichas] estado de tiendas', err)
    return new Map<string, EstadoTienda>()
  })
  return rows.map((r) =>
    toFicha(r, r.origen_page_id && r.origen_cluster_key ? estados.get(claveTienda(r.origen_page_id, r.origen_cluster_key)) : undefined),
  )
}

// ─── Archivadas ──────────────────────────────────────────────────────────────
//
// "Eliminar" ARCHIVA (`archivada_en`, migración 20261113000001): borrar la fila se llevaría en
// cascada los lotes de anuncios de la ficha. Las listas del usuario muestran solo las activas; lo
// que se abre por id (sesiones, historiales) sigue leyendo la ficha archivada.
//
// ⚠️ Si la migración todavía no se aplicó, la columna no existe y filtrar por ella rompería la
// lista entera del hub. En ese caso se lista sin filtrar y se avisa UNA vez en el log.

let hayArchivado = true
const faltaColumna = (e: { message?: string; code?: string } | null) => !!e && (e.code === '42703' || /archivada_en/.test(e.message ?? ''))

/** Corre la consulta filtrando las archivadas; sin la columna, la corre sin filtro. */
async function soloActivas<T>(consulta: (filtrar: boolean) => PromiseLike<{ data: T | null; error: { message: string; code?: string } | null }>): Promise<T | null> {
  if (hayArchivado) {
    const r = await consulta(true)
    if (!faltaColumna(r.error)) {
      if (r.error) throw new Error(r.error.message)
      return r.data
    }
    hayArchivado = false
    console.warn('[fichas] falta la columna archivada_en: aplica la migración 20261113000001_fichas_archivadas.sql. Se listan todas.')
  }
  const r = await consulta(false)
  if (r.error) throw new Error(r.error.message)
  return r.data
}

export async function listFichas(userId: string): Promise<Ficha[]> {
  const data = await soloActivas((filtrar) => {
    const q = getDb().from('fichas').select('*').eq('user_id', userId)
    return (filtrar ? q.is('archivada_en', null) : q).order('created_at', { ascending: false })
  })
  return conTienda((data ?? []) as FichaRow[])
}

/** Las archivadas del usuario, la última archivada primero (para restaurarlas). */
export async function listFichasArchivadas(userId: string): Promise<Ficha[]> {
  const { data, error } = await getDb()
    .from('fichas').select('*')
    .eq('user_id', userId)
    .not('archivada_en', 'is', null)
    .order('archivada_en', { ascending: false })
    .limit(50)
  if (faltaColumna(error)) return []
  if (error) throw new Error(error.message)
  return conTienda((data ?? []) as FichaRow[])
}

/** Archiva (`true`) o restaura (`false`) una ficha propia. null = no existe o es de otro. */
export async function archivarFicha(id: string, userId: string, archivar: boolean): Promise<Ficha | null> {
  const { data, error } = await getDb()
    .from('fichas')
    .update({ archivada_en: archivar ? new Date().toISOString() : null })
    .eq('id', id)
    .eq('user_id', userId)
    .select('*')
    .maybeSingle()
  if (faltaColumna(error)) throw new Error('falta la columna archivada_en: aplica la migración 20261113000001_fichas_archivadas.sql')
  if (error) throw new Error(error.message)
  return data ? (await conTienda([data as FichaRow]))[0] : null
}

export async function getFichaRow(id: string, userId: string): Promise<FichaRow | null> {
  const { data, error } = await getDb()
    .from('fichas').select('*').eq('id', id).eq('user_id', userId).maybeSingle()
  if (error) throw new Error(error.message)
  return (data as FichaRow | null) ?? null
}

export async function getFicha(id: string, userId: string): Promise<Ficha | null> {
  const row = await getFichaRow(id, userId)
  return row ? (await conTienda([row]))[0] : null
}

/**
 * Crea una ficha. Con `origen` (nació de un producto del buscador) el nombre
 * queda SUGERIDO: es el del anuncio, y la tienda lo reemplaza si el usuario no
 * lo cambió.
 */
export async function createFicha(
  userId: string,
  input: FichaInput,
  origen?: { pageId: string; clusterKey: string } | null,
): Promise<FichaRow> {
  const { data, error } = await getDb()
    .from('fichas')
    .insert({
      ...input,
      user_id: userId,
      sugeridos: origen ? ['nombre'] : [],
      origen_page_id: origen?.pageId ?? null,
      origen_cluster_key: origen ? origen.clusterKey : null,
    })
    .select('*')
    .single()
  if (error) throw new Error(error.message)
  return data as FichaRow
}

/** Escribe columnas sin pasar por el editor (la tienda, el mockup de marca). */
export async function patchFichaRow(id: string, userId: string, patch: Record<string, unknown>): Promise<FichaRow | null> {
  const { data, error } = await getDb()
    .from('fichas')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', userId)
    .select('*')
    .maybeSingle()
  if (error) throw new Error(error.message)
  return (data as FichaRow | null) ?? null
}

/**
 * Lo que guarda el editor. Un campo sugerido deja de serlo si el usuario lo
 * cambió o lo confirmó: desde ahí la tienda ya no lo toca.
 */
export async function updateFicha(id: string, userId: string, { confirmar, ...patch }: FichaPatch): Promise<Ficha | null> {
  const antes = await getFichaRow(id, userId)
  if (!antes) return null
  const sugeridos = sugeridosTrasEditar(
    {
      nombre: antes.nombre,
      problema: antes.problema,
      beneficios: antes.beneficios ?? [],
      publico: antes.publico,
      sugeridos: (antes.sugeridos ?? []).filter(esCampo),
    },
    patch,
    confirmar,
  )
  const row = await patchFichaRow(id, userId, { ...patch, sugeridos })
  return row ? (await conTienda([row]))[0] : null
}

/**
 * La ficha ACTIVA que nació de este producto del buscador, si hay. Una archivada no cuenta: el
 * producto vuelve a poder guardarse como ficha.
 */
export async function fichaPorOrigen(userId: string, pageId: string, clusterKey: string): Promise<{ id: string; nombre: string } | null> {
  const data = await soloActivas((filtrar) => {
    const q = getDb().from('fichas').select('id,nombre')
      .eq('user_id', userId).eq('origen_page_id', pageId).eq('origen_cluster_key', clusterKey)
    return (filtrar ? q.is('archivada_en', null) : q).order('created_at', { ascending: false }).limit(1).maybeSingle()
  })
  return (data as { id: string; nombre: string } | null) ?? null
}

/** Nombre de cada ficha del usuario, para el panel de guardados. */
/**
 * Nombre de cada ficha del usuario. Los historiales (marcas, videos, landings) nombran también las
 * archivadas; `activas` las deja fuera (guardados del buscador: "Ya es tu ficha" no puede llevar a
 * una ficha que no está en la lista).
 */
export async function nombresDeFichas(userId: string, ids: string[], opts: { activas?: boolean } = {}): Promise<Map<string, string>> {
  if (!ids.length) return new Map()
  const data = await soloActivas((filtrar) => {
    const q = getDb().from('fichas').select('id,nombre').eq('user_id', userId).in('id', ids)
    return filtrar && opts.activas ? q.is('archivada_en', null) : q
  })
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
