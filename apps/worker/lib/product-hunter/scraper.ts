import { chromium, type Page, type Response } from 'playwright'
import {
  seedKeywords,
  COUNTRIES,
  FALLBACK_COUNTRIES,
  MIN_CANDIDATES_BEFORE_FALLBACK,
} from '@ph/shared'
import { upsertProducts, upsertPePool, upsertWatchlist, updateNicheAfterScrape } from '@ph/shared'
import type { AdNode, CreativeSnippet } from '@ph/shared'
import { quickDiscard, goldenDiscard, isNearWinner } from './quick-discard'
import { isOffTopic } from './offtopic'
import { extractFromDom } from './dom-fallback'
import { prescore } from '@ph/shared'

// Re-export para consumidores externos (validate-pe.ts usa el tipo indirectamente)
export type { AdNode }

// ⚠️ Corre SOLO en GitHub Actions (necesita un browser real). Nunca en Vercel.
// Portado del scraper Python. Notas críticas conservadas:
//  - Meta Ads Library es una SPA React: se interceptan las respuestas GraphQL,
//    NO se parsea el DOM (excepto el "~X results" para el ad_count).
//  - NO se usa playwright-stealth: rompe el JS de la SPA (0 respuestas GraphQL).
//    Solo se oculta navigator.webdriver con un init script.

const NAV_TIMEOUT = 30_000
const WAIT_MS = 8_000
const SCROLL_WAIT = 1_500
// Pasadas de scroll por navegación (cada una ~SCROLL_WAIT carga más nodos).
// Configurable (plan 13 parte D) para experimentar nodos/búsqueda SIN cambiar el
// default 3 — subir vía PH_SCROLL_PASSES y comparar la métrica antes de fijarlo.
const SCROLL_PASSES = Math.max(1, Number(process.env.PH_SCROLL_PASSES ?? 3))

// Tope de respuestas GraphQL retenidas por navegación (cada una se bufferea entera
// con r.text()). Evita que una página muy paginada × PH_CONCURRENCY infle la RAM.
const MAX_GRAPHQL_RESPONSES = Math.max(1, Number(process.env.PH_MAX_GRAPHQL_RESPONSES ?? 40))

// Navegaciones en paralelo dentro del mismo browser context. Cada navegación
// gasta ~12s ESPERANDO (no CPU), así que N pages multiplican el throughput ~N×
// sin tocar los timings. ⚠️ La IP residencial es el recurso escaso: 3 es el
// balance entre velocidad y riesgo de que Meta sirva vacíos / bloquee la IP.
// Exportado: validate-pe.ts usa el mismo pool para sus búsquedas PE en vivo.
export const CONCURRENCY = Math.max(1, Number(process.env.PH_CONCURRENCY ?? 3))

// ─── Rate control: anti-bloqueo de Meta (P1) ─────────────────────────────────
// Meta hace soft-block por IP cuando el VOLUMEN de requests/tiempo sube (no por
// un request puntual). El daemon sostenido + más países/keywords es justo el
// perfil que castiga. Dos defensas, ambas en navigateAndCapture (choke point de
// TODA navegación — discovery Y validación PE, que comparten la IP del proceso):
//   1. Jitter: un delay aleatorio antes de cada navegación desincroniza las N
//      pages (sin esto, al arrancar disparan una ráfaga simultánea = el spike).
//   2. Cool-down: una navegación que vuelve SIN nodos (tras agotar GraphQL+DOM)
//      es la señal del throttle. Tras PH_ZERO_STREAK navegaciones-sin-nodos
//      consecutivas, pausa TODAS las pages PH_COOLDOWN_MS para que la IP se
//      enfríe; si sigue vacío, re-escala. La señal la alimentan los callers vía
//      noteNavResult (nodos post-fallback), NO navigateAndCapture (payload crudo
//      no distingue block de respuesta sin nodos). Una nav con nodos resetea la
//      racha. Todo configurable; 0 desactiva.
const JITTER_MS = Math.max(0, Number(process.env.PH_JITTER_MS ?? 500))
const ZERO_STREAK_LIMIT = Math.max(0, Number(process.env.PH_ZERO_STREAK ?? 8))
const COOLDOWN_MS = Math.max(0, Number(process.env.PH_COOLDOWN_MS ?? 90_000))
// Hard-abort: el cool-down de 90s NO des-bloquea un block persistente; re-sondear
// en loop mantiene la IP caliente y escala soft→hard (lección del 2026-06-18: el
// daemon sondeó una IP muerta 70+ min). Tras PH_MAX_COOLDOWNS cool-downs SIN
// recuperar (ninguna nav con nodos entre ellos), el controlador se declara
// persistentemente bloqueado → navigateAndCapture deja de navegar, el run aborta
// y el daemon duerme largo en vez de martillar. 0 = desactivado.
const MAX_COOLDOWNS = Math.max(0, Number(process.env.PH_MAX_COOLDOWNS ?? 3))

// Backstop a nivel run (P2): si una fracción ≥ PH_BLOCK_RATIO de las búsquedas del
// nicho quedó vacía tras GraphQL+DOM, el run está block-comprometido → scrapeNiche
// lo reporta y el pipeline saltea su validación PE (no fabricar escenario A con
// probes bloqueados) y re-encola el nicho. Marker-independiente: complementa el
// guard per-probe de pe-validation.ts, que sí depende del marcador "~results".
const BLOCK_RATIO = Math.min(1, Math.max(0, Number(process.env.PH_BLOCK_RATIO ?? 0.6)))
const MIN_SEARCHES_FOR_BLOCK = 8  // muestra mínima para juzgar (evita falsos en runs chicos)

