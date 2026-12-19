import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { CapturaPagina, ClonadorSesionRow } from './clonador'
import type { ProductRow, NicheRow, PePoolRow, WatchlistRow, StoredAnalysis, UrlResearchRow, UrlResearchResult, RawProductRow, RawClusterRow } from './types'
import { bucketRange, type RawBucket } from './raw-buckets'
import { conservaJuicio, type EstadoPrevio } from './juicio'
import { type Pais } from './filtros'
import { prescore } from './prescore'
import { sanitizeJsonDeep, cleanJsonText } from './json-clean'
import { isServible, destinoNoFisico } from './physical-filter'
import { isBlocked } from './blocklist'

// Cliente Supabase con service role (bypassa RLS), igual que lib/db.ts del hub.
// Se usa tanto desde rutas Next como desde los scripts de GitHub Actions.
let _db: SupabaseClient | null = null
function getDb(): SupabaseClient {
  if (!_db) {
    _db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false } }
    )
  }
  return _db
}

// ─── NICHOS ───────────────────────────────────────────────────────────────────

export async function getNicheStatus(niche: string): Promise<NicheRow | null> {
  const { data } = await getDb().from('ph_niches').select('*').eq('id', niche).single()
  return (data as NicheRow) ?? null
}

// `priority` es OPCIONAL a propósito: si se omite NO se incluye en el payload,
// así el upsert preserva la prioridad existente (Supabase no toca columnas
// ausentes). Incluirla siempre con default 0 borraría la prioridad en cada
// upsertNiche del flujo (scrapeNiche 'active' sin productos, re-encole de
// pipeline) → un nicho de parte del cuerpo perdería su priority. Solo el seed
// la pasa explícita.
export async function upsertNiche(
  niche: string,
  status: 'pending' | 'active',
  priority?: number,
): Promise<void> {
  const row: { id: string; status: string; priority?: number } = { id: niche, status }
  if (priority !== undefined) row.priority = priority
  const { error } = await getDb()
    .from('ph_niches')
    .upsert(row, { onConflict: 'id' })
  if (error) throw new Error(error.message)
}

// Actualiza SOLO la prioridad de un nicho existente, sin tocar status (no
// degrada active→pending). El seed la usa para que niches.txt sea la fuente de
// verdad de la prioridad incluso en filas ya sembradas.
export async function updateNichePriority(niche: string, priority: number): Promise<void> {
  const { error } = await getDb()
    .from('ph_niches')
    .update({ priority })
    .eq('id', niche)
  if (error) throw new Error(error.message)
}

// Marca un nicho como ALIAS de otro (dedup semántico). Estado terminal: el
// filtro canonical_id IS NULL de getNichesToRefresh lo saca de la cola para
// siempre. status='archived' como defensa extra (también lo excluye). El gate
// del worker garantiza que canonicalId es una raíz (canonical_id null) → no hay
// cadenas; la resolución en serving es de un solo salto.
export async function setNicheCanonical(niche: string, canonicalId: string): Promise<void> {
  const { error } = await getDb()
    .from('ph_niches')
    .update({ canonical_id: canonicalId, status: 'archived' })
    .eq('id', niche)
  if (error) throw new Error(error.message)
}

// ⚠️ UPDATE-only (NO upsert): un write de scrape NUNCA debe CREAR la fila del
// nicho. La creación es exclusiva del seed (con priority) o del cold-start
// (upsertNiche). Si esta función usara upsert y la fila estuviera ausente, la
// INSERTaría con priority=0 (default de la columna) → un nicho de parte del
// cuerpo perdería su prioridad al scrapearse (bug 2026-06-19). El nicho SIEMPRE
// existe acá: viene de getNichesToRefresh o fue sembrado/cold-started.
export async function updateNicheAfterScrape(niche: string, productCount: number): Promise<void> {
  const { error } = await getDb()
    .from('ph_niches')
    .update({ status: 'active', last_scraped: new Date().toISOString(), product_count: productCount })
    .eq('id', niche)
  if (error) throw new Error(error.message)
}

// Guarda las keywords expandidas del nicho (cache: una expansión por nicho).
// UPDATE-only por la misma razón que updateNicheAfterScrape: no debe crear la
// fila (la nacería en priority 0). El nicho ya existe cuando se resuelven sus
// keywords (viene de la cola / fue sembrado). En --niche manual sobre un nicho
// inexistente, pipeline.ts lo upsertea como pending antes de resolver.
export async function saveNicheKeywords(niche: string, keywords: string[]): Promise<void> {
  const { error } = await getDb()
    .from('ph_niches')
    .update({ keywords })
    .eq('id', niche)
  if (error) throw new Error(error.message)
}

// Avanza el cursor de rotación de keywords del nicho (plan 13 parte C).
export async function saveNicheCursor(niche: string, cursor: number): Promise<void> {
  const { error } = await getDb()
    .from('ph_niches')
    .update({ keyword_cursor: cursor })
    .eq('id', niche)
  if (error) throw new Error(error.message)
}

// Marca que el nicho ya corrió la pasada ampliada US/ES (garantía de output).
export async function markNicheExpanded(niche: string): Promise<void> {
  const { error } = await getDb()
    .from('ph_niches')
    .update({ expanded: true })
    .eq('id', niche)
  if (error) throw new Error(error.message)
}

// Ganadores (alta/media) frescos del nicho — para decidir si ampliar la red.
export async function countNicheWinners(niche: string): Promise<number> {
  const freshAfter = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
  const { count, error } = await getDb()
    .from('ph_products')
    .select('id', { count: 'exact', head: true })
    .eq('niche', niche)
    .gt('scraped_at', freshAfter)
    .in('analysis->>priority', ['alta', 'media'])
  if (error) throw new Error(error.message)
  return count ?? 0
}

// Productos del nicho aún sin analizar (score IS NULL) y frescos — los mismos que
// getProductsToAnalyze tomaría. Señal score-INDEPENDIENTE de "análisis en curso":
// como toCard descarta los score=null, 0 cards NO basta para decir 'empty' (podría
// estar a media-análisis). >0 → seguimos analizando; 0 → ya está todo analizado.
export async function countPendingAnalysis(niche: string): Promise<number> {
  const freshAfter = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
  const { count, error } = await getDb()
    .from('ph_products')
    .select('id', { count: 'exact', head: true })
    .eq('niche', niche)
    .is('score', null)
    .gt('scraped_at', freshAfter)
  if (error) throw new Error(error.message)
  return count ?? 0
}

// Todos los nichos (id + keywords, cualquier status) — para resolver la consulta
// del usuario a un nicho existente antes del cold start (niche-match.ts).
// Incluye pending: una variación de un nicho en cola no debe crear un duplicado.
export async function getAllNicheKeywords(): Promise<Pick<NicheRow, 'id' | 'keywords'>[]> {
  const { data, error } = await getDb().from('ph_niches').select('id, keywords')
  if (error) throw new Error(error.message)
  return (data as Pick<NicheRow, 'id' | 'keywords'>[]) ?? []
}

// Todos los nichos activos — los scripts de CI iteran sobre esto (no sobre el
// mapa estático de keywords.ts, que no conoce los nichos creados por usuarios).
export async function getActiveNiches(): Promise<NicheRow[]> {
  const { data, error } = await getDb()
    .from('ph_niches')
    .select('*')
    .eq('status', 'active')
  if (error) throw new Error(error.message)
  return (data as NicheRow[]) ?? []
}

// Todos los nichos (id + status) — para herramientas de mantenimiento que
// necesitan el set completo (ej. archive-niches.ts diffea contra niches.txt).
export async function getAllNiches(): Promise<Pick<NicheRow, 'id' | 'status'>[]> {
  // Pagina: Supabase topa cada request a 1000 filas. Sin esto, una tabla >1000
  // se trunca silenciosamente (archive/clean dejarían fuera nichos).
  const out: Pick<NicheRow, 'id' | 'status'>[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await getDb()
      .from('ph_niches').select('id, status').range(from, from + 999)
    if (error) throw new Error(error.message)
    const page = (data as Pick<NicheRow, 'id' | 'status'>[]) ?? []
    out.push(...page)
    if (page.length < 1000) break
  }
  return out
}

// Marca nichos como 'archived' (los saca de la cola de scrapeo sin borrar sus
// productos). Idempotente; en lotes para no exceder límites de la API.
export async function archiveNiches(ids: string[]): Promise<void> {
  for (let i = 0; i < ids.length; i += 200) {
    const batch = ids.slice(i, i + 200)
    const { error } = await getDb()
      .from('ph_niches')
      .update({ status: 'archived' })
      .in('id', batch)
    if (error) throw new Error(error.message)
  }
}

// Marca nichos como 'blocked' (typos/sensibles, ver blocklist.ts). Como archive
// los saca de la cola, pero el guard de /search ADEMÁS deja de servir sus
// productos. Idempotente; en lotes. Reversible: volver status a 'pending'.
export async function blockNiches(ids: string[]): Promise<void> {
  for (let i = 0; i < ids.length; i += 200) {
    const batch = ids.slice(i, i + 200)
    const { error } = await getDb()
      .from('ph_niches')
      .update({ status: 'blocked' })
      .in('id', batch)
    if (error) throw new Error(error.message)
  }
}

// Para el daemon: nichos pendientes o vencidos. El TTL es configurable vía
// PH_REFRESH_DAYS (default 30 = comportamiento histórico; el daemon del VPS lo
// baja a 7 para inventario fresco semanal).
export async function getNichesToRefresh(): Promise<NicheRow[]> {
  const days = Number(process.env.PH_REFRESH_DAYS ?? 30)
  const staleBefore = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
  const { data, error } = await getDb()
    .from('ph_niches')
    .select('*')
    .is('canonical_id', null) // los alias (dedup) nunca re-entran a la cola
    .or(`status.eq.pending,and(status.eq.active,last_scraped.lt.${staleBefore})`)
    // Drain determinista: prioridad alta primero (partes del cuerpo), luego el
    // nunca/menos-recientemente scrapeado, desempate por id. pipeline.ts hace
    // slice(0, NICHE_BATCH) sobre este orden → la prioridad entra a los primeros
    // bloques de cada ciclo.
    .order('priority', { ascending: false })
    .order('last_scraped', { ascending: true, nullsFirst: true })
    .order('id', { ascending: true })
  if (error) throw new Error(error.message)
  return (data as NicheRow[]) ?? []
}

// ─── PRODUCTOS ────────────────────────────────────────────────────────────────

