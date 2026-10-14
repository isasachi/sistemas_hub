// Scraper del buscador de productos — MOTOR PRINCIPAL desde 2026-08-05.
//   npx tsx scripts/scrape-raw.ts --niche rodilla
//   npx tsx scripts/scrape-raw.ts --all          (cola ph_raw_niches, bloque de N)
//
// Dos fases:
//   1. Descubrimiento — keywords × países, igual que el buscador normal. Único
//      filtro: producto físico (se descartan servicios vía isLikelyService). NO
//      hay reglas de oro: PE y los anunciantes chicos también se guardan.
//   2. Enrich LIVIANO del top-K por presencia — una navegación por anunciante
//      SOLO para leer su total de anuncios activos.
//
// Por qué la fase 2 existe (medido 2026-07-30): la página de búsqueda NO trae
// el total de anuncios del anunciante, ni por GraphQL ni en el DOM renderizado
// (son la misma fuente SSR). Lo único que hay ahí es `collation_count` = ads que
// comparten un creativo (45 de 55 valen 1) y el "~N resultados" de la búsqueda
// entera. El total real solo existe en la página del anunciante.
//
// Por qué es barata: el conteo viene en el JSON inline del SSR y aparece a
// ~1,4s de cargar — no hacen falta los 8s de espera + 3 scrolls de
// navigateAndCapture (eso es para juntar creativos, que acá no se usan). ~2s por
// anunciante en vez de ~15s. Un fetch plano NO sirve: Meta responde 403.
//
// Sin LLM en ninguna fase: keywords de cache/seed, cero análisis. Escribe SOLO
// en ph_raw_products / ph_raw_niches.
//
// Se corre a mano (no hay daemon). Después de esto, verify-products.ts aplica
// las tres reglas sobre lo que quedó 'pendiente'.
//
// ⚠️ NO correrlo en paralelo con el refresco de 48h ni con otra instancia: cada
// proceso tiene su PROPIO rate-control singleton, así que sumarían volumen
// sobre la misma IP — el gatillo del soft-block de Meta.
import './bootstrap' // env + polyfill WebSocket — debe ir primero
import type { Page } from 'playwright'
import {
  launchScraperContext,
  navigateAndCapture,
  scanAdNodes,
  searchUrl,
  pageUrl,
  runPool,
  noteNavResult,
  isPersistentlyBlocked,
  rateGateMs,
  PersistentBlockError,
  CONCURRENCY,
} from '../lib/product-hunter/scraper'
import { extractFromDom } from '../lib/product-hunter/dom-fallback'
import { isLikelyService } from '../lib/product-hunter/competitors'
import { fetchAdCount } from '../lib/product-hunter/ad-count'
import {
  COUNTRIES,
  seedKeywords,
  getNicheStatus,
  getRawNichesToRefresh,
  updateRawNicheAfterScrape,
  upsertRawProducts,
  isBlocked,
  descubrimientoSignal,
} from '@ph/shared'

const NICHE_BATCH = Math.max(1, Number(process.env.PH_RAW_BATCH ?? 5))
// Tope de keywords por nicho y por corrida (0 = sin tope). Acota el nº de
// navegaciones: keywords × países. Sin rotación — cada run usa las mismas.
const KEYWORD_LIMIT = Math.max(0, Number(process.env.PH_RAW_KEYWORDS ?? 15))
// Anunciantes que reciben la navegación de conteo, rankeados por presencia en
// las búsquedas. 300 = mismo orden que PH_ENRICH_LIMIT del daemon: el descubrimiento
// devuelve >1000 por nicho y enriquecerlos todos triplicaría el volumen de
// requests sobre la misma IP residencial. 0 = sin tope (no recomendado).
const ENRICH_LIMIT = Math.max(0, Number(process.env.PH_RAW_ENRICH_LIMIT ?? 300))
// Ventana de polling del conteo inline (medido: aparece a ~1,4s).
const COUNT_TIMEOUT_MS = Math.max(2_000, Number(process.env.PH_RAW_COUNT_TIMEOUT ?? 10_000))
const JITTER_MS = Math.max(0, Number(process.env.PH_JITTER_MS ?? 500))

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

