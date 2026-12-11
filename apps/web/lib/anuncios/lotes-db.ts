// La capa de datos de los lotes de anuncios (`anuncio_lotes`, `anuncio_angulos`, `anuncio_piezas`) y
// su traducción al contrato del front (`lib/client/ports/anuncios.ts`). Sin lógica de negocio: eso
// vive en `lotes.ts` y en el workflow.
//
// ⚠️ PERTENENCIA: toda lectura por id filtra por `user_id`. Las piezas y los ángulos se alcanzan
// SOLO a través de su lote, que ya se filtró.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { DireccionAnuncio } from './director'
import type { Angulo, Anuncio, AnuncioEstado, Entrada, Lote, LoteResumen, PlantillaAnuncio } from '@/lib/client/ports/anuncios'
import { nombreDeFormato, plantillaDelCatalogo, urlPlantilla, VIGENTES } from './catalogo'
import type { Casillas } from './plantillas'

export type Modo = 'plantilla' | 'sin_base' | 'referencia'
export type EstadoPieza = AnuncioEstado | 'cancelado'

export interface LoteRow {
  id: string
  user_id: string
  ficha_id: string
  modo: Modo
  titulo: string
  entrada: Entrada
  plantilla_id: string | null
  resumen: { titulo: string; texto: string; faltanTestimonios: boolean } | null
  insumos: Insumos | null
  sesion_id: string | null
  created_at: string
}

export interface AnguloRow {
  id: string
  lote_id: string
  numero: number
  plantilla_id: string | null
  titulo: string
  descripcion: string
  gancho: string
  propio: boolean
  descartado: boolean
}

export interface PiezaRow {
  id: string
  lote_id: string
  angulo_id: string | null
  numero: number
  estado: EstadoPieza
  plantilla_id: string | null
  casillas: Casillas | null
  instruccion: string | null
  imagen_url: string | null
  modelo: string | null
  error: string | null
}

/** Lo que el lote calcula una vez y comparten sus piezas (lo llena el workflow). */
export interface Insumos {
  productoUrl: string
  scan: { productDescription: string; brandingDescription: string | null; brandColors: string[] | null } | null
  research: { niche: string; keywords: string[]; pains: string[]; desires: string[] } | null
  /**
   * El director de diseño del lote (`director.ts`): la variante de cada concepto y el sistema de
   * diseño. null = el lote no tiene conceptos, o el director falló y se arma con la miniatura. Los
   * lotes anteriores al director no traen el campo.
   */
  direccion?: DireccionAnuncio | null
}

let _db: SupabaseClient | null = null
function getDb(): SupabaseClient {
  if (!_db) _db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  return _db
}

// ─── Lecturas ────────────────────────────────────────────────────────────────

export async function getLoteRow(id: string, userId: string): Promise<LoteRow | null> {
  const { data, error } = await getDb().from('anuncio_lotes').select('*').eq('id', id).eq('user_id', userId).maybeSingle()
  if (error) throw new Error(error.message)
  return (data as LoteRow | null) ?? null
}

/** El lote SIN filtrar por dueño: solo para el workflow, que ya recibió un id validado al crearse. */
export async function getLoteRowInterno(id: string): Promise<LoteRow | null> {
  const { data, error } = await getDb().from('anuncio_lotes').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(error.message)
  return (data as LoteRow | null) ?? null
}

export async function piezasDe(loteIds: string[]): Promise<PiezaRow[]> {
  if (!loteIds.length) return []
  const { data, error } = await getDb().from('anuncio_piezas').select('*').in('lote_id', loteIds).order('numero')
  if (error) throw new Error(error.message)
  return (data ?? []) as PiezaRow[]
}

export async function angulosDe(loteId: string): Promise<AnguloRow[]> {
  const { data, error } = await getDb().from('anuncio_angulos').select('*').eq('lote_id', loteId).order('numero')
  if (error) throw new Error(error.message)
  return (data ?? []) as AnguloRow[]
}

export async function getPieza(id: string): Promise<PiezaRow | null> {
  const { data, error } = await getDb().from('anuncio_piezas').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(error.message)
  return (data as PiezaRow | null) ?? null
}

/**
 * Créditos gastados por cada lote: las filas de `ph_gen_usage` con kind de imagen cuyo `session_id`
 * es una de sus piezas (o su sesión, en el modo referencia). Se cobra al terminar bien, así que esto
 * es exactamente lo que se gastó: un anuncio que falló o se descartó en cola no aparece.
 */