// Pure (exportada para test): ¿el run quedó block-comprometido? Ratio de búsquedas
// vacías-tras-DOM ≥ umbral, con muestra mínima (runs chicos no se juzgan → false).
export function isBlockCompromised(
  searches: number,
  searchZeros: number,
  ratio = BLOCK_RATIO,
  minSearches = MIN_SEARCHES_FOR_BLOCK
): boolean {
  if (searches < minSearches) return false
  return searchZeros / searches >= ratio
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

// Factory (reloj inyectable para testear). `note()` registra el resultado de una
// navegación y dispara el cool-down; `gateMs()` devuelve cuántos ms falta esperar
// (decisión pura — el caller hace el sleep). Exportado solo para los tests.
export function makeRateController(opts: {
  streakLimit: number
  cooldownMs: number
  maxCooldowns?: number
  now?: () => number
}) {
  const now = opts.now ?? Date.now
  const enabled = opts.streakLimit > 0 && opts.cooldownMs > 0
  const maxCooldowns = Math.max(0, opts.maxCooldowns ?? 0)
  return {
    consecutiveZero: 0,
    coolDownUntil: 0,
    cooldownsWithoutRecovery: 0,   // cool-downs seguidos sin una nav con nodos entremedio
    persistentlyBlocked: false,    // hard-abort: ≥ maxCooldowns sin recuperar
    onCooldown: undefined as undefined | ((seconds: number) => void),
    onPersistentBlock: undefined as undefined | ((cooldowns: number) => void),
    note(payloads: number) {
      if (!enabled) return
      if (payloads > 0) {
        // Recuperación: una nav con nodos limpia tanto la racha como el contador
        // de cool-downs sin recuperar (la IP respondió → no está muerta).
        this.consecutiveZero = 0
        this.cooldownsWithoutRecovery = 0
        return
      }
      this.consecutiveZero++
      // Solo dispara si no estamos ya enfriando (evita que las N navs en vuelo
      // re-disparen). Resetea la racha: post-cooldown empieza limpio y, si sigue
      // bloqueado, vuelve a acumular → otro cool-down (escalado natural).
      if (this.consecutiveZero >= opts.streakLimit && now() >= this.coolDownUntil) {
        this.coolDownUntil = now() + opts.cooldownMs
        this.consecutiveZero = 0
        this.cooldownsWithoutRecovery++
        this.onCooldown?.(opts.cooldownMs / 1000)
        // Hard-abort: N cool-downs seguidos sin que ninguna nav recuperara nodos =
        // block persistente, no throttle transitorio. Una sola vez (latch).
        if (maxCooldowns > 0 && this.cooldownsWithoutRecovery >= maxCooldowns && !this.persistentlyBlocked) {
          this.persistentlyBlocked = true
          this.onPersistentBlock?.(this.cooldownsWithoutRecovery)
        }
      }
    },
    gateMs(): number {
      return Math.max(0, this.coolDownUntil - now())
    },
    isPersistentlyBlocked(): boolean {
      return this.persistentlyBlocked
    },
  }
}

// Controlador compartido por todo el proceso (singleton de módulo) — discovery y
// PE validation pegan a la misma IP, así que el cool-down las protege a ambas.
const rateControl = makeRateController({
  streakLimit: ZERO_STREAK_LIMIT,
  cooldownMs: COOLDOWN_MS,
  maxCooldowns: MAX_COOLDOWNS,
})
rateControl.onCooldown = (seconds) =>
  console.warn(
    `\n  ⏸ rate-control: ${ZERO_STREAK_LIMIT} navegaciones sin nodos seguidas (probable soft-block de Meta) — enfriando ${seconds}s`
  )
rateControl.onPersistentBlock = (cooldowns) =>
  console.error(
    `\n  🛑 rate-control: ${cooldowns} cool-downs seguidos sin recuperar — block PERSISTENTE. ` +
    `Abortando navegación (no seguir martillando la IP); el run aborta y el daemon duerme largo.`
  )

// Error que lanza navigateAndCapture cuando el controlador se declaró
// persistentemente bloqueado: corta TODA navegación posterior (discovery y PE)
// del proceso para no re-sondear una IP muerta. El caller (pipeline) lo detecta
// y emite el centinela PH_PERSISTENT_BLOCK para que el daemon enfríe.
export class PersistentBlockError extends Error {
  constructor() {
    super('PERSISTENT_BLOCK: navegación abortada (block persistente de Meta)')
    this.name = 'PersistentBlockError'
  }
}

// ¿El controlador (singleton del proceso) está persistentemente bloqueado?
export function isPersistentlyBlocked(): boolean {
  return rateControl.isPersistentlyBlocked()
}

// Ms que falta esperar por un cool-down activo. Solo para callers que navegan
// SIN pasar por navigateAndCapture (scrape-raw.ts, que lee el conteo del SSR
// inline y no necesita la espera+scrolls): sin consultar esto martillarían la
// IP justo mientras el resto del proceso está enfriando.
export function rateGateMs(): number {
  return rateControl.gateMs()
}

// Registra el resultado de UNA navegación para el cool-down. Se llama desde los
// callers con el conteo de nodos POST-fallback (no desde navigateAndCapture con
// el payload crudo): un soft-block puede devolver un payload no-vacío pero SIN
// nodos, que `captured.length` no detectaría; y un GraphQL-vacío recuperado por
// DOM (página renderizó = no bloqueada) NO debe contar como cero. nodes=0 tras
// agotar GraphQL+DOM = la señal real de block. Exportado para pe-validation.ts.
export function noteNavResult(nodeCount: number) {
  rateControl.note(nodeCount)
}

/**
 * Cuántas navegaciones seguidas volvieron sin nodos. 0 = la última trajo datos.
 *
 * Sirve para distinguir "me están bloqueando" de "este anunciante no se puede
 * leer": las dos cosas se ven igual mirando UNA respuesta, y se separan mirando
 * si las de al lado funcionan.
 */
export function rachaVacia(): number {
  return rateControl.consecutiveZero
}

// ─── Presupuesto de tiempo por nicho ──────────────────────────────────────────
// Las búsquedas traen cientos/miles de candidatos pero el análisis solo procesa
// PH_ANALYZE_LIMIT (50) por corrida — enriquecer la cola larga de candidatos
// débiles es trabajo perdido. Dos topes ($0, configurables; 0 = sin tope):

// Corta la Fase 1 discovery al juntar este nº de candidatos únicos (las
// keywords restantes mayormente traen duplicados). PE nunca se corta.
// Default 300 (plan 13 parte B): ventana amplia para más inventario; bajar por
// env en corridas con presupuesto de tiempo apretado.
const SEARCH_CAP = Math.max(0, Number(process.env.PH_SEARCH_CAP ?? 300))

// Solo el top-K de candidatos discovery (por señal de card, prescore P_w)
// recibe la navegación de enrich (~14s c/u). El resto se descarta.
// Default 150 (plan 13 parte B): ~3× el batch de análisis, deja margen para que
// el goldenDiscard post-enrich descarte sin quedarse corto de ganadores.
const ENRICH_LIMIT = Math.max(0, Number(process.env.PH_ENRICH_LIMIT ?? 150))

// Worker-pool de concurrencia acotada: cada page drena un índice compartido
// hasta agotar los items. Un fallo aislado no tumba el pool (PromiseSettled).
export async function runPool<T, R>(
  items: T[],
  pages: Page[],
  fn: (item: T, page: Page) => Promise<R>
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length)
  let next = 0
  await Promise.all(
    pages.map(async (page) => {
      while (true) {
        const i = next++
        if (i >= items.length) break
        try {
          results[i] = { status: 'fulfilled', value: await fn(items[i], page) }
        } catch (reason) {
          results[i] = { status: 'rejected', reason }
        }
      }
    })
  )
  return results
}

// ─── URLS ─────────────────────────────────────────────────────────────────────

export function searchUrl(keyword: string, country: string): string {
  const p = new URLSearchParams({
    active_status: 'active', ad_type: 'all', country,
    is_targeted_country: 'false', media_type: 'all',
    q: keyword, search_type: 'keyword_unordered',
  })
  return `https://www.facebook.com/ads/library/?${p}`
}