interface UpsertProduct {
  id: string
  niche: string
  page_id: string
  name: string
  raw_data: Record<string, unknown>
}

// Inserta/actualiza candidatos. Preserva score/analysis/analyzed_at en conflicto
// (Supabase upsert sobreescribe, así que solo mandamos los campos del scraper).
export async function upsertProducts(products: UpsertProduct[]): Promise<void> {
  if (!products.length) return
  const now = new Date().toISOString()
  const rows = products.map((p) => ({
    id: p.id,
    niche: p.niche,
    page_id: p.page_id,
    // Sanitizado jsonb: los creativos truncados pueden traer lone surrogates
    // (emoji partido por slice) que Postgres rechaza. Ver json-clean.ts.
    name: cleanJsonText(p.name),
    raw_data: sanitizeJsonDeep(p.raw_data),
    scraped_at: now,
  }))
  // ignoreDuplicates:false + onConflict:id, pero sin tocar score/analysis:
  // Supabase no permite "update solo estas columnas" en upsert, así que
  // hacemos upsert de los campos del scraper y dejamos score/analysis intactos
  // usando una llamada que NO los incluye (quedan con su valor previo).
  const { error } = await getDb()
    .from('ph_products')
    .upsert(rows, { onConflict: 'id' })
  if (error) throw new Error(error.message)
}

// Productos aún sin analizar (score IS NULL) y frescos. Para el batch de Anthropic.
// Priorización por prescore P_w: con más pendientes que `limit`, entran primero
// los candidatos con mejor longevidad/volumen — no los más recientes. Supabase no
// ordena por expresión JSONB, así que se trae un pool amplio y se ordena en JS.
export async function getProductsToAnalyze(niche: string, limit = 50): Promise<ProductRow[]> {
  const freshAfter = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
  const { data, error } = await getDb()
    .from('ph_products')
    .select('*')
    .eq('niche', niche)
    .is('score', null)
    .gt('scraped_at', freshAfter)
    .order('scraped_at', { ascending: false })
    .limit(limit * 3)
  if (error) throw new Error(error.message)
  const rows = (data as ProductRow[]) ?? []
  return rows
    .sort((a, b) => prescore(b.raw_data) - prescore(a.raw_data))
    .slice(0, limit)
}

// Pool de competidores PE del nicho (tabla ph_pe_pool — separada de ph_products
// por las reglas de oro: un anunciante PE nunca es un producto candidato).
// Lo usa el análisis para clasificar el escenario A/B/C/D sin scrapear en vivo.
export async function getPeCompetitors(niche: string): Promise<PePoolRow[]> {
  const freshAfter = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
  const { data, error } = await getDb()
    .from('ph_pe_pool')
    .select('*')
    .eq('niche', niche)
    .gt('scraped_at', freshAfter)
  if (error) throw new Error(error.message)
  return (data as PePoolRow[]) ?? []
}

// Guarda anunciantes PE en el pool (sanitizado jsonb igual que upsertProducts).
export async function upsertPePool(rows: Array<{
  id: string
  niche: string
  page_id: string
  name: string
  raw_data: Record<string, unknown>
}>): Promise<void> {
  if (!rows.length) return
  const now = new Date().toISOString()
  const clean = rows.map((r) => ({
    id: r.id,
    niche: r.niche,
    page_id: r.page_id,
    name: cleanJsonText(r.name),
    raw_data: sanitizeJsonDeep(r.raw_data),
    scraped_at: now,
  }))
  const { error } = await getDb().from('ph_pe_pool').upsert(clean, { onConflict: 'id' })
  if (error) throw new Error(error.message)
}

export async function saveProductAnalysis(
  productId: string,
  score: number,
  analysis: StoredAnalysis
): Promise<void> {
  // Sanitizado jsonb: peValidation lleva nombres de anunciantes scrapeados en
  // vivo, que pueden traer lone surrogates igual que los creativos.
  const { error } = await getDb()
    .from('ph_products')
    .update({ score, analysis: sanitizeJsonDeep(analysis), analyzed_at: new Date().toISOString() })
    .eq('id', productId)
  if (error) throw new Error(error.message)
}

// Variante additive-only para la reconciliación de batches huérfanos: escribe
// SOLO si el producto sigue sin score (`is('score', null)`), así no clobbea un
// re-análisis fresco ni un reset intencional. Devuelve true si escribió.
export async function saveProductAnalysisIfUnscored(
  productId: string,
  score: number,
  analysis: StoredAnalysis
): Promise<boolean> {
  const { data, error } = await getDb()
    .from('ph_products')
    .update({ score, analysis: sanitizeJsonDeep(analysis), analyzed_at: new Date().toISOString() })
    .eq('id', productId)
    .is('score', null)
    .select('id')
  if (error) throw new Error(error.message)
  return (data?.length ?? 0) > 0
}

// Candidatos alta/media ya analizados pero aún sin validación PE en vivo (Fase 4).
export async function getProductsToValidatePe(niche: string, limit = 15): Promise<ProductRow[]> {
  const { data, error } = await getDb()
    .from('ph_products')
    .select('*')
    .eq('niche', niche)
    .not('score', 'is', null)
    .in('analysis->>priority', ['alta', 'media'])
    .is('analysis->peValidation', null)
    .order('score', { ascending: false })
    .limit(limit)
  if (error) throw new Error(error.message)
  return (data as ProductRow[]) ?? []
}

// Rescate de falsos-D: descartados por competencia (escenario D del matching de
// pool) pero con validación externa fuerte (40+ ads, 10+ días, no-PE, no servicio).
// El matching por tokens puede sobre-contar competidores cuando los creativos
// comparten vocabulario del nicho; la validación en vivo es el árbitro final.
export async function getStrongDiscardsToValidate(niche: string, limit = 10): Promise<ProductRow[]> {
  const { data, error } = await getDb()
    .from('ph_products')
    .select('*')
    .eq('niche', niche)
    .not('score', 'is', null)
    .in('analysis->>priority', ['descartado', 'baja'])
    .eq('analysis->>peScenario', 'D')
    .is('analysis->peValidation', null)
    .neq('raw_data->>found_country', 'PE')
    .gte('raw_data->ad_count', 40)
    .gte('raw_data->days_running', 10)
    .not('analysis->>reasoning', 'like', '%sin análisis LLM%') // excluir servicios
    .order('raw_data->ad_count', { ascending: false })
    .limit(limit)
  if (error) throw new Error(error.message)
  return (data as ProductRow[]) ?? []
}

// Países donde el nicho tiene más productos ganadores (alta/media), excluyendo PE.
// Usado en scrape.ts para seleccionar los 2 mejores países de descubrimiento.
// Para nichos nuevos sin historial devuelve [] → el caller usa defaults.
export async function getTopCountriesForNiche(niche: string, limit = 2): Promise<string[]> {
  // Seleccionamos solo el campo que necesitamos del JSONB para no traer raw_data completo.
  const { data, error } = await getDb()
    .from('ph_products')
    .select('id, raw_data')
    .eq('niche', niche)
    .in('analysis->>priority', ['alta', 'media'])
    .neq('raw_data->>found_country', 'PE')
  if (error) throw new Error(error.message)

  const counts: Record<string, number> = {}
  for (const row of (data ?? []) as Array<{ raw_data: { found_country?: string } }>) {
    const c = row.raw_data?.found_country
    if (c) counts[c] = (counts[c] ?? 0) + 1
  }
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([country]) => country)
}

// ─── WATCHLIST (casi-ganadores — plan 13 parte E) ─────────────────────────────

interface WatchlistInput {
  id: string
  niche: string
  page_id: string
  name: string
  raw_data: Record<string, unknown>
  reason: string
}

// Guarda casi-ganadores (sanitizado jsonb). No pisa first_seen en conflicto:
// solo refresca raw_data/reason del último avistamiento.
export async function upsertWatchlist(rows: WatchlistInput[]): Promise<void> {
  if (!rows.length) return
  const now = new Date().toISOString()
  const clean = rows.map((r) => ({
    id: r.id,
    niche: r.niche,
    page_id: r.page_id,
    name: cleanJsonText(r.name),
    raw_data: sanitizeJsonDeep(r.raw_data),
    reason: r.reason,
    last_checked: now,
  }))
  const { error } = await getDb().from('ph_watchlist').upsert(clean, { onConflict: 'id' })
  if (error) throw new Error(error.message)
}

// Entradas de watchlist vencidas para re-chequear (last_checked > maxAgeDays).
export async function getWatchlistToRecheck(niche: string, maxAgeDays = 5, limit = 15): Promise<WatchlistRow[]> {
  const before = new Date(Date.now() - maxAgeDays * 86_400_000).toISOString()
  const { data, error } = await getDb()
    .from('ph_watchlist')
    .select('*')
    .eq('niche', niche)
    .lt('last_checked', before)
    .order('last_checked', { ascending: true })
    .limit(limit)
  if (error) throw new Error(error.message)
  return (data as WatchlistRow[]) ?? []
}

export async function touchWatchlist(id: string): Promise<void> {
  const { error } = await getDb()
    .from('ph_watchlist')
    .update({ last_checked: new Date().toISOString() })
    .eq('id', id)
  if (error) throw new Error(error.message)
}

export async function removeFromWatchlist(ids: string[]): Promise<void> {
  if (!ids.length) return
  const { error } = await getDb().from('ph_watchlist').delete().in('id', ids)
  if (error) throw new Error(error.message)
}

export async function getActiveNicheIds(): Promise<string[]> {
  const { data, error } = await getDb().from('ph_niches').select('id')
  if (error) throw new Error(error.message)
  return ((data as { id: string }[]) ?? []).map((n) => n.id)
}

// Borra score/analysis de un nicho para re-analizarlo (ej. tras cambiar el prompt).
export async function resetNicheAnalysis(niche: string): Promise<number> {
  const { data, error } = await getDb()
    .from('ph_products')
    .update({ score: null, analysis: null, analyzed_at: null })
    .eq('niche', niche)
    .select('id')
  if (error) throw new Error(error.message)
  return data?.length ?? 0
}

// ─── RESEARCH POR URL (cola independiente de la de nichos) ────────────────────

// Encola una request de research por URL (la ruta web). Devuelve su id para que
// el frontend haga polling. No scrapea — Vercel no puede.
export async function insertUrlResearch(
  userId: string | null,
  url: string,
  pageId: string | null,
  adId: string | null,
): Promise<string> {
  const { data, error } = await getDb()
    .from('ph_url_research')
    .insert({ user_id: userId, url, page_id: pageId, ad_id: adId, status: 'pending' })
    .select('id')
    .single()
  if (error) throw new Error(error.message)
  return (data as { id: string }).id
}