export async function creditosPorLote(lotes: Pick<LoteRow, 'id' | 'sesion_id'>[], piezas: Pick<PiezaRow, 'id' | 'lote_id'>[]): Promise<Map<string, number>> {
  const dueño = new Map<string, string>()
  for (const p of piezas) dueño.set(p.id, p.lote_id)
  for (const l of lotes) if (l.sesion_id) dueño.set(l.sesion_id, l.id)
  const out = new Map<string, number>(lotes.map((l) => [l.id, 0]))
  if (!dueño.size) return out
  const { data, error } = await getDb().from('ph_gen_usage').select('session_id').eq('kind', 'anuncios-image').in('session_id', [...dueño.keys()])
  // Fail-open como el resto de la cuota: sin el conteo, el lote se muestra con 0.
  if (error) { console.error('[anuncios] créditos por lote:', error.message); return out }
  for (const r of (data ?? []) as { session_id: string }[]) {
    const l = dueño.get(r.session_id)
    if (l) out.set(l, (out.get(l) ?? 0) + 1)
  }
  return out
}

export async function listLoteRows(userId: string, fichaId: string | null, limit: number): Promise<LoteRow[]> {
  let q = getDb().from('anuncio_lotes').select('*').eq('user_id', userId)
  if (fichaId) q = q.eq('ficha_id', fichaId)
  const { data, error } = await q.order('created_at', { ascending: false }).limit(limit)
  if (error) throw new Error(error.message)
  return (data ?? []) as LoteRow[]
}

// ─── Escrituras ──────────────────────────────────────────────────────────────

export async function insertLote(row: Omit<LoteRow, 'id' | 'created_at' | 'insumos'> & { insumos?: Insumos | null }): Promise<LoteRow> {
  const { data, error } = await getDb().from('anuncio_lotes').insert(row).select('*').single()
  if (error) throw new Error(error.message)
  return data as LoteRow
}

export async function insertAngulos(rows: Omit<AnguloRow, 'id' | 'descartado'>[]): Promise<AnguloRow[]> {
  if (!rows.length) return []
  const { data, error } = await getDb().from('anuncio_angulos').insert(rows).select('*')
  if (error) throw new Error(error.message)
  return ((data ?? []) as AnguloRow[]).sort((a, b) => a.numero - b.numero)
}

export async function insertPiezas(rows: Pick<PiezaRow, 'lote_id' | 'angulo_id' | 'numero' | 'plantilla_id'>[]): Promise<PiezaRow[]> {
  if (!rows.length) return []
  const { data, error } = await getDb().from('anuncio_piezas').insert(rows).select('*')
  if (error) throw new Error(error.message)
  return ((data ?? []) as PiezaRow[]).sort((a, b) => a.numero - b.numero)
}

export async function updatePieza(id: string, patch: Partial<Omit<PiezaRow, 'id' | 'lote_id'>>): Promise<void> {
  const { error } = await getDb().from('anuncio_piezas').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id)
  if (error) throw new Error(error.message)
}

/** Pasa a `estado` solo las piezas que siguen `desde`: no pisa una que ya arrancó o terminó. */
export async function moverPiezas(ids: string[], desde: EstadoPieza, estado: EstadoPieza): Promise<string[]> {
  if (!ids.length) return []
  const { data, error } = await getDb().from('anuncio_piezas').update({ estado, updated_at: new Date().toISOString() }).in('id', ids).eq('estado', desde).select('id')
  if (error) throw new Error(error.message)
  return ((data ?? []) as { id: string }[]).map((r) => r.id)
}

export async function updateLote(id: string, patch: Partial<Pick<LoteRow, 'titulo' | 'insumos' | 'resumen'>>): Promise<void> {
  const { error } = await getDb().from('anuncio_lotes').update(patch).eq('id', id)
  if (error) throw new Error(error.message)
}

export async function updateAngulo(id: string, patch: Partial<Pick<AnguloRow, 'descartado'>>): Promise<void> {
  const { error } = await getDb().from('anuncio_angulos').update(patch).eq('id', id)
  if (error) throw new Error(error.message)
}

/** Devuelve si borró algo (un DELETE que no matchea no es error en PostgREST). */
export async function deleteLote(id: string, userId: string): Promise<boolean> {
  const { error, count } = await getDb().from('anuncio_lotes').delete({ count: 'exact' }).eq('id', id).eq('user_id', userId)
  if (error) throw new Error(error.message)
  return (count ?? 0) > 0
}

// ─── Al contrato del front ───────────────────────────────────────────────────

const ESTADOS_VIVOS: EstadoPieza[] = ['en_cola', 'generando']

export function aAnuncio(p: PiezaRow): Anuncio {
  return {
    id: p.id,
    numero: p.numero,
    estado: p.estado === 'cancelado' ? 'en_cola' : p.estado,
    imagen: p.estado === 'listo' ? p.imagen_url : null,
    arte: null,
    error: p.estado === 'error' ? (p.error ?? 'No se pudo generar. No se cobró: vuelve a intentarlo.') : null,
  }
}