// `country` acota los anuncios a ese mercado. El RANGO del buscador se mide en el
// país del producto (agents/buscador-productos.md, "EL RANGO SE MIDE EN EL PAÍS
// DEL PRODUCTO"); 'ALL' es volumen mundial y sirve para creativos, no para rangos.
export function pageUrl(pageId: string, country = 'ALL'): string {
  const p = new URLSearchParams({
    active_status: 'active', ad_type: 'all', country,
    is_targeted_country: 'false', media_type: 'all', search_type: 'page',
    'sort_data[mode]': 'total_impressions', 'sort_data[direction]': 'desc',
    view_all_page_id: pageId,
  })
  return `https://www.facebook.com/ads/library/?${p}`
}

// ─── INTERCEPTOR GRAPHQL ──────────────────────────────────────────────────────

// Lee el total del DOM: Meta siempre renderiza "~X results" en texto visible.
async function readTotalFromDom(page: Page): Promise<number> {
  return page.evaluate(() => {
    const m = document.body.innerText.match(/~?([\d,]+)\s*results?/i)
    return m ? parseInt(m[1].replace(/,/g, ''), 10) : 0
  })
}

// La PRIMERA tanda de resultados no llega por GraphQL: viene embebida como JSON
// inline en <script type="application/json"> (payload Relay del SSR). En la vista
// de página con pocos ads no hay paginación → sin esto el enrich ve 0 nodos.
// La estructura interna es la misma (search_results_connection → collated_results),
// así que estos payloads se escanean con el mismo scanAdNodes.
async function readInlineAdData(page: Page): Promise<unknown[]> {
  const texts = await page.evaluate(() =>
    Array.from(document.querySelectorAll('script[type="application/json"]'))
      .map((s) => s.textContent ?? '')
      .filter((t) => t.includes('"ad_archive_id"') || t.includes('"search_results_connection"'))
  )
  const out: unknown[] = []
  for (const t of texts) {
    try { out.push(JSON.parse(t)) } catch { /* script no-JSON */ }
  }
  return out
}

// Busca el total exacto de ads del anunciante: search_results_connection.count.
// Más confiable que el "~X results" del DOM (que es aproximado).
export function findConnectionCount(obj: unknown, depth = 0): number | null {
  if (!obj || typeof obj !== 'object' || depth > 25) return null
  const o = obj as Record<string, unknown>
  const conn = o.search_results_connection as Record<string, unknown> | undefined
  if (conn && typeof conn.count === 'number') return conn.count
  for (const val of Object.values(o)) {
    if (val && typeof val === 'object') {
      const hit = findConnectionCount(val, depth + 1)
      if (hit !== null) return hit
    }
  }
  return null
}

// Reintentos de navegación: Meta/red dan errores transitorios (DNS
// ERR_NAME_NOT_RESOLVED, timeouts puntuales) en el runner residencial. Un par de
// reintentos con backoff recupera el candidato sin perderlo. Si agota los
// intentos, relanza el error para que el caller lo capture y siga con el siguiente.
const NAV_RETRIES = 2
const NAV_RETRY_WAIT = 3_000

async function gotoWithRetry(page: Page, url: string): Promise<void> {
  let lastErr: unknown
  for (let attempt = 0; attempt <= NAV_RETRIES; attempt++) {
    try {
      await page.goto(url, { timeout: NAV_TIMEOUT, waitUntil: 'domcontentloaded' })
      return
    } catch (e) {
      lastErr = e
      if (attempt < NAV_RETRIES) {
        const msg = e instanceof Error ? e.message.split('\n')[0] : String(e)
        console.error(`\n  [retry ${attempt + 1}/${NAV_RETRIES}] navegación falló (${msg}) — reintentando en ${NAV_RETRY_WAIT / 1000}s`)
        await page.waitForTimeout(NAV_RETRY_WAIT)
      }
    }
  }
  throw lastErr
}

// Colectamos los Response síncronamente y leemos el body DESPUÉS de navegar
// (evita race conditions; Playwright bufferea los bodies).
// `opts.scrollPasses` sobreescribe SCROLL_PASSES solo para esta navegación
// (segunda pasada de scrape-raw sobre los casos sin resolver: más scrolls = más
// anuncios en las páginas que paginan). Omitirlo = comportamiento de siempre.
export async function navigateAndCapture(
  page: Page,
  url: string,
  opts: { scrollPasses?: number } = {},
): Promise<unknown[]> {
  // Hard-abort: si el proceso ya se declaró persistentemente bloqueado, no
  // navegamos más — re-sondear sostiene el block. Fast-fail: cada tarea en vuelo
  // o pendiente lanza al instante, drenando el pool sin tocar la IP.
  if (rateControl.isPersistentlyBlocked()) throw new PersistentBlockError()
  // Rate control (P1): respeta un cool-down global activo y desincroniza las pages
  // con jitter antes de navegar. Ver la sección "Rate control" arriba.
  const cooldown = rateControl.gateMs()
  if (cooldown > 0) await sleep(cooldown)
  if (JITTER_MS) await sleep(Math.random() * JITTER_MS)

  const rawResponses: Response[] = []
  const collect = (r: Response) => {
    if (!r.url().includes('facebook.com/api/graphql')) return
    if (r.status() !== 200) return
    // ponytail: cap por-nav. Cada r.text() bufferea el body entero y N pages
    // navegan en paralelo (PH_CONCURRENCY) — sin tope, una página pesada infla
    // la RAM y contribuye a los OOM del daemon. 40 cubre ~3-5 scroll passes;
    // subir si una keyword legítima pagina más allá.
    if (rawResponses.length >= MAX_GRAPHQL_RESPONSES) return
    rawResponses.push(r)
  }

  page.on('response', collect)
  try {
    await gotoWithRetry(page, url)
    await page.waitForTimeout(WAIT_MS)
    const passes = Math.max(1, opts.scrollPasses ?? SCROLL_PASSES)
    for (let i = 0; i < passes; i++) {
      await page.keyboard.press('End')
      await page.waitForTimeout(SCROLL_WAIT)
    }
  } finally {
    page.off('response', collect)
  }

  const captured: unknown[] = []
  for (const r of rawResponses) {
    try {
      const text = await r.text()
      // Facebook prefija con "for(;;);" y manda múltiples JSON por línea (lfjson)
      const clean = text.replace(/^for\s*\(\s*;;\s*\)\s*;/, '').trim()
      for (const line of clean.split('\n')) {
        if (!line.trim()) continue
        try { captured.push(JSON.parse(line)) } catch { /* línea no-JSON */ }
      }
    } catch { /* body no legible */ }
  }

  // La primera tanda viene inline en el HTML, no por GraphQL (ver readInlineAdData)
  captured.push(...(await readInlineAdData(page).catch(() => [] as unknown[])))

  if (captured.length === 0) {
    const title = await page.title()
    console.error(`[DEBUG] 0 payloads (GraphQL+inline) — title="${title}" url=${page.url()}`)
  }

  // El cool-down NO se alimenta acá (payload crudo no distingue block de
  // contenido sin nodos): los callers llaman noteNavResult con el conteo de
  // nodos post-fallback. Ver la sección "Rate control".
  return captured
}