export async function getUrlResearch(id: string): Promise<UrlResearchRow | null> {
  const { data } = await getDb().from('ph_url_research').select('*').eq('id', id).maybeSingle()
  return (data as UrlResearchRow) ?? null
}

// Toma la request pendiente más vieja y la marca 'processing' de forma atómica
// (el UPDATE condicional .eq('status','pending') gana la carrera si dos pollers
// corrieran a la vez — hoy es un solo servicio, pero es barato blindarlo).
export async function claimNextUrlResearch(): Promise<UrlResearchRow | null> {
  const { data: pending } = await getDb()
    .from('ph_url_research')
    .select('*')
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (!pending) return null
  const row = pending as UrlResearchRow
  const { data: claimed } = await getDb()
    .from('ph_url_research')
    .update({ status: 'processing' })
    .eq('id', row.id)
    .eq('status', 'pending')
    .select('*')
    .maybeSingle()
  return (claimed as UrlResearchRow) ?? null  // null = otro poller la tomó primero
}

export async function saveUrlResearchResult(id: string, result: UrlResearchResult): Promise<void> {
  const { error } = await getDb()
    .from('ph_url_research')
    .update({ status: 'ready', result, processed_at: new Date().toISOString() })
    .eq('id', id)
  if (error) throw new Error(error.message)
}

// Marca una request como fallida ('error') o bloqueada por Meta ('blocked').
export async function failUrlResearch(
  id: string,
  status: 'error' | 'blocked',
  message: string,
): Promise<void> {
  const { error } = await getDb()
    .from('ph_url_research')
    .update({ status, error: message, processed_at: new Date().toISOString() })
    .eq('id', id)
  if (error) throw new Error(error.message)
}

// ─── BUSCADOR SIMPLE (tool de TESTEO, temporal — tablas ph_raw_*) ─────────────
// Capa aparte a propósito: no comparte tabla ni reglas con ph_products. Todo
// esto se borra junto con la tool (drop de ph_raw_products / ph_raw_niches).

export async function getRawNicheStatus(
  niche: string,
): Promise<{ id: string; status: string; last_scraped: string | null } | null> {
  const { data } = await getDb().from('ph_raw_niches').select('*').eq('id', niche).maybeSingle()
  return (data as { id: string; status: string; last_scraped: string | null }) ?? null
}

export async function upsertRawNiche(niche: string, status: 'pending' | 'active'): Promise<void> {
  const { error } = await getDb().from('ph_raw_niches').upsert({ id: niche, status }, { onConflict: 'id' })
  if (error) throw new Error(error.message)
}

// Cola del scraper simple: pendientes + vencidos (PH_RAW_REFRESH_DAYS, default 7).
export async function getRawNichesToRefresh(): Promise<string[]> {
  const days = Number(process.env.PH_RAW_REFRESH_DAYS ?? 7)
  const staleBefore = new Date(Date.now() - days * 86_400_000).toISOString()
  const { data, error } = await getDb()
    .from('ph_raw_niches')
    .select('id')
    .or(`status.eq.pending,and(status.eq.active,last_scraped.lt.${staleBefore})`)
    .order('last_scraped', { ascending: true, nullsFirst: true })
    .order('id', { ascending: true })
  if (error) throw new Error(error.message)
  return ((data as { id: string }[]) ?? []).map((n) => n.id)
}

export async function updateRawNicheAfterScrape(niche: string): Promise<void> {
  const { error } = await getDb()
    .from('ph_raw_niches')
    .upsert({ id: niche, status: 'active', last_scraped: new Date().toISOString() }, { onConflict: 'id' })
  if (error) throw new Error(error.message)
}

// Una fila por (nicho, anunciante). onConflict compuesto: el re-scrape actualiza
// la entrada en vez de duplicarla con otro ad_id.
export async function upsertRawProducts(
  rows: Array<{
    niche: string
    page_id: string
    ad_id: string | null
    name: string | null
    ad_count: number
    country: string | null
    /** Unix seconds del anuncio más viejo — la antigüedad que filtra el buscador. */
    ad_start_date?: number | null
    raw_data: Record<string, unknown>
  }>,
  // `soloNuevas`: inserta y deja INTACTAS las filas que ya existen. Sin esto, un
  // pre-guardado con `ad_count: 0` pisa el conteo medido (y el `raw_data` con
  // su `descarte`) de todo anunciante ya conocido que la corrida no re-mide.
  opts: { soloNuevas?: boolean } = {},
): Promise<void> {
  if (!rows.length) return
  const now = new Date().toISOString()
  const clean = rows.map((r) => ({
    ...r,
    name: r.name ? cleanJsonText(r.name) : null,
    raw_data: sanitizeJsonDeep(r.raw_data),
    scraped_at: now,
  }))
  for (let i = 0; i < clean.length; i += 200) {
    const { error } = await getDb()
      .from('ph_raw_products')
      .upsert(clean.slice(i, i + 200), { onConflict: 'niche,page_id', ignoreDuplicates: !!opts.soloNuevas })
    if (error) throw new Error(error.message)
  }
}

/**
 * Los PRODUCTOS de un anunciante. `onConflict` compuesto con `cluster_key`: un
 * re-scrape actualiza el producto en vez de duplicarlo con otra clave.
 *
 * Ojo: un anunciante que está en 40 nichos escribe sus clusters 40 veces, una
 * por nicho. Es el mismo modelo que `ph_raw_products` (que también tiene una
 * fila por nicho) y es correcto, porque el veredicto de pertenencia ES por
 * nicho — pero la tabla crece por ese factor.
 */
export async function upsertRawClusters(rows: RawClusterRow[], opts: { conservarJuicio?: boolean } = {}): Promise<void> {
  if (!rows.length) return
  const now = new Date().toISOString()
  // Sin LLM, un `sin_verificar` no pisa el juicio que ya tiene el producto (`juicio.ts`): se
  // actualizan las mediciones y el veredicto anterior queda tal cual.
  if (opts.conservarJuicio) rows = await conJuicioPrevio(rows)
  // Un producto que lleva a Google Play o a una granja de dramas no entra a la
  // base (2026-09-30). Acá y no solo en el descubrimiento: cubre `scan-base` y
  // al anunciante cuyo primer anuncio parecía normal.
  const clean = rows.filter((r) => !destinoNoFisico(r.url)).map((r) => ({
    ...r,
    titulo: r.titulo ? cleanJsonText(r.titulo) : null,
    cuerpo: r.cuerpo ? cleanJsonText(r.cuerpo) : null,
    name: r.name ? cleanJsonText(r.name) : null,
    scraped_at: now,
  }))
  for (let i = 0; i < clean.length; i += 200) {
    const { error } = await getDb()
      .from('ph_raw_clusters')
      .upsert(clean.slice(i, i + 200), { onConflict: 'niche,page_id,cluster_key' })
    if (error) throw new Error(error.message)
  }
}

// ─── Verificación (pipeline nuevo: físico → rango → mayoría) ─────────────────

export interface RawVerdictInput {
  niche: string
  page_id: string
  // Conteo leído en vivo durante la verificación. Refresca el ad_count viejo
  // (las filas importadas del pipeline anterior lo traen desactualizado) y con
  // eso el rango, que sale de ese número.
  ad_count?: number | null
  // 'pendiente' e 'inactivo' entran porque el backfill de clusters escribe el
  // conteo y el marcador de cola SIN re-juzgar al anunciante: ahí el status que
  // se guarda es el que la fila ya tenía. Ver `--solo-clusters` en scan-base.
  status: 'monoproducto' | 'sin_verificar' | 'descartado' | 'pendiente' | 'inactivo'
  kind: string | null
  share: number | null
  product_name: string | null
  verdict_note: string | null
  // Los escribe el pipeline scan-nicho; el verificador viejo los deja sin tocar.
  senal_nicho?: 'path' | 'titulo' | 'cuerpo' | 'ninguna' | null
  product_path?: string | null
  // Antigüedad del anuncio más viejo (unix seconds). Sale de la lectura del
  // anunciante que el verificador ya hace, así que rellenar la columna en las
  // filas viejas no cuesta ni una navegación ni una llamada al LLM.
  ad_start_date?: number | null
}

// Cola de verificación: productos scrapeados a los que todavía no se les
// aplicaron las tres reglas. Los más viejos primero.
export async function getRawProductsToVerify(limit = 50, niche?: string): Promise<RawProductRow[]> {
  let q = getDb().from('ph_raw_products').select('*').eq('status', 'pendiente')
  if (niche) q = q.eq('niche', niche)
  const { data, error } = await q
    .order('scraped_at', { ascending: true })
    .limit(limit)
  if (error) throw new Error(error.message)
  return (data as RawProductRow[]) ?? []
}

/**
 * Cola de verificación ordenada por VOLUMEN de anuncios, no por antigüedad.
 * Cruza nichos a propósito: un anunciante con 1.900 anuncios vale más que uno
 * con 3, esté en el nicho que esté.
 *
 * `minAds` filtra el tramo: el grueso del pendiente vive en 1-49 anuncios, donde
 * la muestra es tan chica que el share casi no informa (5 anuncios del mismo
 * producto dan 1.00). Empezar por arriba pone primero lo que se puede medir.
 */