interface Candidate {
  pageId: string
  pageName: string
  adId: string | null
  country: string
  keyword: string
  title: string | null
  body: string | null
  categories: string[]
  nodesSeen: number   // presencia acumulada en las búsquedas → ranking del enrich
  startDate: number | null  // unix del anuncio más viejo visto de este anunciante
}

// Keywords SIN LLM: cache del nicho en ph_niches (solo lectura) → seed estático
// → el nicho a secas. resolveKeywords() NO se usa acá: cae a Haiku en cache miss.
async function keywordsFor(niche: string): Promise<string[]> {
  const row = await getNicheStatus(niche).catch(() => null)
  const all = row?.keywords?.length ? row.keywords : (seedKeywords(niche) ?? [niche])
  return KEYWORD_LIMIT ? all.slice(0, KEYWORD_LIMIT) : all
}

async function scrapeRawNiche(niche: string): Promise<void> {
  const keywords = await keywordsFor(niche)
  console.log(`\nNicho "${niche}" — ${keywords.length} keywords × ${COUNTRIES.length} países · conc ${CONCURRENCY}`)

  const { browser, pages } = await launchScraperContext(CONCURRENCY)
  const byPage = new Map<string, Candidate>()
  let searches = 0
  let zeros = 0
  let services = 0
  const noFisicos = new Set<string>()

  try {
    // ── Fase 1: descubrimiento ────────────────────────────────────────────────
    const tasks = keywords.flatMap((keyword) => COUNTRIES.map((country) => ({ keyword, country })))
    const settled = await runPool(tasks, pages, async ({ keyword, country }, page: Page) => {
      searches++
      const responses = await navigateAndCapture(page, searchUrl(keyword, country))
      let nodes = responses.flatMap((r) => scanAdNodes(r))
      if (nodes.length === 0) {
        const dom = await extractFromDom(page)
        if (dom.length) nodes = dom
        else zeros++
      }
      noteNavResult(nodes.length) // alimenta el cool-down compartido

      const grouped = new Map<string, typeof nodes>()
      for (const n of nodes) grouped.set(n.pageID, [...(grouped.get(n.pageID) ?? []), n])

      for (const [pageId, group] of grouped) {
        const first = group[0]
        if (isLikelyService(first.pageName, first.pageCategories)) { services++; continue }
        // Apps, juegos, dramas/novelas: no entran a la base ni gastan el conteo.
        // Basta UN anuncio del grupo que lleve a Google Play o a una granja.
        if (noFisicos.has(pageId)) continue
        if (group.some((n) => descubrimientoSignal(`${n.title ?? ''} ${n.bodyText ?? ''}`, n.pageName, n.linkUrl))) {
          noFisicos.add(pageId)
          byPage.delete(pageId)
          continue
        }
        // Anuncio MÁS VIEJO del anunciante entre los que vimos: es la antigüedad
        // que el buscador filtra. El menor unix timestamp, ignorando los nulos
        // (un nodo sin fecha no es un anuncio de hoy, es un dato que falta).
        const masViejo = group
          .map((n) => n.startDate)
          .filter((d): d is number => typeof d === 'number' && d > 0)
          .reduce<number | null>((a, b) => (a === null || b < a ? b : a), null)
        const prev = byPage.get(pageId)
        if (prev) {
          prev.nodesSeen += group.length
          // El mismo anunciante aparece en varias keyword×país: nos quedamos con
          // la fecha más vieja de todas las pasadas, no con la de la primera.
          if (masViejo !== null && (prev.startDate === null || masViejo < prev.startDate)) {
            prev.startDate = masViejo
          }
          continue
        }
        byPage.set(pageId, {
          pageId,
          pageName: first.pageName,
          adId: first.adArchiveID || null,
          country,
          keyword,
          title: first.title,
          body: first.bodyText ? first.bodyText.slice(0, 300) : null,
          categories: first.pageCategories,
          nodesSeen: group.length,
          startDate: masViejo,
        })
      }
      console.log(`  [${country}] "${keyword}" → ${grouped.size} páginas (${nodes.length} nodos)`)
    })
    const failedSearches = settled.filter((r) => r.status === 'rejected').length

    // ── Fase 2: conteo exacto del top-K ───────────────────────────────────────
    const ranked = [...byPage.values()].sort((a, b) => b.nodesSeen - a.nodesSeen)
    const toCount = ENRICH_LIMIT ? ranked.slice(0, ENRICH_LIMIT) : ranked
    console.log(
      `\n─── Conteo de anuncios: ${toCount.length} de ${ranked.length} anunciantes` +
        `${ranked.length > toCount.length ? ` (top por presencia; ${ranked.length - toCount.length} omitidos)` : ''} ───`,
    )

    const counted = await runPool(toCount, pages, async (c, page: Page) => {
      // En el país donde se lo encontró: es el que decide el rango (ver fetchAdCount).
      const adCount = await fetchAdCount(page, c.pageId, c.country)
      noteNavResult(adCount === null ? 0 : 1)
      return { c, adCount }
    })

    const rows = []
    let sinConteo = 0
    for (const r of counted) {
      if (r.status !== 'fulfilled') { sinConteo++; continue }
      const { c, adCount } = r.value
      // Sin conteo o 0 activos → no se guarda: una fila sin número real
      // ensuciaría el grupo "0-50", que es justo lo que esta tool promete.
      if (adCount === null || adCount <= 0) { sinConteo++; continue }
      rows.push({
        niche,
        page_id: c.pageId,
        ad_id: c.adId,
        name: c.pageName || null,
        ad_count: adCount,
        country: c.country,
        ad_start_date: c.startDate,
        raw_data: { title: c.title, body: c.body, keyword: c.keyword, categories: c.categories },
      })
    }

    await upsertRawProducts(rows)
    await updateRawNicheAfterScrape(niche)

    const b1 = rows.filter((r) => r.ad_count < 50).length
    const b2 = rows.filter((r) => r.ad_count >= 50 && r.ad_count < 100).length
    const b3 = rows.filter((r) => r.ad_count >= 100).length
    console.log(
      `\n─── [${niche}] ${rows.length} anunciantes guardados ───\n` +
        `  búsquedas: ${searches} (fallidas: ${failedSearches}) | vacías: ${zeros} | servicios descartados: ${services} | apps/dramas descartados: ${noFisicos.size}\n` +
        `  descubiertos: ${ranked.length} | con conteo: ${rows.length} | sin conteo/0 activos: ${sinConteo}\n` +
        `  grupos: 0-50=${b1} · 50-100=${b2} · 100+=${b3}`,
    )
  } finally {
    await browser.close()
  }
}