/** Lo común de los tres modos. `vivas` = las piezas que cuentan (sin las canceladas). */
function base(l: LoteRow, vivas: PiezaRow[], creditos: number) {
  return {
    id: l.id,
    fichaId: l.ficha_id,
    titulo: l.titulo,
    creadoEn: l.created_at,
    creditos,
    listos: vivas.filter((p) => p.estado === 'listo').length,
    total: vivas.length,
    terminado: !vivas.some((p) => ESTADOS_VIVOS.includes(p.estado)),
  }
}

/** Un lote de plantilla o sin base, ya con sus piezas y ángulos. (El de referencia lo arma `referencia.ts`.) */
export function aLote(l: LoteRow, piezas: PiezaRow[], angulos: AnguloRow[], creditos: number): Lote {
  if (l.modo === 'plantilla' && l.entrada.modo === 'plantilla') {
    const p = plantillaDelCatalogo(l.plantilla_id ?? '')
    return {
      ...base(l, piezas, creditos),
      modo: 'plantilla',
      entrada: l.entrada,
      plantilla: { id: l.plantilla_id ?? '', nombre: p?.nombre ?? 'Plantilla' },
      anuncios: piezas.map(aAnuncio),
    }
  }
  if (l.modo === 'sin_base' && l.entrada.modo === 'sin_base') {
    const vivas = piezas.filter((p) => p.estado !== 'cancelado' && !angulos.find((a) => a.id === p.angulo_id)?.descartado)
    const out: Angulo[] = angulos.map((a) => ({
      id: a.id,
      numero: a.numero,
      formato: nombreDeFormato(a.plantilla_id),
      titulo: a.titulo,
      descripcion: a.descripcion,
      gancho: a.gancho,
      propio: a.propio,
      descartado: a.descartado,
      anuncios: piezas.filter((p) => p.angulo_id === a.id && p.estado !== 'cancelado').map(aAnuncio),
    }))
    return {
      ...base(l, vivas, creditos),
      modo: 'sin_base',
      entrada: l.entrada,
      resumen: l.resumen ?? { titulo: 'Cómo se armó este lote', texto: '', faltanTestimonios: false },
      angulos: out,
    }
  }
  throw new Error(`lote ${l.id}: modo ${l.modo} con entrada ${l.entrada.modo}`)
}

/** La tarjeta de "Lotes anteriores" y la entrada del historial. */
export interface LoteFila extends LoteResumen {
  fichaId: string
  listos: number
  total: number
  terminado: boolean
}

/**
 * La miniatura de un lote: hasta 3 anuncios listos; si todavía no hay, la plantilla que usa (o la
 * referencia del usuario).
 */
export function aFila(l: LoteRow, piezas: PiezaRow[], creditos: number, extra: { imagen?: string | null; referencia?: string | null; listos?: number; total?: number; terminado?: boolean } = {}): LoteFila {
  const vivas = piezas.filter((p) => p.estado !== 'cancelado')
  const listas = vivas.filter((p) => p.estado === 'listo' && p.imagen_url).map((p) => p.imagen_url!)
  const plantilla = plantillaDelCatalogo(l.plantilla_id ?? '') ?? plantillaDelCatalogo(vivas.find((p) => p.plantilla_id)?.plantilla_id ?? '')
  const miniaturas = [
    ...(extra.imagen ? [extra.imagen] : listas.slice(0, 3)),
  ]
  if (!miniaturas.length) {
    if (extra.referencia) miniaturas.push(extra.referencia)
    else if (plantilla) miniaturas.push(urlPlantilla(plantilla.archivo))
  }
  return {
    id: l.id,
    modo: l.modo,
    titulo: l.titulo,
    creadoEn: l.created_at,
    creditos,
    miniaturas,
    fichaId: l.ficha_id,
    listos: extra.listos ?? vivas.filter((p) => p.estado === 'listo').length,
    total: extra.total ?? vivas.length,
    terminado: extra.terminado ?? !vivas.some((p) => ESTADOS_VIVOS.includes(p.estado)),
  }
}

/** El catálogo, como lo pide el front. */
export function plantillasParaElFront(): PlantillaAnuncio[] {
  return VIGENTES.map((p) => ({
    id: p.id,
    nombre: p.nombre,
    descripcion: p.descripcion,
    testimoniosRequeridos: p.testimoniosRequeridos,
    pideOferta: p.pideOferta,
    condicion: p.condicion,
    miniatura: urlPlantilla(p.archivo),
  }))
}