export async function getRawProductsByVolume(
  limit = 60, minAds = 0, maxAds?: number, niche?: string,
  todo = false, rehacer = false, ids?: string[],
): Promise<RawProductRow[]> {
  let q = getDb().from('ph_raw_products').select('*')
  // ⚠️ `ids` IGNORA `senal_nicho` a propósito: es para re-procesar filas que YA
  // pasaron por el pipeline, que es justo lo que las colas normales excluyen.
  // Existe porque "las filas servibles SIN clusters" no se puede preguntar con
  // PostgREST (es un NOT EXISTS entre dos tablas): los page_id se sacan con SQL
  // y se pasan por acá. Sin esto, `--rehacer` devolvía las 61.807 filas que ya
  // tienen clusters para recuperar 413 que no.
  if (ids?.length) {
    return (await q.in('page_id', ids)
      .not('status', 'in', '(descartado,inactivo)')
      .order('ad_count', { ascending: false })
      .order('page_id')
      .limit(limit)).data as RawProductRow[] ?? []
  }
  // ⚠️ `rehacer` existe por un hueco del backfill de clusters: las filas que YA
  // pasó scan-* tienen `senal_nicho`, así que no están en la cola de `todo`, y
  // tampoco están en 'pendiente'. O sea las dos colas las saltean — y son el
  // mejor inventario que hay (medido: 337 servibles, 320 con sello de
  // monoproducto). Sin clusters propios desaparecerían del buscador el día que
  // se prenda PH_SERVE_CLUSTERS. Es una pasada corta: a ~83 filas/min son
  // minutos, no las 13 h del barrido grande.
  if (rehacer) {
    return (await q.not('senal_nicho', 'is', null)
      .not('status', 'in', '(descartado,inactivo)')
      .gte('ad_count', minAds)
      .order('ad_count', { ascending: false })
      .order('page_id')
      .limit(limit)).data as RawProductRow[] ?? []
  }
  // `todo` = toda la base, no solo la cola de pendientes: incluye lo que
  // verificó el motor viejo (que no escribe `senal_nicho`) y lo marcado
  // 'inactivo'. `senal_nicho` es el marcador de "ya pasó por scan-*": lo escribe
  // SIEMPRE ese camino (aunque sea 'ninguna') y nunca el viejo, así que sirve de
  // cola reanudable sin una columna extra. Las filas inconclusas no lo escriben,
  // así que vuelven a salir solas.
  q = todo ? q.is('senal_nicho', null) : q.eq('status', 'pendiente')
  q = q.gte('ad_count', minAds)
  if (typeof maxAds === 'number') q = q.lt('ad_count', maxAds)
  if (niche) q = q.eq('niche', niche)
  const { data, error } = await q
    .order('ad_count', { ascending: false })
    .order('page_id')
    .limit(limit)
  if (error) throw new Error(error.message)
  return (data as RawProductRow[]) ?? []
}

/** Filas que ya verificó el pipeline scan-* (las únicas con `senal_nicho`). */
export async function getRawVerificadas(soloAprobados = false): Promise<RawProductRow[]> {
  let q = getDb().from('ph_raw_products')
    .select('niche,page_id,name,country,ad_count,status')
    .not('senal_nicho', 'is', null)
    .not('country', 'is', null)
  if (soloAprobados) q = q.eq('status', 'monoproducto')
  const { data, error } = await q.order('ad_count', { ascending: false })
  if (error) throw new Error(error.message)
  return (data as RawProductRow[]) ?? []
}

/**
 * Corrige SOLO el conteo de anuncios (y con él, el rango). No toca el veredicto:
 * que un producto sea físico y del nicho no cambia porque se cuente en otro
 * mercado.
 */
export async function updateRawAdCount(niche: string, pageId: string, adCount: number): Promise<void> {
  const { error } = await getDb().from('ph_raw_products')
    .update({ ad_count: adCount })
    .eq('niche', niche).eq('page_id', pageId)
  if (error) throw new Error(error.message)
}

export async function countRawPending(): Promise<number> {
  const { count, error } = await getDb()
    .from('ph_raw_products')
    .select('page_id', { count: 'exact', head: true })
    .eq('status', 'pendiente')
  if (error) throw new Error(error.message)
  return count ?? 0
}

/** Lo que ya hay de un producto: lo que el veredicto híbrido necesita antes de juzgar. */
export interface ClusterPrevio {
  page_id: string
  cluster_key: string
  status: string | null
  verdict_note: string | null
  product_name: string | null
  descripcion: string | null
  titulo: string | null
  cuerpo: string | null
  url: string | null
}

/**
 * Todos los productos ya guardados de un nicho. El veredicto híbrido saca de acá la HISTORIA del
 * nicho (lo que el LLM aprobó y descartó, para el filtro de pertenencia), qué ya tiene un juicio
 * (no se le vuelve a gastar el LLM) y qué ya tiene nombre (no se le vuelve a gastar nano).
 */
export async function clustersPreviosDelNicho(niche: string): Promise<ClusterPrevio[]> {
  const out: ClusterPrevio[] = []
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await getDb()
      .from('ph_raw_clusters')
      .select('page_id,cluster_key,status,verdict_note,product_name,descripcion,titulo,cuerpo,url')
      .eq('niche', niche)
      // Orden ESTABLE: sin ORDER BY las páginas de `range` se saltean o repiten filas.
      .order('page_id').order('cluster_key')
      .range(desde, desde + 999)
    if (error) throw new Error(error.message)
    out.push(...((data ?? []) as ClusterPrevio[]))
    if (!data || data.length < 1000) break
  }
  return out
}

/** Los clusters con el veredicto previo copiado donde un `sin_verificar` nuevo lo pisaría. */
async function conJuicioPrevio(rows: RawClusterRow[]): Promise<RawClusterRow[]> {
  const clave = (r: { niche: string; page_id: string; cluster_key: string }) => `${r.niche}|${r.page_id}|${r.cluster_key}`
  const previos = new Map<string, Pick<RawClusterRow, 'status' | 'kind' | 'product_name' | 'descripcion' | 'verdict_note'>>()
  const pares = [...new Map(rows.map((r) => [`${r.niche}|${r.page_id}`, r])).values()]
  for (const p of pares) {
    const { data, error } = await getDb()
      .from('ph_raw_clusters')
      .select('niche,page_id,cluster_key,status,kind,product_name,descripcion,verdict_note')
      .eq('niche', p.niche).eq('page_id', p.page_id)
    if (error) throw new Error(error.message)
    for (const r of (data ?? []) as RawClusterRow[]) previos.set(clave(r), r)
  }
  return rows.map((r) => {
    const prev = previos.get(clave(r))
    if (!prev || !conservaJuicio({ status: r.status ?? null, verdict_note: r.verdict_note ?? null }, { status: prev.status ?? null, verdict_note: prev.verdict_note ?? null })) return r
    return { ...r, status: prev.status, kind: prev.kind ?? null, product_name: prev.product_name ?? null, descripcion: prev.descripcion ?? null, verdict_note: prev.verdict_note ?? null }
  })
}

/**
 * `conservarJuicio` (modo sin LLM): si lo nuevo es `sin_verificar` y la fila ya tenía un juicio
 * (`juicio.ts`), se escriben las mediciones y NO el veredicto.
 */
export async function saveRawVerdict(v: RawVerdictInput, opts: { conservarJuicio?: boolean } = {}): Promise<void> {
  let conserva = false
  if (opts.conservarJuicio && (v.status === 'sin_verificar' || (v.status === 'descartado' && (v.verdict_note ?? '').startsWith('filtro:')))) {
    const { data, error } = await getDb()
      .from('ph_raw_products').select('status,verdict_note').eq('niche', v.niche).eq('page_id', v.page_id).maybeSingle()
    if (error) throw new Error(error.message)
    conserva = conservaJuicio({ status: v.status, verdict_note: v.verdict_note }, data as EstadoPrevio | null)
  }
  const { error } = await getDb()
    .from('ph_raw_products')
    .update({
      ...(typeof v.ad_count === 'number' && v.ad_count > 0 ? { ad_count: v.ad_count } : {}),
      share: v.share,
      ...(conserva ? {} : {
        status: v.status, kind: v.kind,
        product_name: v.product_name ? cleanJsonText(v.product_name) : null,
        verdict_note: v.verdict_note ? cleanJsonText(v.verdict_note).slice(0, 400) : null,
      }),
      // Se omiten si vienen undefined para no pisar con null lo que ya haya
      // escrito el otro verificador sobre la misma fila.
      ...(v.senal_nicho !== undefined ? { senal_nicho: v.senal_nicho } : {}),
      ...(v.product_path !== undefined ? { product_path: v.product_path } : {}),
      // Igual que arriba: solo se escribe si se midió. Un null acá borraría la
      // fecha que ya hubiera escrito el scraper de descubrimiento.
      ...(typeof v.ad_start_date === 'number' && v.ad_start_date > 0
        ? { ad_start_date: v.ad_start_date } : {}),
      verified_at: new Date().toISOString(),
    })
    .eq('niche', v.niche)
    .eq('page_id', v.page_id)
  if (error) throw new Error(error.message)
}

// Serving del buscador: TODO el inventario del nicho clasificado solo por rango
// de anuncios (regla 2). Las reglas 1 y 3 no filtran acá — `status` se sigue
// escribiendo por la cola de verificación, pero no se consulta.
//
// ⚠️ El serving NO es personalizado (decisión del dueño del repo, 2026-08-13):
// dos usuarios que abren la misma categoría en el mismo rango ven exactamente lo
// mismo, y volver a entrar devuelve lo mismo otra vez. Antes había una economía
// del visto (`ph_user_seen` + `markSeen`) que hundía lo ya mostrado y lo hacía
// reaparecer a los 7 días; se eliminó entera. La TABLA sigue en la base con sus
// datos — solo dejó de leerse y de escribirse.
const SOBRE_PEDIDO = 4   // se piden 4× filas porque la lista negra recorta después

/**
 * Baraja en el sitio (Fisher-Yates). Es lo que hace que dos consultas seguidas
 * NO devuelvan la misma vitrina.
 *
 * ⚠️ SE BARAJA DENTRO DE CADA NIVEL, NUNCA SOBRE EL RESULTADO FINAL. El serving
 * por categoría ordena por calidad a propósito —los `monoproducto` primero, el
 * relleno después, con tope por nicho— y barajar el resultado tiraría justo eso.
 * Barajando cada nivel por separado se conserva la jerarquía y lo único que
 * cambia es CUÁL de los muchos candidatos igual de válidos sale hoy.
 *
 * ⚠️ NO ES PERSONALIZACIÓN, y la diferencia importa: no hay estado por usuario,
 * ni cookie, ni tabla de vistos. Esa economía del visto existió y se eliminó
 * entera en 2026-08-13. Acá dos usuarios distintos siguen pudiendo ver lo mismo;
 * lo que cambia es que la MISMA persona no ve la misma lista dos veces seguidas.
 *
 * El precio: dentro de un tramo se pierde el orden por `ad_count`. Es barato
 * porque el tramo ya acota ese número (en "50-100" todos tienen entre 50 y 100),
 * así que ordenar por él adentro informa poco.
 */
export function barajar<T>(xs: T[]): T[] {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[xs[i], xs[j]] = [xs[j], xs[i]]
  }
  return xs
}

// Lo que NO llega a la vitrina, por estado:
//   'inactivo'   — refresh-active marca así lo que dejó de pautar.
//   'descartado' — el verificador ya probó que no es un producto físico del
//                  nicho (servicios, cursos, apps, marketplaces, off-topic).
// El resto SÍ se sirve, incluido 'pendiente': el 95% del inventario está sin
// verificar, así que exigir 'monoproducto' dejaría la vitrina en 122 filas.
// Medido antes de excluir 'descartado': 2.878 filas en 15 nichos, y el nicho
// más golpeado conserva 82 productos.
const NO_SERVIBLES = '(inactivo,descartado)'