// ─── SCANNER DE NODOS ─────────────────────────────────────────────────────────

// Creativo compacto para raw_data (tipo en types.ts) — truncado para no inflar
// DB ni tokens del análisis
const MAX_CREATIVE_BODY = 300
const MAX_CREATIVES = 3

function extractSnapshot(o: Record<string, unknown>): Pick<AdNode, 'bodyText' | 'title' | 'ctaText' | 'linkUrl' | 'pageCategories'> {
  const snap = (o.snapshot ?? null) as Record<string, unknown> | null
  const body = (snap?.body ?? null) as Record<string, unknown> | null
  const cards = (Array.isArray(snap?.cards) ? snap?.cards : []) as Record<string, unknown>[]
  const card = cards[0] ?? null
  // body.text vive en snapshot.body; en ads carousel el texto está en cards[]
  const bodyText = (typeof body?.text === 'string' && body.text) || (typeof card?.body === 'string' && card.body) || null
  const title = (typeof snap?.title === 'string' && snap.title) || (typeof card?.title === 'string' && card.title) || null
  const ctaText = (typeof snap?.cta_text === 'string' && snap.cta_text) || (typeof card?.cta_text === 'string' && card.cta_text) || null
  const linkUrl = (typeof snap?.link_url === 'string' && snap.link_url) || (typeof card?.link_url === 'string' && card.link_url) || null
  const pageCategories = (Array.isArray(snap?.page_categories) ? snap.page_categories : [])
    .filter((c): c is string => typeof c === 'string')
  return { bodyText, title, ctaText, linkUrl, pageCategories }
}

