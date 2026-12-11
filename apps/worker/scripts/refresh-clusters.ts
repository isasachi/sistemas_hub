// Refresco de vigencia de los CLUSTERS — lo que sirve producción (2026-12-11).
//   npx tsx scripts/refresh-clusters.ts [--limit N]
//
// `refresh-active` mantiene `ph_raw_products`, pero producción sirve desde
// `ph_raw_clusters`, que no tenía ninguna baja: 96.716 productos sin ver hace más
// de 60 días se seguían sirviendo. Este script recorre los PARES anunciante-país
// de los clusters servibles (31,7k detrás de 158,7k clusters), los menos revisados
// primero, lee los anuncios EN ESE PAÍS y aplica la lectura a todos sus clusters:
//   · 0 anuncios      → `inactivo` (deja de servirse; guarda su estado para volver).
//   · sigue pautando  → re-estima `ad_count` (proporción de la muestra × anuncios),
//                       que re-rangea.
//   · volvió          → recupera el estado que tenía.
//   · no se pudo leer → solo el chequeo. Un fallo de red no es una baja.
// Nunca toca un `descartado`. $0 de LLM: solo el conteo del SSR.
import './bootstrap'
import { launchScraperContext, runPool, isPersistentlyBlocked, noteNavResult, CONCURRENCY } from '../lib/product-hunter/scraper'
import { fetchAdCount } from '../lib/product-hunter/ad-count'
import { getClustersParaRefrescar, saveVigenciaCluster, type ParVigencia } from '@ph/shared'

async function main() {
  const args = process.argv.slice(2)
  const li = args.indexOf('--limit')
  const limite = li !== -1 ? Math.max(1, Number(args[li + 1])) : Number(process.env.PH_REFRESH_CLUSTERS_LIMIT ?? 3000)

  const pares = await getClustersParaRefrescar(limite)
  if (!pares.length) { console.log('Nada que refrescar.'); return }
  console.log(`Refrescando ${pares.length} anunciantes-país · conc ${CONCURRENCY}`)

  // Un browser FRESCO por tanda: la SPA de Meta acumula memoria en cada page (el OOM de
  // refresh-active del 11 y 12-nov, ver ese script). Cada par se guarda al terminar.
  const TANDA = Math.max(10, Number(process.env.PH_REFRESH_TANDA ?? 150))
  const tally = { baja: 0, alta: 0, sigue: 0, sin_dato: 0, error: 0 }
  let clustersDeBaja = 0
  const refrescar = async (par: ParVigencia, page: Parameters<typeof fetchAdCount>[0]) => {
    const anuncios = await fetchAdCount(page, par.page_id, par.country)
    noteNavResult(anuncios === null ? 0 : 1)
    return saveVigenciaCluster(par, anuncios)
  }
  for (let desde = 0; desde < pares.length; desde += TANDA) {
    const tanda = pares.slice(desde, desde + TANDA)
    const { browser, pages } = await launchScraperContext(CONCURRENCY)
    try {
      const res = await runPool(tanda, pages, refrescar)
      res.forEach((r, i) => {
        if (r.status !== 'fulfilled') {
          tally.error++
          console.error(`✗ ${tanda[i].page_id}/${tanda[i].country}: ${r.reason instanceof Error ? r.reason.message.split('\n')[0] : r.reason}`)
          return
        }
        tally[r.value.resultado]++
        if (r.value.resultado === 'baja') {
          clustersDeBaja += r.value.filas
          console.log(`⊘ baja  ${tanda[i].page_id} (${tanda[i].country}) · ${r.value.filas} producto(s) dejan de servirse`)
        } else if (r.value.resultado === 'alta') {
          console.log(`↑ alta  ${tanda[i].page_id} (${tanda[i].country}) · volvió a pautar`)
        }
      })
    } finally {
      await browser.close()
    }
    console.log(`· tanda ${Math.min(desde + TANDA, pares.length)}/${pares.length}`)
  }

  console.log(
    `\n═══ ${tally.sigue} siguen · ${tally.baja} de baja (${clustersDeBaja} productos) · ${tally.alta} reactivados · ` +
    `${tally.sin_dato} sin dato · ${tally.error} errores ═══`,
  )
  if (isPersistentlyBlocked()) console.log('PH_PERSISTENT_BLOCK')
}

main().catch((e) => { console.error(e); process.exit(1) })