/**
 * Filtros globales del buscador. Se aplican igual en la búsqueda por nicho y en la
 * de categoría — de ahí "globales".
 */
export interface RawFilters {
  /** Mercado del anuncio. null/undefined = todos. */
  country?: Pais | null
  /** Días mínimos corriendo del anuncio más viejo del anunciante. 0 = sin filtro. */
  minDias?: number | null
}

/**
 * Aplica país y antigüedad a una query ya armada.
 *
 * ⚠️ EL FILTRO DE ANTIGÜEDAD INCLUYE LAS FILAS SIN DATO, y no es un descuido.
 * `ad_start_date` nace NULL: la columna se agregó el 2026-08-20 y se rellena a
 * medida que el worker re-scrapea, así que hoy casi todo el inventario (~70k filas)
 * la tiene vacía. Excluir los NULL dejaría la vitrina en blanco hasta terminar el
 * backfill — es decir, rompería la herramienta para "arreglar" un filtro. La UI lo
 * dice: el filtro promete "al menos X días" sobre lo que sí se pudo medir.
 */
function applyFilters<T>(q: T, f: RawFilters | undefined, now = Date.now()): T {
  if (!f) return q
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let out = q as any
  if (f.country) out = out.eq('country', f.country)
  if (f.minDias && f.minDias > 0) {
    const corte = Math.floor(now / 1000) - f.minDias * 86_400
    out = out.or(`ad_start_date.lte.${corte},ad_start_date.is.null`)
  }
  return out as T
}

/**
 * De qué tabla se sirve: el ANUNCIANTE (`ph_raw_products`) o el PRODUCTO
 * (`ph_raw_clusters`).
 *
 * ⚠️ ESTE FLAG SE PRENDE CUANDO EL BACKFILL TERMINÓ, NO ANTES. Los clusters se
 * llenan anunciante por anunciante (una lectura cada uno, ~13 h para las 66k
 * filas pendientes): prenderlo con la tabla a medio llenar deja el buscador
 * sirviendo un puñado de productos en vez de decenas de miles. Medido al
 * escribir esto: 24 clusters contra 67.861 filas servibles.
 *
 * Comprobar antes de prenderlo:
 *   select count(*) from ph_raw_clusters where status not in ('descartado','inactivo');
 *
 * ponytail: un flag con fecha de vencimiento — se borra junto con la rama
 * `ph_raw_products` del serving en cuanto el backfill esté completo.
 */
const TABLA_SERVING = process.env.PH_SERVE_CLUSTERS === '1' ? 'ph_raw_clusters' : 'ph_raw_products'

function bucketQuery(niche: string, bucket: RawBucket, f?: RawFilters) {
  const { min, max } = bucketRange(bucket)
  let q = getDb().from(TABLA_SERVING).select('*')
    .eq('niche', niche)
    .not('status', 'in', NO_SERVIBLES)
    .gte('ad_count', min)
  if (max !== null) q = q.lt('ad_count', max)
  q = applyFilters(q, f)
  return q.order('ad_count', { ascending: false }).order('page_id')
}

// Igual que `bucketQuery` pero sobre los N nichos de una categoría. Va aparte y
// no como parámetro opcional del anterior porque el `select` acotado (400 filas
// con `*` es peso al pedo: las columnas del veredicto no se usan al servir)
// obliga a otra lista de columnas, y mezclarlas en una sola función rompe el
// tipado del cliente de Supabase.
//
// ⚠️ `niches = null` ES "TODOS", Y NO ES LO MISMO QUE PASAR LA LISTA ENTERA.
// Medido 2026-08-12: un `.in()` con los 528 nichos (~6.9KB de querystring)
// respondía en ~350ms. ESO YA NO VALE. Con 674 nichos y el rango `0-50` (79.316
// filas servibles contra 11k y 5k de los otros dos), el `.in()` tumbaba la ruta
// en producción: `57014 canceling statement due to statement timeout`, 38 veces
// sobre 13 usuarios desde 2026-08-23, devueltas como un 500 con CUERPO VACÍO.
//
// El mecanismo está en el EXPLAIN, no en el reloj: el planner estima `rows=998`
// para `niche = ANY(674)` y salen 79.316 —subestima 79×—, así que elige
// `idx_ph_raw_products_servible` y hace ~79k heap fetches (`shared hit=78494`)
// en vez del seq scan + top-N (10.5k buffers, 374ms). Medido por el camino real
// (PostgREST, 3 tiros por brazo, las dos tablas de serving): CON `.in()` el tiro
// en frío va 3,5-4,8s y llegó a 7,1/14,6/8,5s con timeout 3/3; SIN `.in()` se
// queda en 0,6-0,9s. El presupuesto es 8s (`statement_timeout` de
// `authenticator`; `service_role` no lo sobreescribe).
//
// ponytail: para "todos" el `.in()` es una TAUTOLOGÍA —`NO_SERVIBLES` es
// `(inactivo,descartado)` y `getNichesWithInventory` (el RPC, `status <>
// 'inactivo'`) devuelve todo nicho con una fila servible—, así que saltarlo no
// cambia ni una fila. Desde 2026-09-27 ese RPC no tiene tope de filas (devuelve
// un arreglo), así que el viejo techo de 2000 nichos ya no aplica.
//
// Una CATEGORÍA sigue mandando su lista: ahí el filtro no es tautológico.
function categoriaQuery(niches: string[] | null, bucket: RawBucket, f?: RawFilters) {
  const { min, max } = bucketRange(bucket)
  // Las dos tablas no tienen las mismas columnas: el anunciante guarda el
  // anuncio representativo en `raw_data` (jsonb) y el producto lo tiene abierto
  // en `titulo`/`cuerpo`, más los dos crudos del estimado.
  const cols = TABLA_SERVING === 'ph_raw_clusters'
    ? 'niche,page_id,cluster_key,name,product_name,descripcion,country,ad_count,muestra_n,muestra_tot,titulo,cuerpo,url,ad_start_date,status,senal_nicho'
    : 'niche,page_id,name,product_name,country,ad_count,ad_start_date,raw_data,status,share,senal_nicho'
  let q = getDb().from(TABLA_SERVING)
    .select(cols)
    .not('status', 'in', NO_SERVIBLES)
    .gte('ad_count', min)
  if (niches) q = q.in('niche', niches)
  if (max !== null) q = q.lt('ad_count', max)
  q = applyFilters(q, f)
  return q.order('ad_count', { ascending: false }).order('page_id')
}

export async function getApprovedByBucket(
  niche: string,
  bucket: RawBucket,
  limit = 10,
  filters?: RawFilters,
): Promise<RawProductRow[]> {
  const { data, error } = await bucketQuery(niche, bucket, filters).limit(limit * SOBRE_PEDIDO)
  if (error) throw new Error(error.message)
  // Se piden 4× y se barajan: los 4× ya pasaron el mismo filtro de calidad, así
  // que mostrar 10 al azar de esos 40 varía la vitrina sin bajar el listón.
  return barajar(fisicos(data as RawProductRow[])).slice(0, limit)
}

/**
 * Serving por CATEGORÍA: el mismo rango, pero sobre los nichos de la categoría.
 *
 * ⚠️ Una categoría NO es "un nicho más grande": la unión de decenas de nichos
 * saca a flote justo lo que el serving por nicho puede tolerar. Medido en dev
 * 2026-08-12 con el orden crudo por anuncios, las 13 categorías abrían con
 * "Shoptemu | Shoptemu | Shoptemu" — el mismo marketplace está registrado en
 * decenas de nichos, así que gana todas. Por eso acá el serving no es el del
 * nicho:
 *
 *   1. los `monoproducto` (verificados: el anunciante dedica su página a ese
 *      producto) van primero pero con cupo del 30 % (`ordenCategoria`), y el
 *      relleno excluye lo ya `descartado`;
 *   2. una página (`page_id`) aparece UNA vez aunque esté en cinco nichos;
 *   3. tope por nicho, para que un nicho enorme no se coma la categoría.
 *
 * ⚠️ EL RESULTADO YA NO ES EL MISMO EN CADA CONSULTA (2026-08-29). Antes esta
 * función devolvía siempre lo mismo para la misma categoría y rango; ahora cada
 * nivel se baraja (ver `barajar`), así que dos consultas seguidas muestran
 * productos distintos. Lo que NO cambió es que no depende del USUARIO: no hay
 * estado por persona, ni cookie, ni tabla de vistos — la economía del visto se
 * eliminó entera en 2026-08-13 y esto no la reintroduce.
 */