// Resume los creativos únicos de un set de nodos (para raw_data.creatives)
export function summarizeCreatives(nodes: AdNode[]): CreativeSnippet[] {
  const seen = new Set<string>()
  const out: CreativeSnippet[] = []
  for (const n of nodes) {
    if (!n.bodyText && !n.title) continue
    const key = `${n.bodyText ?? ''}|${n.title ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      body: n.bodyText ? n.bodyText.slice(0, MAX_CREATIVE_BODY) : null,
      title: n.title,
      cta: n.ctaText,
      link: n.linkUrl,
    })
    if (out.length >= MAX_CREATIVES) break
  }
  return out
}

// Busca recursivamente nodos que parezcan anuncios. Soporta camelCase y snake_case.
// page_name y collation_count viven en el nodo padre (patrón collated_results de
// Meta) → se propagan a los nodos hijo.
export function scanAdNodes(
  obj: unknown,
  found: AdNode[] = [],
  parentPageId: string | null = null,
  parentPageName: string | null = null,
  parentCollationCount: number | null = null,
  depth = 0
): AdNode[] {
  if (!obj || typeof obj !== 'object' || depth > 25) return found
  const o = obj as Record<string, unknown>

  const adId = (o.adArchiveID ?? o.ad_archive_id) as string | number | undefined
  const pageId = (o.pageID ?? o.page_id ?? parentPageId) as string | number | null | undefined
  const pageName = (o.pageName ?? o.page_name ?? parentPageName ?? '') as string
  const startDate = (o.startDate ?? o.start_date) as number | undefined

  if (adId && pageId) {
    found.push({
      adArchiveID: String(adId),
      pageID: String(pageId),
      pageName,
      startDate: typeof startDate === 'number' ? startDate : null,
      collationCount: parentCollationCount,
      ...extractSnapshot(o),
    })
    return found
  }

  const ctxPageId = (o.page_id ?? o.pageID ?? parentPageId) as string | null
  const ctxPageName = (o.page_name ?? o.pageName ?? parentPageName) as string | null
  // collation_count / collationCount viven en el nodo "collated result" (mismo
  // nivel que page_id). Si no está en este nodo, se hereda del padre.
  const rawCollation = o.collation_count ?? o.collationCount
  const ctxCollationCount =
    typeof rawCollation === 'number' ? rawCollation : parentCollationCount

  for (const val of Object.values(o)) {
    if (Array.isArray(val)) {
      val.forEach((v) => scanAdNodes(v, found, ctxPageId, ctxPageName, ctxCollationCount, depth + 1))
    } else if (val && typeof val === 'object') {
      scanAdNodes(val, found, ctxPageId, ctxPageName, ctxCollationCount, depth + 1)
    }
  }
  return found
}

// ─── MÉTRICAS ─────────────────────────────────────────────────────────────────

interface ScrapeMetrics {
  searches: number
  zeroPayloads: number
  // Búsquedas vacías tras agotar GraphQL Y DOM-fallback (señal de block, P2): si
  // el DOM recuperó nodos la página renderizó (no bloqueada). Ratio alto sobre el
  // total de búsquedas = soft-block del run → el caller saltea la validación PE.
  searchZeros: number
  domFallbacks: number
  discarded: Record<string, number>
  enriched: number
  // Navegaciones que fallaron tras agotar los reintentos (búsqueda o enrich).
  navFailures: number
  // Presupuesto de tiempo: búsquedas no corridas por SEARCH_CAP, candidatos
  // discovery descartados por ENRICH_LIMIT, productos PE armados desde la card.
  searchesSkipped: number
  enrichSkipped: number
  peFromCard: number
}

function emptyMetrics(): ScrapeMetrics {
  return {
    searches: 0, zeroPayloads: 0, searchZeros: 0, domFallbacks: 0, discarded: {}, enriched: 0,
    navFailures: 0, searchesSkipped: 0, enrichSkipped: 0, peFromCard: 0,
  }
}

// ─── FASE 1: search → candidatos únicos ──────────────────────────────────────

interface Candidate {
  pageId: string
  pageName: string
  adId: string
  startDate: number | null
  keyword: string
  country: string
  // Datos ricos capturados en la búsqueda (fallback si el enrich no trae nodos)
  creatives: CreativeSnippet[]
  pageCategories: string[]
  // Ads count de la card del anunciante — para el quick discard de Etapa 1.
  // null cuando el payload no incluye el campo (conservador: pasa al enrich).
  collationCount: number | null
  // Nodos de anuncio que la búsqueda devolvió para esta página — proxy de
  // volumen cuando collationCount falta (ranking de enrich y ad_count PE).
  nodesSeen: number
}

// Devuelve TODOS los candidatos de esta búsqueda (un entry por página). El dedupe
// entre búsquedas se hace globalmente tras la Fase 1 (concurrencia-safe: no se
// puede compartir un Set con check-then-add a través de awaits concurrentes).
async function collectFromSearch(
  page: Page, keyword: string, country: string, metrics: ScrapeMetrics
): Promise<Omit<Candidate, 'keyword' | 'country'>[]> {
  metrics.searches++
  const responses = await navigateAndCapture(page, searchUrl(keyword, country))
  let adNodes = responses.flatMap((r) => scanAdNodes(r))

  if (adNodes.length === 0) {
    metrics.zeroPayloads++
    const fallback = await extractFromDom(page)
    if (fallback.length > 0) {
      metrics.domFallbacks++
      adNodes = fallback
    } else {
      // Ni GraphQL ni DOM → búsqueda realmente vacía o bloqueada (señal de block).
      metrics.searchZeros++
    }
  }
  noteNavResult(adNodes.length)  // cool-down: nodos post-fallback (0 = block real)

  // Agrupar nodos por página: una página puede aparecer con varios ads y los
  // creativos de todos suman señal para identificar el producto.
  const byPage = new Map<string, AdNode[]>()
  for (const node of adNodes) {
    const group = byPage.get(node.pageID) ?? []
    group.push(node)
    byPage.set(node.pageID, group)
  }

  const fresh: Omit<Candidate, 'keyword' | 'country'>[] = []
  for (const [pageId, group] of byPage) {
    const first = group[0]
    // collationCount: máximo entre los nodos del grupo (todos deberían tener el
    // mismo valor propagado del padre; max es defensivo para rarezas de schema).
    const collationCount = group.reduce<number | null>((max, n) => {
      if (n.collationCount === null) return max
      return max === null ? n.collationCount : Math.max(max, n.collationCount)
    }, null)
    fresh.push({
      pageId,
      pageName: first.pageName,
      adId: first.adArchiveID,
      startDate: first.startDate,
      creatives: summarizeCreatives(group),
      pageCategories: first.pageCategories,
      collationCount,
      nodesSeen: group.length,
    })
  }
  console.log(`  [${country}] "${keyword}" → ${fresh.length} páginas (${adNodes.length} nodos)`)
  return fresh
}

// ─── FASE 2: enriquecer candidato ────────────────────────────────────────────

interface EnrichedProduct {
  id: string
  niche: string
  page_id: string
  name: string
  raw_data: Record<string, unknown>
}

// Señal de calidad desde la card de búsqueda (sin navegar): mismo P_w del
// análisis, con collationCount (o nodos vistos como proxy débil) y startDate.
function cardSignal(c: Candidate): number {
  const adCount = c.collationCount ?? Math.min(c.nodesSeen, 20)
  const daysRunning = c.startDate
    ? Math.max(0, Math.floor(Date.now() / 1000 / 86_400 - c.startDate / 86_400))
    : null
  return prescore({ ad_count: adCount, days_running: daysRunning })
}

// Producto construido SOLO con datos de la card (sin visitar la página del
// anunciante). Para el pool PE: el matching de competidores usa nombre/creativos
// (ya capturados en búsqueda) y validate-pe trae los counts en vivo después —
// la navegación de enrich por anunciante PE era redundante (~14s c/u).
function productFromCard(c: Candidate, niche: string): EnrichedProduct | null {
  if (!c.adId) return null
  const adCount = c.collationCount ?? c.nodesSeen
  let daysRunning: number | null = null
  let oldestDate: string | null = null
  if (c.startDate) {
    oldestDate = new Date(c.startDate * 1000).toISOString().split('T')[0]
    daysRunning = Math.floor((Date.now() - c.startDate * 1000) / 86_400_000)
  }
  return {
    id: c.adId,
    niche,
    page_id: c.pageId,
    name: c.pageName,
    raw_data: {
      page_id: c.pageId,
      ad_id: c.adId,
      advertiser_name: c.pageName,
      ad_count: adCount,
      days_running: daysRunning,
      oldest_date: oldestDate,
      found_keyword: c.keyword,
      found_country: c.country,
      page_categories: c.pageCategories,
      creatives: c.creatives,
      source: 'search-card',
    },
  }
}

async function enrichCandidate(
  page: Page, c: Candidate, niche: string, metrics: ScrapeMetrics
): Promise<EnrichedProduct | null> {
  const responses = await navigateAndCapture(page, pageUrl(c.pageId))
  // page_id conocido se propaga como parent: en la vista de página algunos
  // payloads no repiten page_id por nodo.
  let adNodes = responses.flatMap((r) => scanAdNodes(r, [], c.pageId, c.pageName))
    .filter((n) => n.pageID === c.pageId)

  let usedDomFallback = false
  if (adNodes.length === 0) {
    metrics.zeroPayloads++
    const fallback = await extractFromDom(page)
    // En la vista de página solo hay un anunciante; si el DOM extrae exactamente
    // una página, la mapeamos al candidato que estamos enriqueciendo.
    const relevant = fallback.length === 1
      ? fallback.map((n) => ({ ...n, pageID: c.pageId, pageName: c.pageName }))
      : fallback.filter((n) => n.pageID === c.pageId)
    if (relevant.length > 0) {
      metrics.domFallbacks++
      usedDomFallback = true
      adNodes = relevant
    }
  }
  noteNavResult(adNodes.length)  // cool-down: nodos post-fallback (0 = block real)

  // Total exacto del payload (search_results_connection.count) > DOM "~X" > nodos
  const exactCount = responses.map((r) => findConnectionCount(r)).find((n) => n !== null) ?? null
  const adCount = exactCount ?? (await readTotalFromDom(page)) ?? adNodes.length

  let daysRunning: number | null = null
  let oldestDate: string | null = null
  const timestamps = adNodes
    .map((n) => n.startDate)
    .filter((d): d is number => typeof d === 'number' && d > 0)
    .map((d) => d * 1000)

  const source = timestamps.length ? Math.min(...timestamps) : (c.startDate ? c.startDate * 1000 : null)
  if (source) {
    oldestDate = new Date(source).toISOString().split('T')[0]
    daysRunning = Math.floor((Date.now() - source) / 86_400_000)
  }

  const adId = c.adId || adNodes[0]?.adArchiveID || null
  if (!adId) { console.log(`  ${c.pageId} ${c.pageName} → sin ad_id, omitido`); return null }

  // Creativos: los de la página del anunciante (más completos) o los de la búsqueda
  const creatives = summarizeCreatives(adNodes)
  const finalCreatives = creatives.length ? creatives : c.creatives
  const pageCategories = adNodes.find((n) => n.pageCategories.length)?.pageCategories ?? c.pageCategories

  console.log(`  ✓ ${c.pageName} → ${adCount} ads · ${daysRunning ?? '?'} días · ${finalCreatives.length} creativos`)
  metrics.enriched++
  return {
    id: adId,
    niche,
    page_id: c.pageId,
    name: c.pageName,
    raw_data: {
      page_id: c.pageId,
      ad_id: adId,
      advertiser_name: c.pageName,
      ad_count: adCount,
      days_running: daysRunning,
      oldest_date: oldestDate,
      found_keyword: c.keyword,
      found_country: c.country,
      page_categories: pageCategories,
      creatives: finalCreatives,
      // collationCount de la card del anunciante — numerador del filtro anti-catálogo.
      // null si el payload de búsqueda no incluyó el campo.
      main_product_ad_count: c.collationCount,
      ...(usedDomFallback ? { source: 'dom-fallback' } : {}),
    },
  }
}

// ─── MAIN ─────────────────────────────────────────────────────────────────────

// Setup compartido del browser. Crea `pageCount` pages en un mismo context
// (comparten sesión/cookies; cada page navega y captura GraphQL de forma
// independiente). ⚠️ NO usar playwright-stealth — rompe la SPA de Meta. Solo
// ocultar webdriver.
// ─── Proxy + media-blocking (deploy con IP residencial/ISP) ──────────────────
// El scraper DEBE salir por un proxy ISP/residencial (PH_PROXY) — las IPs de
// datacenter las bloquea Meta (origen del daemon muerto en el VPS). Formato:
// "host:port:user:pass" (lista) o "http://user:pass@host:port".
export interface ProxyConfig { server: string; username?: string; password?: string }

export function parseProxyEnv(): ProxyConfig | undefined {
  const raw = (process.env.PH_PROXY ?? '').trim()
  if (raw) {
    if (raw.includes('://')) {
      const u = new URL(raw)
      return {
        server: `${u.protocol}//${u.host}`,
        username: u.username ? decodeURIComponent(u.username) : undefined,
        password: u.password ? decodeURIComponent(u.password) : undefined,
      }
    }
    const [host, port, user, pass] = raw.split(':')
    if (host && port) return { server: `http://${host}:${port}`, username: user, password: pass }
  }
  if (process.env.PROXY_SERVER) {
    return { server: process.env.PROXY_SERVER, username: process.env.PROXY_USERNAME, password: process.env.PROXY_PASSWORD }
  }
  return undefined
}

