// Re-medición de los productos GUARDADOS del buscador — corre sola (systemd timer).
//   npx tsx scripts/refresh-guardados.ts [--limit N]
//
// El panel "Guardados" dice "44 anuncios, 6 más que al guardarlo" y "Dejó de
// pautarse". Este script es lo que hace cierta esa frase: relee cuántos anuncios
// activos tiene cada anunciante guardado y lo escribe en `ph_guardados`.
//
// ⚠️ NO TOCA LAS TABLAS DEL SERVING (`ph_raw_products`, `ph_raw_clusters`).
// Escribe solo `ph_guardados`: cambiar `ad_count`/`status` del serving re-rangea
// y des-descarta (ver `saveRefresh` y sus advertencias), y eso es trabajo de
// `refresh-active.ts`, no de un panel personal.
//
// ⚠️ SE MIDE EN EL PAÍS DEL PRODUCTO, como el rango (agents/buscador-productos.md,
// "EL RANGO SE MIDE EN EL PAÍS DEL PRODUCTO"). Un delta contra el conteo global
// compararía números de dos mercados distintos.
//
// ⚠️ UN PRODUCTO SE RE-ESTIMA, NO SE RE-CLUSTERIZA. Su número es
// `round(proporcion × anuncios del anunciante en el país)`, la misma fórmula con
// la que se escribió `ph_raw_clusters.ad_count`; `proporcion` se guardó al
// guardar. Re-clusterizar acá daría otra clave (al escanear se fusionan clusters
// por embeddings) y costaría una API que este script no usa.
//
// $0 de LLM: una lectura SSR por anunciante+país (~2 s), compartida entre todos
// los usuarios que guardaron el mismo producto.
import './bootstrap'
import type { Page } from 'playwright'
import {
  launchScraperContext, runPool, isPersistentlyBlocked, PersistentBlockError,
  rateGateMs, noteNavResult, rachaVacia, CONCURRENCY,
} from '../lib/product-hunter/scraper'
import { abrirSesiones, advertiserUrl, readConnection } from '../lib/product-hunter/ssr-fetch'
import { getGuardadosARevisar, saveRevisionGuardado, type GuardadoARevisar } from '@ph/shared'

const JITTER_MS = Math.max(0, Number(process.env.PH_JITTER_MS ?? 500))
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

async function esperarTurno(): Promise<void> {
  if (isPersistentlyBlocked()) throw new PersistentBlockError()
  const gate = rateGateMs()
  if (gate > 0) await sleep(gate)
  if (JITTER_MS) await sleep(Math.random() * JITTER_MS)
}

/**
 * Anuncios activos del anunciante en el país. null = inconcluso (no se toca
 * nada); 0 = dejó de pautar ahí.
 *
 * ⚠️ Un conteo > 0 con la lista vacía mientras la IP viene devolviendo vacíos
 * es un BLOQUEO, no un dato (mismo guard que `leerAnunciante`): tomarlo como
 * bueno no fabrica un 0, pero sí un número que nadie leyó.
 */
async function anunciosEnPais(page: Page, pageId: string, country: string | null): Promise<number | null> {
  await esperarTurno()
  const r = await readConnection(page, advertiserUrl(pageId, country ?? 'ALL'))
  if (!r || typeof r.count !== 'number') return null
  if (r.count > 0 && !r.ads.length && rachaVacia() > 0) return null
  return r.count
}

async function main() {
  const args = process.argv.slice(2)
  const li = args.indexOf('--limit')
  const limit = li !== -1 ? Math.max(1, Number(args[li + 1])) : Number(process.env.PH_GUARDADOS_LIMIT ?? 300)

  const rows = await getGuardadosARevisar(limit)
  if (!rows.length) { console.log('Nada que re-medir.'); return }
  console.log(`Re-midiendo ${rows.length} guardados · conc ${CONCURRENCY}`)

  const { browser, pages } = await launchScraperContext(CONCURRENCY)
  const tally = { sigue: 0, baja: 0, sin_dato: 0, error: 0 }
  // Una lectura por anunciante+país, aunque esté guardado como varios productos.
  // Se cachea la PROMESA: runPool corre en paralelo.
  const lecturas = new Map<string, Promise<number | null>>()
  try {
    const vivas = await abrirSesiones(pages)
    if (!vivas.length) throw new Error('No se pudo abrir ninguna sesión SSR')
    const settled = await runPool(rows, vivas, async (row: GuardadoARevisar, page: Page) => {
      const clave = `${row.page_id}|${row.country ?? 'ALL'}`
      let lectura = lecturas.get(clave)
      if (!lectura) {
        lectura = anunciosEnPais(page, row.page_id, row.country)
        lecturas.set(clave, lectura)
      }
      const total = await lectura
      noteNavResult(total === null ? 0 : 1)
      const anuncios = total === null ? null : Math.round(row.proporcion * total)
      await saveRevisionGuardado(row.page_id, row.cluster_key, row.country, anuncios)
      return anuncios
    })
    for (const s of settled) {
      if (s.status !== 'fulfilled') { tally.error++; continue }
      if (s.value === null) tally.sin_dato++
      else if (s.value === 0) tally.baja++
      else tally.sigue++
    }
  } finally {
    await browser.close()
  }

  console.log(`\n═══ ${tally.sigue} siguen · ${tally.baja} dejaron de pautar · ${tally.sin_dato} sin dato · ${tally.error} errores ═══`)
  if (isPersistentlyBlocked()) {
    console.log('PH_PERSISTENT_BLOCK')
    process.exitCode = 2
  }
}

main().catch((e) => { console.error(e); process.exit(1) })