export async function getApprovedByCategory(
  niches: string[] | null,
  bucket: RawBucket,
  limit = 10,
  filters?: RawFilters,
  conTecho = true,
): Promise<RawProductRow[]> {
  // `null` = "todos" (sin filtro de nicho); una lista VACÍA sí es "ninguno".
  if (niches && !niches.length) return []
  // ⚠️ Cada filtro de `status` de acá es el PREDICADO de un índice parcial:
  // `eq monoproducto` → `idx_ph_raw_clusters_monoproducto`, y la lista del
  // relleno → `idx_ph_raw_clusters_relleno` (`20260927000001_…`). Si la lista
  // cambia, el planner ya no puede probar el predicado, vuelve al índice que
  // incluye los 435k `descartado` y el 0-50 cae otra vez en `57014` — sin que
  // ningún test lo note (mockean la DB). Cambiarla = recrear el índice.
  // Cada consulta arranca en un techo de anuncios al azar (ver `techoAleatorio`)
  // para que la vitrina rote por el rango entero y no solo por su tope. Si bajo
  // el techo no alcanza —categorías chicas—, vuelve a la ventana de siempre:
  // acá si faltan FILAS, y al final si faltan PRODUCTOS (800 filas bajo el
  // techo pueden ser 18 productos: medido en mascotas 100+).
  const ventana = async (armar: () => ReturnType<typeof categoriaQuery>, n: number) => {
    if (!conTecho) return armar().limit(n)
    const r = await armar().lte('ad_count', techoAleatorio(bucket)).limit(n)
    if (r.error || (r.data?.length ?? 0) >= n) return r
    return armar().limit(n)
  }
  const [verificados, resto] = await Promise.all([
    ventana(() => categoriaQuery(niches, bucket, filters).eq('status', 'monoproducto'), limit * SOBRE_PEDIDO),
    ventana(() => categoriaQuery(niches, bucket, filters).not('status', 'in', '(inactivo,descartado,monoproducto)'),
      VENTANA_CAT),
  ])
  if (verificados.error) throw new Error(verificados.error.message)
  if (resto.error) throw new Error(resto.error.message)

  // Barajados por SEPARADO: los confirmados tienen su cupo reservado (ver
  // `ordenCategoria`) y lo que varía es cuáles de cada grupo. El orden en
  // pantalla lo decide `intercalar`, al final.
  const confirmados = barajar(fisicos(verificados.data as unknown as RawProductRow[]))
  const relleno = barajar(fisicos(resto.data as unknown as RawProductRow[]))

  // Firma de marketplace: la MISMA página pautando en muchos nichos distintos de
  // la categoría (Shoptemu, Uber, Airbnb, Mercado Pago). No es un producto, es
  // un catálogo, y con decenas de miles de anuncios encabeza todas las
  // categorías. Solo se aplica al relleno sin verificar: un `monoproducto` que
  // aparezca en muchos nichos sí es un producto real bien distribuido.
  const nichosPorPagina = new Map<string, Set<string>>()
  for (const r of relleno) {
    const s = nichosPorPagina.get(r.page_id) ?? new Set<string>()
    s.add(r.niche)
    nichosPorPagina.set(r.page_id, s)
  }
  const esCatalogo = (r: RawProductRow) =>
    (nichosPorPagina.get(r.page_id)?.size ?? 0) >= NICHOS_CATALOGO

  const tope = maxPorNicho(limit)
  const vistos = new Set<string>()
  const porNicho = new Map<string, number>()
  const elegidos: RawProductRow[] = []
  const relegados: RawProductRow[] = []   // los que solo el tope por nicho dejó fuera
  // ⚠️ El dedupe es por PRODUCTO, no por página: sirviendo clusters, una tienda
  // con tres productos validados tiene que poder mostrar los tres — es
  // literalmente el punto del cambio. Sobre `ph_raw_products` no hay
  // `cluster_key` y la clave vuelve a ser la página, o sea el comportamiento
  // de siempre. Lo que sigue mandando es el tope por nicho.
  const clave = (r: RawProductRow) =>
    'cluster_key' in r ? `${r.page_id}:${(r as { cluster_key: string }).cluster_key}` : r.page_id
  for (const r of ordenCategoria(confirmados, relleno.filter((r) => !esCatalogo(r)), limit)) {
    if (vistos.has(clave(r))) continue
    vistos.add(clave(r))
    const n = porNicho.get(r.niche) ?? 0
    if (n >= tope) { relegados.push(r); continue }
    porNicho.set(r.niche, n + 1)
    elegidos.push(r)
  }

  // El tope es para variar la categoría, no para dejarla corta. Y los
  // verificados van ESPARCIDOS, no amontonados arriba (ver `intercalar`).
  const vitrina = [...elegidos, ...relegados].slice(0, limit)
  if (conTecho && vitrina.length < limit) return getApprovedByCategory(niches, bucket, limit, filters, false)
  return intercalar(vitrina, (r) => r.status === 'monoproducto')
}

// Los verificados van ESPARCIDOS e IRREGULARES (decisión del dueño, 2026-09-30:
// uno cada tres exacto se veía mecánico). La lista se parte en tantos tramos
// como verificados haya y cada uno cae en una posición al azar de SU tramo:
// los saltos varían y a veces quedan dos juntos, pero siguen repartidos por
// toda la lista, así cada página de 10 de la UI lleva los suyos.
export function intercalar<T>(xs: T[], esVerificado: (x: T) => boolean, rand = Math.random): T[] {
  const v = xs.filter(esVerificado)
  const u = xs.filter((x) => !esVerificado(x))
  const n = xs.length, k = v.length
  const posV = new Set<number>()
  for (let i = 0; i < k; i++) {
    const desde = Math.floor((i * n) / k), hasta = Math.floor(((i + 1) * n) / k)
    posV.add(desde + Math.floor(rand() * (hasta - desde)))
  }
  return xs.map((_, i) => (posV.has(i) ? v.shift()! : u.shift()!))
}

// Techo de anuncios al azar dentro del rango, para la rotación (2026-09-30).
// La ventana ordenada por anuncios sin techo es siempre la misma: medido en
// prod, sus 800 filas son 263 / 272 / 105 productos distintos (0-50 / 50-100 /
// 100+) contra 40.156 / 1.244 / 782 en la base, y en 100+ con 50 productos
// se repetían 33-37 de 50 entre búsquedas seguidas. El techo entra al índice
// (`ad_count desc` es su primera columna), así que no cuesta nada.
// En 100+ va log-uniforme de 150 a 5.000: sus cuartiles son 124/177/269/547
// anuncios y la cola llega a decenas de miles; uniforme casi nunca bajaría.
export function techoAleatorio(bucket: RawBucket, u = Math.random()): number {
  if (bucket === '0-50') return Math.floor(35 + u * 15)
  if (bucket === '50-100') return Math.floor(60 + u * 40)
  return Math.floor(120 * Math.pow(1200 / 120, u))
}

// Cupo de verificados: el 30 % de la página (decisión del dueño, 2026-09-30).
// Antes los `monoproducto` entraban TODOS primero, y como son pocos y viejos
// (155/415/169 por rango, ninguno re-verificado desde el 14-sep) llenaban
// "Todos" entero: medido contra prod, 0 de 50 productos del sprint de
// scan-nicho (56k clusters `sin_verificar`) llegaban a la vitrina. Los
// verificados que sobran van DETRÁS del relleno: solo entran si el relleno no
// alcanza para llenar la página.
const CUOTA_VERIFICADOS = 0.3
export function ordenCategoria<T>(confirmados: T[], relleno: T[], limit: number): T[] {
  const cupo = Math.round(limit * CUOTA_VERIFICADOS)
  return [...confirmados.slice(0, cupo), ...relleno, ...confirmados.slice(cupo)]
}

// Máximo de productos del mismo nicho en una categoría. Escala con el pedido: el
// tope existe para que se vean varios nichos, y si no escalara, pedir 50 con
// tope 3 exigiría 17 nichos con stock — las categorías chicas (ortopedia tiene
// 7) llenarían la mayor parte de la página con relegados, o sea con el ranking
// crudo por anuncios que el tope quería evitar. Con limit/8 son ~6 por nicho a
// 50 productos, y sigue en 3 para la pantalla de 10.
const maxPorNicho = (limit: number) => Math.max(3, Math.ceil(limit / 8))
// Ventana del relleno. Tiene que ser MUCHO más grande que el pedido: una
// categoría une decenas de nichos y la misma página aparece repetida en todos
// ellos, así que las primeras filas por anuncios son casi todas copias. Medido
// sobre "Salud y dolor" (207 nichos, el peor caso) sirviendo 50 productos: con
// 400 filas devuelve 42, con 800 llega a 50 y cuesta ~90ms más; de 800 para
// arriba no cambia nada. Antes, sirviendo 10, con 40 filas quedaba en 1.
const VENTANA_CAT = 800
// Cuántos nichos distintos de la categoría tiene que tocar una misma página para
// tratarla como catálogo/marketplace y no como producto.
const NICHOS_CATALOGO = 5

// Todos los nichos que hoy tienen inventario servible — el buscador los agrupa
// en categorías (`categories.ts`) para armar los chips y resolver la búsqueda.
//
// ⚠️ NO es `getTopNiches(2000)`, que era: ese RPC agrupa y cuenta TODA
// `ph_raw_products` para ordenar por conteo (68k buffers, 4,8 s en caliente,
// 2 de 7 llamadas reales con `57014` el 2026-09-27). Acá solo hace falta la
// lista: `ph_raw_niches_con_inventario` salta de nicho en nicho por el índice
// (4.958 buffers, mismos 674 nichos). Devuelve un `text[]` en una sola fila,
// así el `max_rows` de PostgREST (1000) no la corta.
// El abort va por encima del `statement_timeout` de 8 s (ver `getTopNiches`).
export async function getNichesWithInventory(): Promise<string[]> {
  const { data, error } = await getDb().rpc('ph_raw_niches_con_inventario')
    .abortSignal(AbortSignal.timeout(10_000))
  if (error) throw new Error(error.message)
  return (data ?? []) as string[]
}

// La lista negra corre acá y no en la query porque es texto, no columna. Por eso
// se piden SOBRE_PEDIDO× filas y se recortan después.
// Filtra por tres motivos distintos: no es físico (regla 1 sin LLM), es una
// marca grande (física, pero no una oportunidad) o es la red de spam.
// ⚠️ EL TEXTO VIVE EN CAMPOS DISTINTOS SEGÚN LA TABLA y leer solo uno deja el
// filtro medio inerte: en `ph_raw_products` el anuncio representativo está en
// el jsonb `raw_data`, y en `ph_raw_clusters` está abierto en `titulo`/`cuerpo`
// (ahí `raw_data` ni existe). Sin esto, al prender TABLA_SERVING la mitad de la
// lista negra —la que mira el TEXTO, no el nombre del anunciante— dejaría de
// filtrar, y Shoptemu y Uber volverían a encabezar las categorías.
const textoDeFila = (r: RawProductRow | RawClusterRow) =>
  ('cluster_key' in r
    ? [r.titulo, r.cuerpo]
    : [r.raw_data?.title, r.raw_data?.body]
  ).filter(Boolean).join(' — ')

// ⚠️ El nicho bloqueado se filtra ACÁ y no solo en la ruta: el `isBlocked` de
// `search/route.ts` corta la búsqueda POR NICHO, pero "Todos" y las categorías
// no pasan por ahí y servían las filas de los nichos que `clean-niches` ya había
// bloqueado (1.254 filas en 8 nichos sexuales, medido 2026-09-18). Es texto, no
// columna — por eso va en JS, como la lista negra.
const fisicos = (rows: RawProductRow[] | null) =>
  (rows ?? []).filter((r) => !isBlocked(r.niche) &&
    // Solo los clusters traen `url`; en `ph_raw_products` no existe.
    isServible(textoDeFila(r), r.name, 'url' in r ? (r.url as string | null) : null))

/**
 * Chips de sugerencia de la portada: los nichos con más inventario servible.
 *
 * Vía RPC (`ph_raw_top_niches`) porque PostgREST rechaza los agregados y corta
 * en 1000 filas — contar 28k nichos desde el cliente serían 29 páginas.
 *
 * El conteo NO pasa por el filtro de físico (`fisicos`, que es texto y corre en
 * JS), así que es aproximado. Por eso el número no se muestra: solo ordena.
 */