// Media-blocking (PH_BLOCK_MEDIA, default ON; '0' lo apaga). Aborta imágenes/
// video/audio/fuentes a nivel de RED vía CDP Network.setBlockedURLs — NO con
// page.route('**/*'), que desactiva el cache HTTP y termina gastando MÁS banda
// (re-baja los bundles JS por navegación; medido). setBlockedURLs preserva cache.
// NO bloquea CSS/JS (la SPA y el marcador "~X results" dependen de ellos).
// Beneficio en KVM2 (2 vCPU): menos RAM/CPU por page (sin decode de imágenes) →
// el cuello de botella sube, habilitando más concurrencia.
const BLOCK_MEDIA = process.env.PH_BLOCK_MEDIA !== '0'
const BLOCKED_MEDIA_URLS = [
  '*.jpg*', '*.jpeg*', '*.png*', '*.gif*', '*.webp*', '*.bmp*', '*.ico*', '*.svg*',
  '*.mp4*', '*.webm*', '*.m4v*', '*.mov*', '*.avi*', '*.mkv*',
  '*.mp3*', '*.m4a*', '*.aac*', '*.ogg*',
  '*.woff*', '*.woff2*', '*.ttf*', '*.otf*', '*.eot*',
]

async function applyMediaBlock(page: Page): Promise<void> {
  const client = await page.context().newCDPSession(page)
  await client.send('Network.enable')
  await client.send('Network.setBlockedURLs', { urls: BLOCKED_MEDIA_URLS })
}

/**
 * Le pega un id de sesión distinto a la credencial del proxy, para que cada
 * page salga por una IP RESIDENCIAL distinta.
 *
 * ⚠️ SIN ESTO, CONCURRENCIA > 1 CONCENTRA TODO EN UNA SOLA IP y Meta la bloquea
 * igual que a la IP directa. Medido el 2026-08-28 con IPRoyal: 5 requests
 * seguidos de la misma page salen por la MISMA IP (el keep-alive del browser
 * reusa la conexión), así que conc 3 le daba tres flujos concurrentes a un solo
 * domicilio. A conc 3 el barrido abortaba a las 24 filas; a conc 1 completaba.
 *
 * El formato `_session-<id>` es el de IPRoyal, por eso el guard por host: en
 * otro proveedor la credencial se manda intacta en vez de romper la auth.
 * `PH_PROXY_NO_SESSION=1` lo desactiva.
 */
function conSesion(proxy: ProxyConfig, i: number): ProxyConfig {
  if (process.env.PH_PROXY_NO_SESSION === '1') return proxy
  if (!/iproyal/i.test(proxy.server) || !proxy.password) return proxy
  if (/_session-/i.test(proxy.password)) return proxy   // ya la trae puesta
  const id = `${Date.now().toString(36)}${i}`
  return { ...proxy, password: `${proxy.password}_session-${id}` }
}

export async function launchScraperContext(pageCount = 1) {
  const proxy = parseProxyEnv()
  console.log(
    `[scraper] proxy: ${proxy ? proxy.server : '⚠ NINGUNO (IP directa — Meta bloqueará)'}` +
      ` · media-block: ${BLOCK_MEDIA ? 'on' : 'off'} · conc: ${pageCount}`,
  )
  const browser = await chromium.launch({
    headless: true,
    ...(proxy ? { proxy } : {}),
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-blink-features=AutomationControlled'],
  })
  // Si la creación de context/pages falla a media (ej. newPage en la page 2+), el
  // browser ya lanzado quedaría huérfano → Chromium zombie acumulándose en el daemon
  // 24/7 (OOM). Cerrar antes de propagar.
  try {
    // UN CONTEXT POR PAGE, no un context con N pages: el proxy se configura por
    // context, así que compartirlo mandaría todas las pages por la misma IP.
    // Cada context tiene además su propio tarro de cookies, que es lo coherente
    // — la sesión de cada page la estableció SU IP.
    const pages: Page[] = []
    for (let i = 0; i < Math.max(1, pageCount); i++) {
      const context = await browser.newContext({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
        locale: 'es-419',
        timezoneId: 'America/Lima',
        viewport: { width: 1366, height: 768 },
        ...(proxy ? { proxy: conSesion(proxy, i) } : {}),
      })
      await context.addInitScript(() => {
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined })
      })
      const page = await context.newPage()
      if (BLOCK_MEDIA) await applyMediaBlock(page)
      pages.push(page)
    }
    return { browser, pages }
  } catch (err) {
    await browser.close().catch(() => {})
    throw err
  }
}

// Wrapper de una sola page (validación PE en vivo, debug-graphql).
export async function launchScraperBrowser() {
  const { browser, pages } = await launchScraperContext(1)
  return { browser, page: pages[0] }
}