async function main() {
  const args = process.argv.slice(2)
  const idx = args.indexOf('--niche')

  let niches: string[]
  if (idx !== -1 && args[idx + 1]) {
    niches = [args[idx + 1]]
    // El merge de upsertRawProducts reemplaza `raw_data` entero: re-scrapear un nicho
    // bloqueado borraría el `descarte`/`estado_previo` que lo saca de la vitrina.
    if (isBlocked(niches[0])) { console.error(`"${niches[0]}" es un nicho bloqueado (blocklist.ts); no se scrapea.`); process.exit(1) }
  } else if (args.includes('--all')) {
    // Se filtra ANTES del slice: un bloqueado que quedara en cola ocuparía un lugar
    // del bloque en cada vuelta sin avanzar nunca.
    niches = (await getRawNichesToRefresh()).filter((n) => !isBlocked(n)).slice(0, NICHE_BATCH)
    if (!niches.length) { console.log('PH_RAW_QUEUE_EMPTY'); return }
  } else {
    console.error('Uso: tsx scripts/scrape-raw.ts --niche <nombre> | --all')
    process.exit(1)
  }

  let ok = 0
  let failed = 0
  for (const niche of niches) {
    try {
      await scrapeRawNiche(niche)
      ok++
    } catch (e) {
      failed++
      console.error(`✗ [${niche}]: ${e instanceof Error ? e.message.split('\n')[0] : e}`)
    }
    // IP muerta: cortar el bloque en vez de seguir martillando (mismo criterio
    // que pipeline.ts). Los nichos restantes siguen en cola.
    if (isPersistentlyBlocked()) {
      console.error('🛑 block persistente — abortando el bloque')
      console.log('PH_PERSISTENT_BLOCK')
      break
    }
  }
  console.log(`\n═══ scrape-raw: ${ok} nichos OK · ${failed} fallidos ═══`)
}

main().catch((e) => { console.error(e); process.exit(1) })