// ⚠️ El abort va POR ENCIMA del `statement_timeout` de 8s: lo normal es que
// Postgres corte primero y vuelva un 57014; esto solo corta un socket colgado,
// que sin él esperaba para siempre (`fetch` en Node no tiene timeout) — y el
// buscador comparte esta promesa entre búsquedas (`nichos-inventario.ts`).
export async function getTopNiches(limit = 12): Promise<string[]> {
  const { data, error } = await getDb().rpc('ph_raw_top_niches', { p_limit: limit })
    .abortSignal(AbortSignal.timeout(10_000))
  if (error) throw new Error(error.message)
  return ((data ?? []) as { niche: string }[]).map((r) => r.niche)
}

// Cuánto inventario servible tiene el nicho — para distinguir "todavía
// scrapeando" de "sin resultados".
export async function countApproved(niche: string): Promise<number> {
  const { count, error } = await getDb()
    .from('ph_raw_products')
    .select('page_id', { count: 'exact', head: true })
    .eq('niche', niche)
    .not('status', 'in', NO_SERVIBLES)
  if (error) throw new Error(error.message)
  return count ?? 0
}

// Página de un rango de anuncios. Trae limit+1 para que el caller sepa si hay más.
export async function getRawProducts(
  niche: string,
  bucket: RawBucket,
  limit = 30,
  offset = 0,
): Promise<RawProductRow[]> {
  const { min, max } = bucketRange(bucket)
  let q = getDb().from('ph_raw_products').select('*').eq('niche', niche).gte('ad_count', min)
  if (max !== null) q = q.lt('ad_count', max)
  const { data, error } = await q
    .order('ad_count', { ascending: false })
    .order('page_id', { ascending: true })
    .range(offset, offset + limit)
  if (error) throw new Error(error.message)
  return (data as RawProductRow[]) ?? []
}

// ─── Refresco de vigencia (script de 48h) ────────────────────────────────────

// Productos a re-chequear: los que se sirven y los dados de baja (para
// resucitarlos si el anunciante volvió). Los descartados no se re-chequean —
// su veredicto no depende de si siguen pautando.
export async function getProductsToRefresh(limit = 400): Promise<RawProductRow[]> {
  const { data, error } = await getDb()
    .from('ph_raw_products')
    .select('*')
    // Todo lo que se sirve, no solo lo aprobado por el LLM: desde que el
    // serving muestra el inventario completo, filtrar por 'monoproducto' dejaba
    // la vigilancia sobre 122 de 28,730 productos. Los más viejos primero, así
    // la cobertura rota sola entre corridas.
    // ⚠️ 'descartado' NO entra: no se sirve (20k navegaciones gastadas por
    // vuelta) y `saveRefresh` lo des-descartaba solo — 0 anuncios → 'inactivo',
    // y al volver a pautar → 'pendiente', o sea de vuelta al serving sin que
    // nadie revirtiera el veredicto. 'inactivo' SÍ entra: de ahí sale el alta.
    .neq('status', 'descartado')
    .order('checked_at', { ascending: true, nullsFirst: true })
    .limit(limit)
  if (error) throw new Error(error.message)
  return (data as RawProductRow[]) ?? []
}

// Resultado del re-chequeo. `adCount` null = no se pudo leer (no se da de baja
// por eso: un fallo de red no es una baja). 0 = el anunciante dejó de pautar.
export async function saveRefresh(
  niche: string,
  pageId: string,
  adCount: number | null,
  wasInactive: boolean,
): Promise<'baja' | 'alta' | 'sigue' | 'sin_dato'> {
  const now = new Date().toISOString()
  const patch: Record<string, unknown> = { checked_at: now }
  let outcome: 'baja' | 'alta' | 'sigue' | 'sin_dato' = 'sin_dato'

  if (adCount === null) {
    outcome = 'sin_dato'                       // solo se marca el chequeo
  } else if (adCount <= 0) {
    patch.status = 'inactivo'                  // deja de servirse, no se borra
    patch.ad_count = 0
    outcome = wasInactive ? 'sigue' : 'baja'
  } else {
    // El rango sale de ad_count, así que actualizarlo re-rangea solo.
    patch.ad_count = adCount
    // ⚠️ NO se escribe `status` cuando el producto sigue pautando. Antes se
    // ponía 'monoproducto' porque el refresco solo veía filas que YA lo eran;
    // desde que recorre las 28,730 eso reescribiría el veredicto de toda la
    // tabla — los 24,238 'pendiente' saldrían de la cola de verificación sin
    // haberse verificado y los 2,972 'descartado' volverían aprobados.
    // Un anunciante que vuelve a pautar sí cambia: reentra a la cola, porque
    // tras la baja no sabemos si sigue vendiendo lo mismo.
    if (wasInactive) patch.status = 'pendiente'
    outcome = wasInactive ? 'alta' : 'sigue'
  }
  const { error } = await getDb()
    .from('ph_raw_products').update(patch).eq('niche', niche).eq('page_id', pageId)
  if (error) throw new Error(error.message)
  return outcome
}

// ─── Vigencia de los CLUSTERS (20261211000003_clusters_vigencia.sql) ─────────
//
// Producción sirve desde `ph_raw_clusters` y `refresh-active` solo mantiene
// `ph_raw_products`: sin esto, un producto cuyo anunciante dejó de pautar se
// seguía sirviendo. La vigencia es del anunciante en un país, así que se refresca
// por par y se aplica a todos sus clusters en un paso (función SQL). Nunca toca
// un `descartado`. Lo recorre `apps/worker/scripts/refresh-clusters.ts`.

export interface ParVigencia {
  page_id: string
  country: string
}

/** Los pares anunciante-país a re-chequear, los menos recientemente revisados primero. */
export async function getClustersParaRefrescar(limite: number): Promise<ParVigencia[]> {
  // Un jsonb en UNA fila: un `select` de filas lo corta el `max_rows` (1000) de PostgREST.
  const { data, error } = await getDb().rpc('ph_clusters_por_refrescar', { p_limite: limite })
  if (error) throw new Error(error.message)
  return (data as ParVigencia[] | null) ?? []
}

/** Aplica una lectura (`null` = no se pudo leer; 0 = dejó de pautar) a los clusters del par. */
export async function saveVigenciaCluster(
  par: ParVigencia,
  anuncios: number | null,
): Promise<{ resultado: 'baja' | 'alta' | 'sigue' | 'sin_dato'; filas: number }> {
  const { data, error } = await getDb().rpc('ph_clusters_aplicar_vigencia', {
    p_page_id: par.page_id,
    p_country: par.country,
    p_anuncios: anuncios,
  })
  if (error) throw new Error(error.message)
  return data as { resultado: 'baja' | 'alta' | 'sigue' | 'sin_dato'; filas: number }
}

// ─── Guardados del buscador (20261014000001_fichas_y_guardados.sql) ──────────
//
// Lo que un usuario sigue del buscador. NO cambia qué se sirve ni en qué orden
// (la economía del visto sigue eliminada): solo marca filas y alimenta el panel
// "Guardados". Lo escriben la web (guardar / quitar) y el worker (re-medir).

/** Id de una fila del buscador, tal como lo arma `toEntry` en apps/web. */
export interface ProductoRef {
  niche: string
  pageId: string
  /** '' = fila de anunciante (`ph_raw_products`); con valor, un producto. */
  clusterKey: string
}

/**
 * `${niche}:${page_id}` (anunciante) o `${niche}:${page_id}:${cluster_key}`
 * (producto). El cluster_key puede traer ':' (es un título cuando el destino es
 * un chat), así que todo lo que sigue al page_id es la clave.
 */
export function parseProductoId(id: string): ProductoRef | null {
  const i = id.indexOf(':')
  if (i <= 0) return null
  const niche = id.slice(0, i)
  const rest = id.slice(i + 1)
  const j = rest.indexOf(':')
  const pageId = j === -1 ? rest : rest.slice(0, j)
  if (!pageId) return null
  return { niche, pageId, clusterKey: j === -1 ? '' : rest.slice(j + 1) }
}

/** La fila del serving que corresponde a un id (para guardar sin confiar en el cliente). */
export async function getFilaServida(ref: ProductoRef): Promise<RawProductRow | RawClusterRow | null> {
  const q = ref.clusterKey
    ? getDb().from('ph_raw_clusters').select('*')
        .eq('niche', ref.niche).eq('page_id', ref.pageId).eq('cluster_key', ref.clusterKey)
    : getDb().from('ph_raw_products').select('*')
        .eq('niche', ref.niche).eq('page_id', ref.pageId)
  const { data, error } = await q.maybeSingle()
  if (error) throw new Error(error.message)
  return (data as RawProductRow | RawClusterRow | null) ?? null
}

export interface GuardadoRow {
  user_id: string
  page_id: string
  cluster_key: string
  niche: string
  country: string | null
  nombre: string
  anunciante: string
  anuncios_al_guardar: number
  proporcion: number
  anuncios_actuales: number | null
  activo: boolean
  revisado_en: string | null
  ficha_id: string | null
  guardado_en: string
}

export async function listGuardados(userId: string): Promise<GuardadoRow[]> {
  const { data, error } = await getDb()
    .from('ph_guardados').select('*')
    .eq('user_id', userId)
    .order('guardado_en', { ascending: false })
  if (error) throw new Error(error.message)
  return (data as GuardadoRow[]) ?? []
}

/** Claves `${page_id}|${cluster_key}` guardadas por el usuario (para marcar filas). */
// ⚠️ Va con abort corto: corre en el camino de `/search`, que ya pelea con el
// `statement_timeout` de 8 s. Marcar filas no puede costar la búsqueda.
export async function guardadosKeys(userId: string): Promise<Set<string>> {
  const { data, error } = await getDb()
    .from('ph_guardados').select('page_id,cluster_key')
    .eq('user_id', userId)
    .abortSignal(AbortSignal.timeout(3_000))
  if (error) throw new Error(error.message)
  return new Set((data ?? []).map((r: { page_id: string; cluster_key: string }) => `${r.page_id}|${r.cluster_key}`))
}

/**
 * Guarda (o re-guarda) un producto. Re-guardar NO pisa `anuncios_al_guardar`
 * ni `guardado_en`: el delta se mide desde la PRIMERA vez.
 */