export interface ScrapeOptions {
  // Keywords a buscar. Default: seed estático del nicho, o el nicho a secas.
  // scripts/scrape.ts pasa aquí las keywords expandidas (DB/LLM).
  keywords?: string[]
  // Países a recorrer. Default: LATAM+PE con fallback automático a US/ES si la
  // pasada inicial junta pocos candidatos. Pasar países explícitos (ej. solo
  // US/ES en la pasada de garantía) desactiva el fallback interno.
  countries?: readonly string[]
}

// Resultado del scrape de un nicho. `blocked` (P2): el run quedó block-comprometido
// (ratio alto de búsquedas vacías) → el caller debe saltear la validación PE y
// re-encolar. `saved`: productos que cumplieron reglas de oro y se persistieron.
export interface ScrapeResult {
  blocked: boolean
  saved: number
  // Hard-abort: el proceso quedó persistentemente bloqueado durante este nicho
  // (≥ PH_MAX_COOLDOWNS cool-downs sin recuperar). El caller debe abortar el
  // bloque entero — los nichos restantes compartirían la IP muerta.
  persistentBlock: boolean
}

export async function scrapeNiche(niche: string, opts: ScrapeOptions = {}): Promise<ScrapeResult> {
  const keywords = opts.keywords ?? seedKeywords(niche) ?? [niche]
  const countries = opts.countries ?? COUNTRIES
  const useFallback = !opts.countries
  console.log(`\nNiche: "${niche}"  |  ${keywords.length} keywords · concurrencia ${CONCURRENCY}: ${keywords.join(', ')}\n`)

  const { browser, pages } = await launchScraperContext(CONCURRENCY)
  const metrics = emptyMetrics()

  // Recorre país×keyword en paralelo (pool de pages) y devuelve los candidatos
  // con su keyword/country. Los fallos por búsqueda se cuentan, no abortan.
  // `cap` > 0: corta al juntar ese nº de páginas únicas (las keywords restantes
  // mayormente traen duplicados) — se procesa por chunks para poder frenar.
  async function searchCountries(countriesToSearch: readonly string[], cap = 0): Promise<Candidate[]> {
    // Intercalado keyword×país (no país×keywords): así el SEARCH_CAP corta
    // keywords tardías cubriendo TODOS los países de las primeras, en vez de
    // llenarse con un país y dejar los demás sin correr (bug visto en rodilla:
    // el cap se llenó con MX y CO nunca corrió).
    const tasks = keywords.flatMap((keyword) =>
      countriesToSearch.map((country) => ({ keyword, country }))
    )
    const out: Candidate[] = []
    const uniquePages = new Set<string>()
    const chunkSize = pages.length * 2

    for (let start = 0; start < tasks.length; start += chunkSize) {
      const chunk = tasks.slice(start, start + chunkSize)
      const settled = await runPool(chunk, pages, async ({ keyword, country }, page) => {
        const found = await collectFromSearch(page, keyword, country, metrics)
        return found.map((f) => ({ ...f, keyword, country }))
      })
      for (let i = 0; i < settled.length; i++) {
        const r = settled[i]
        if (r.status === 'fulfilled') {
          out.push(...r.value)
          for (const c of r.value) uniquePages.add(c.pageId)
        } else {
          metrics.navFailures++
          const msg = r.reason instanceof Error ? r.reason.message.split('\n')[0] : String(r.reason)
          console.log(`✗ búsqueda falló [${chunk[i].country}] "${chunk[i].keyword}": ${msg}`)
        }
      }
      if (cap > 0 && uniquePages.size >= cap) {
        const remaining = tasks.length - start - chunk.length
        if (remaining > 0) {
          metrics.searchesSkipped += remaining
          console.log(`  ⏹ tope de búsqueda: ${uniquePages.size} candidatos únicos ≥ ${cap} — ${remaining} búsquedas omitidas`)
        }
        break
      }
    }
    return out
  }

  // Dedupe global por pageId (concurrencia-safe: no compartimos Set entre awaits).
  // Mantiene el primer hit de cada página.
  function dedupe(cands: Candidate[]): Candidate[] {
    const byPage = new Map<string, Candidate>()
    for (const c of cands) if (!byPage.has(c.pageId)) byPage.set(c.pageId, c)
    return [...byPage.values()]
  }

  try {
    console.log('─── Fase 1: recolectando candidatos ───')
    // Discovery con tope (SEARCH_CAP); PE SIEMPRE completo — es el pool de
    // competidores locales y no se sacrifica por presupuesto de tiempo.
    const discoveryCountries = countries.filter((c) => c !== 'PE')
    const includePe = countries.includes('PE')
    let candidates = dedupe(await searchCountries(discoveryCountries, SEARCH_CAP))
    if (includePe) {
      candidates = dedupe([...candidates, ...(await searchCountries(['PE']))])
    }

    // Fallback del modelo original: si LATAM no dio suficiente data, ampliar
    // a US/ES con las mismas keywords (se re-deduplica el total acumulado).
    if (useFallback && candidates.length < MIN_CANDIDATES_BEFORE_FALLBACK) {
      console.log(
        `\nSolo ${candidates.length} candidatos en LATAM (<${MIN_CANDIDATES_BEFORE_FALLBACK}) — ampliando a ${FALLBACK_COUNTRIES.join(', ')}`
      )
      candidates = dedupe([...candidates, ...(await searchCountries(FALLBACK_COUNTRIES, SEARCH_CAP))])
    }
    console.log(`\nTotal candidatos únicos: ${candidates.length}\n`)

    // ── Etapa 1: descarte rápido desde la card ────────────────────────────────
    // Replica el filtro pre-enrich del agente original: solo los candidatos que
    // superan el umbral de volumen (≥40 ads) y antigüedad (≥10 días) pasan a
    // la Fase 2. Los servicios se descartan siempre. Los PE no se descartan
    // (son el pool de competidores locales y siempre se enriquecen).
    console.log('─── Etapa 1: descarte rápido ───')
    const toEnrich: Candidate[] = []
    for (const c of candidates) {
      const reason = quickDiscard({
        pageName: c.pageName,
        pageCategories: c.pageCategories,
        collationCount: c.collationCount,
        startDate: c.startDate,
        foundCountry: c.country,
      })
      if (reason) {
        metrics.discarded[reason] = (metrics.discarded[reason] ?? 0) + 1
      } else {
        toEnrich.push(c)
      }
    }
    const discardSummary = Object.entries(metrics.discarded)
      .map(([k, v]) => `${k}=${v}`)
      .join(', ') || 'ninguno'
    console.log(
      `  ${candidates.length - toEnrich.length} descartados (${discardSummary}) · ${toEnrich.length} pasan al enrich\n`
    )

    console.log('─── Fase 2: enriqueciendo candidatos ───')
    const products: EnrichedProduct[] = []
    const watchlist: (EnrichedProduct & { reason: string })[] = []

    // Pool PE → tabla ph_pe_pool, directo desde la card y SIN visitar la página.
    // ⚠️ REGLA DE ORO: un anunciante PE NUNCA entra a ph_products — solo
    // alimenta el matching de competencia. validate-pe trae counts en vivo.
    const peRows = toEnrich
      .filter((c) => c.country === 'PE')
      .map((c) => productFromCard(c, niche))
      .filter((p): p is EnrichedProduct => p !== null)
    if (peRows.length) {
      await upsertPePool(peRows)
      metrics.peFromCard = peRows.length
      console.log(`  ${peRows.length} anunciantes PE → pool de competidores (ph_pe_pool, 0 navegaciones)`)
    }

    // Discovery: solo el top-K por señal de card merece la navegación de
    // enrich — el análisis procesa 50/corrida; la cola débil es tiempo perdido.
    const ranked = toEnrich
      .filter((c) => c.country !== 'PE')
      .sort((a, b) => cardSignal(b) - cardSignal(a))
    const toVisit = ENRICH_LIMIT > 0 ? ranked.slice(0, ENRICH_LIMIT) : ranked
    metrics.enrichSkipped = ranked.length - toVisit.length
    if (metrics.enrichSkipped > 0) {
      console.log(`  ⏹ tope de enrich: ${toVisit.length} de ${ranked.length} candidatos (top por señal de card) — ${metrics.enrichSkipped} omitidos`)
    }

    // Enrich en paralelo (pool de pages). Se guarda en lotes al cerrar el nicho
    // (los nichos previos del --all ya quedaron salvados vía updateNicheAfterScrape).
    const settled = await runPool(toVisit, pages, (c, page) => enrichCandidate(page, c, niche, metrics))
    for (let i = 0; i < settled.length; i++) {
      const r = settled[i]
      if (r.status === 'fulfilled') {
        if (!r.value) continue
        // ⚠️ REGLAS DE ORO (Etapa 2): con los datos EXACTOS del enrich, el
        // filtro es estricto — <40 ads, <10 días o antigüedad desconocida
        // NUNCA se guardan en ph_products (requisito explícito del usuario).
        const raw = r.value.raw_data as { ad_count: number; days_running: number | null; main_product_ad_count?: number | null; found_keyword: string; creatives?: Array<{ body: string | null; title: string | null; cta: string | null; link: string | null }> }
        // Off-topic (determinista, $0): solapamiento léxico nulo con el nicho → NO
        // entra a ph_products. Antes este check corría post-write en analysis-runner
        // y dejaba la fila basura en la DB; ahora se descarta pre-write.
        if (isOffTopic(r.value.name, raw.creatives ?? [], niche, raw.found_keyword)) {
          metrics.discarded.offtopic = (metrics.discarded.offtopic ?? 0) + 1
          console.log(`  ⊘ ${r.value.name} → off-topic (sin solapamiento con "${niche}")`)
          continue
        }
        const reason = goldenDiscard(raw.ad_count, raw.days_running, raw.main_product_ad_count)
        if (reason) {
          metrics.discarded[`oro_${reason}`] = (metrics.discarded[`oro_${reason}`] ?? 0) + 1
          // Casi-ganador (plan 13 E): tracción suficiente → a la watchlist para
          // re-chequear, en vez de perderlo. El cron lo promueve si madura.
          if (isNearWinner(raw.ad_count, raw.days_running)) {
            watchlist.push({ ...r.value, reason: `oro_${reason}` })
          }
          console.log(`  ⊘ ${r.value.name} → ${raw.ad_count} ads · ${raw.days_running ?? '?'} días — regla de oro (${reason})`)
        } else {
          products.push(r.value)
        }
      } else {
        metrics.navFailures++
        const c = toVisit[i]
        const msg = r.reason instanceof Error ? r.reason.message.split('\n')[0] : String(r.reason)
        console.log(`✗ enrich falló (${c.pageId} ${c.pageName}): ${msg}`)
      }
    }

    const SAVE_BATCH = 15
    let saved = 0
    for (let i = 0; i < products.length; i += SAVE_BATCH) {
      const batch = products.slice(i, i + SAVE_BATCH)
      await upsertProducts(batch)
      saved += batch.length
    }

    // Casi-ganadores → watchlist (plan 13 E): inventario futuro, se promueven
    // cuando maduran (scripts/recheck-watchlist.ts en el cron).
    if (watchlist.length) await upsertWatchlist(watchlist)

    // ── Resumen de métricas (visible en logs de Actions) ──────────────────────
    // Recalculado al final: incluye los descartes de regla de oro (oro_*) de Fase 2.
    const finalDiscardSummary = Object.entries(metrics.discarded)
      .map(([k, v]) => `${k}=${v}`)
      .join(', ') || 'ninguno'
    const discardedTotal = Object.values(metrics.discarded).reduce((a, b) => a + b, 0)
    console.log(
      `\n─── Métricas [${niche}] ───\n` +
      `  búsquedas: ${metrics.searches} (omitidas por tope: ${metrics.searchesSkipped}) | 0-payloads: ${metrics.zeroPayloads} | vacías-tras-DOM: ${metrics.searchZeros} | fallback-DOM: ${metrics.domFallbacks}\n` +
      `  descartados: ${discardedTotal} (${finalDiscardSummary})\n` +
      `  enriquecidos: ${metrics.enriched} | PE al pool: ${metrics.peFromCard} | omitidos por tope: ${metrics.enrichSkipped} | navegaciones fallidas: ${metrics.navFailures}\n` +
      `  guardados en ph_products (cumplen reglas de oro): ${products.length} | a watchlist (casi-ganadores): ${watchlist.length}`
    )

    if (saved > 0) {
      await updateNicheAfterScrape(niche, saved)
      console.log(`\n✓ ${saved} productos guardados para "${niche}"`)
    } else {
      // update-only (como con productos): marca active + last_scraped sin tocar
      // priority ni crear la fila. Antes upsertNiche(active) no seteaba
      // last_scraped → el nicho sin productos reentraba a la cola de inmediato.
      await updateNicheAfterScrape(niche, 0)
      console.log(`\nSin productos encontrados para "${niche}"`)
    }

    // Backstop P2: ¿run block-comprometido? (ratio de búsquedas vacías tras DOM).
    const blocked = isBlockCompromised(metrics.searches, metrics.searchZeros)
    if (blocked) {
      const pct = Math.round((metrics.searchZeros / metrics.searches) * 100)
      console.warn(
        `  ⚠ run block-comprometido: ${metrics.searchZeros}/${metrics.searches} búsquedas vacías ` +
        `(${pct}% ≥ ${Math.round(BLOCK_RATIO * 100)}%) — el pipeline saltea su validación PE y re-encola`
      )
    }
    return { blocked, saved, persistentBlock: isPersistentlyBlocked() }
  } finally {
    await browser.close()
  }
}