export async function insertGuardado(
  row: Omit<GuardadoRow, 'anuncios_actuales' | 'activo' | 'revisado_en' | 'guardado_en'>,
): Promise<void> {
  const { error } = await getDb()
    .from('ph_guardados')
    .upsert(row, { onConflict: 'user_id,page_id,cluster_key', ignoreDuplicates: true })
  if (error) throw new Error(error.message)
}

export async function deleteGuardado(userId: string, pageId: string, clusterKey: string): Promise<void> {
  const { error } = await getDb()
    .from('ph_guardados').delete()
    .eq('user_id', userId).eq('page_id', pageId).eq('cluster_key', clusterKey)
  if (error) throw new Error(error.message)
}

export async function linkGuardadoFicha(
  userId: string, pageId: string, clusterKey: string, fichaId: string,
): Promise<void> {
  const { error } = await getDb()
    .from('ph_guardados').update({ ficha_id: fichaId })
    .eq('user_id', userId).eq('page_id', pageId).eq('cluster_key', clusterKey)
  if (error) throw new Error(error.message)
}

/** Un producto guardado, una vez: varios usuarios pueden seguir el mismo. */
export interface GuardadoARevisar {
  page_id: string
  cluster_key: string
  country: string | null
  /** Ver la columna en la migración: re-estima sin re-clusterizar. */
  proporcion: number
}

/**
 * Cola del refresco: los nunca revisados primero, después los más viejos.
 * Deduplica por (page_id, cluster_key, country): una lectura sirve a todos los
 * usuarios que guardaron lo mismo.
 */
export async function getGuardadosARevisar(limit = 200): Promise<GuardadoARevisar[]> {
  const { data, error } = await getDb()
    .from('ph_guardados')
    .select('page_id,cluster_key,country,proporcion')
    .order('revisado_en', { ascending: true, nullsFirst: true })
    .limit(limit * 4)
  if (error) throw new Error(error.message)
  const vistos = new Map<string, GuardadoARevisar>()
  for (const r of (data ?? []) as GuardadoARevisar[]) {
    const k = `${r.page_id}|${r.cluster_key}|${r.country ?? ''}`
    if (!vistos.has(k)) vistos.set(k, r)
    if (vistos.size >= limit) break
  }
  return [...vistos.values()]
}

/**
 * Escribe la re-medición en TODAS las filas de ese producto (todos los usuarios).
 * `anuncios = null` = no se pudo leer: solo se marca la revisión, no se toca el
 * número ni `activo` — un fallo de red no es una baja.
 */
export async function saveRevisionGuardado(
  pageId: string, clusterKey: string, country: string | null, anuncios: number | null,
): Promise<void> {
  const patch: Record<string, unknown> = { revisado_en: new Date().toISOString() }
  if (anuncios !== null) {
    patch.anuncios_actuales = anuncios
    patch.activo = anuncios > 0
  }
  let q = getDb().from('ph_guardados').update(patch)
    .eq('page_id', pageId).eq('cluster_key', clusterKey)
  q = country === null ? q.is('country', null) : q.eq('country', country)
  const { error } = await q
  if (error) throw new Error(error.message)
}

// ─── TIENDAS (lo leído del destino del anuncio, para completar fichas) ────────
// Migración `20261014000003`. Una fila por producto, compartida entre usuarios.
// Vercel solo la PIDE (una fila, sin LLM ni browser); la lee y la redacta
// `apps/worker/scripts/completar-fichas.ts`.

export type EstadoTienda = 'pendiente' | 'procesando' | 'listo' | 'sin_datos' | 'error'

export interface TiendaRow {
  page_id: string
  cluster_key: string
  niche: string
  url: string | null
  anuncio_nombre: string | null
  anuncio_titulo: string | null
  anuncio_cuerpo: string | null
  estado: EstadoTienda
  motivo: string | null
  nombre: string | null
  problema: string | null
  beneficios: string[]
  publico: string | null
  fotos: string[]
  fuente: string | null
  intentos: number
  pedido_en: string
  reclamado_en: string | null
  procesado_en: string | null
}

/** Lo que la lectura de la tienda necesita del producto: su destino y su anuncio. */
export type FilaTienda = Pick<RawClusterRow, 'url' | 'product_name' | 'titulo' | 'cuerpo'>

/**
 * Encola la lectura de la tienda de un producto. Idempotente: si ya se pidió
 * (o ya se leyó), no hace nada — cada tienda se lee una sola vez.
 * La clave es la del ref (también `cluster_key = ''`, una fila de anunciante):
 * así el worker encuentra las fichas que nacieron de ese id.
 */
export async function pedirTienda(ref: ProductoRef, fila: FilaTienda): Promise<void> {
  const { error } = await getDb().from('ph_tiendas').upsert(
    {
      page_id: ref.pageId,
      cluster_key: ref.clusterKey,
      niche: ref.niche,
      url: fila.url ?? null,
      anuncio_nombre: fila.product_name ?? null,
      anuncio_titulo: fila.titulo ?? null,
      anuncio_cuerpo: fila.cuerpo ?? null,
    },
    { onConflict: 'page_id,cluster_key', ignoreDuplicates: true },
  )
  if (error) throw new Error(error.message)
}

/**
 * El producto PRINCIPAL de un anunciante en un nicho, para leer su tienda: el
 * cluster con el mismo nombre que la fila de anunciante o, si no, el de más
 * anuncios con destino. Hace falta cuando se sirven anunciantes
 * (`PH_SERVE_CLUSTERS` apagado): la fila de `ph_raw_products` no guarda el
 * destino del anuncio y el cluster sí. Un cluster `descartado` también vale
 * (medido 2026-10-14: un anunciante servido sin ningún cluster vivo): el
 * descarte es del serving, la tienda sigue siendo la misma.
 */
export async function productoPrincipal(niche: string, pageId: string, nombre: string | null): Promise<RawClusterRow | null> {
  const { data, error } = await getDb()
    .from('ph_raw_clusters').select('*')
    .eq('niche', niche).eq('page_id', pageId)
    .order('ad_count', { ascending: false })
    .limit(30)
  if (error) throw new Error(error.message)
  const filas = (data ?? []) as RawClusterRow[]
  const vivo = (f: RawClusterRow) => f.status !== 'descartado' && f.status !== 'inactivo'
  const n = nombre?.trim().toLowerCase()
  return (
    (n && filas.find((f) => f.url && f.product_name?.trim().toLowerCase() === n)) ||
    filas.find((f) => f.url && vivo(f)) ||
    filas.find((f) => f.url) ||
    null
  )
}

export async function getTienda(pageId: string, clusterKey: string): Promise<TiendaRow | null> {
  const { data, error } = await getDb()
    .from('ph_tiendas').select('*')
    .eq('page_id', pageId).eq('cluster_key', clusterKey)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return (data as TiendaRow | null) ?? null
}


// page_id es numérico: "|" no colisiona.
export const claveTienda = (pageId: string, clusterKey: string) => `${pageId}|${clusterKey}`

/** Estado de varias tiendas (para pintar "Completando desde la tienda…" en las fichas). */
export async function estadosDeTiendas(
  keys: { pageId: string; clusterKey: string }[],
): Promise<Map<string, EstadoTienda>> {
  if (!keys.length) return new Map()
  const { data, error } = await getDb()
    .from('ph_tiendas').select('page_id,cluster_key,estado')
    .in('page_id', [...new Set(keys.map((k) => k.pageId))])
  if (error) throw new Error(error.message)
  return new Map(
    ((data ?? []) as Pick<TiendaRow, 'page_id' | 'cluster_key' | 'estado'>[]).map((r) => [claveTienda(r.page_id, r.cluster_key), r.estado]),
  )
}


/** Worker: reclama la próxima tienda pendiente (atómico, ver la migración). */
export async function reclamarTienda(): Promise<TiendaRow | null> {
  const { data, error } = await getDb().rpc('ph_tiendas_reclamar')
  if (error) throw new Error(error.message)
  return ((data as TiendaRow[] | null) ?? [])[0] ?? null
}

/** Worker: cierra una tienda con lo que se leyó (o con el motivo de no poder). */
export async function guardarTienda(
  pageId: string,
  clusterKey: string,
  patch: Partial<Pick<TiendaRow, 'estado' | 'motivo' | 'nombre' | 'problema' | 'beneficios' | 'publico' | 'fotos' | 'fuente' | 'url'>>,
): Promise<void> {
  const { error } = await getDb()
    .from('ph_tiendas')
    .update({ ...patch, procesado_en: new Date().toISOString() })
    .eq('page_id', pageId).eq('cluster_key', clusterKey)
  if (error) throw new Error(error.message)
}

/** Worker: las fichas de TODOS los usuarios que nacieron de este producto. */
export interface FichaOrigenRow {
  id: string
  user_id: string
  nombre: string
  problema: string
  beneficios: string[]
  publico: string
  fotos: unknown
  sugeridos: string[]
}

export async function fichasDeProducto(pageId: string, clusterKey: string): Promise<FichaOrigenRow[]> {
  const { data, error } = await getDb()
    .from('fichas').select('id,user_id,nombre,problema,beneficios,publico,fotos,sugeridos')
    .eq('origen_page_id', pageId).eq('origen_cluster_key', clusterKey)
  if (error) throw new Error(error.message)
  return (data ?? []) as FichaOrigenRow[]
}

/** Worker: aplica a una ficha lo que dejó la tienda (`completarDesdeTienda`). */
export async function completarFicha(id: string, userId: string, patch: Record<string, unknown>): Promise<void> {
  const { error } = await getDb()
    .from('fichas').update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id).eq('user_id', userId)
  if (error) throw new Error(error.message)
}

/** Worker: reclama la próxima captura del clonador de forma atómica (ver migración 20261219000001). */
export async function reclamarCapturaClonador(): Promise<ClonadorSesionRow | null> {
  const { data, error } = await getDb().rpc('clonador_reclamar_captura')
  if (error) throw new Error(error.message)
  return ((data as ClonadorSesionRow[] | null) ?? [])[0] ?? null
}

/** Worker: guarda el resultado (o error) de una captura Playwright en `clonador_sessions`. */
export async function guardarCapturaClonador(
  id: string,
  patch: {
    captura_estado: 'lista' | 'error'
    captura?: CapturaPagina | null
    captura_error?: string | null
    titulo?: string
  },
): Promise<void> {
  const { error } = await getDb()
    .from('clonador_sessions')
    .update({ ...patch, actualizada_en: new Date().toISOString() })
    .eq('id', id)
  if (error) throw new Error(error.message)
}
