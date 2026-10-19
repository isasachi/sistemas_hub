// Pipeline de nicho: descubre, mide y verifica en una sola corrida.
//
//   npx tsx scripts/scan-nicho.ts --niche acne
//   npx tsx scripts/scan-nicho.ts --niche acne --paises MX,EC,CO,CL,AR --limit 60
//   npx tsx scripts/scan-nicho.ts --niche acne --sin-llm     (mide, no verifica el nicho)
//   npx tsx scripts/scan-nicho.ts --niche acne --hibrido     (filtros + LLM solo para el sello)
//   npx tsx scripts/scan-nicho.ts --niche acne --dry-run     (no escribe en la base)
//
// ── Reparto del trabajo ──────────────────────────────────────────────────────
// TODO es determinista menos un paso:
//   1. Keywords     — cache de ph_niches → seed estático → el nicho a secas. Sin LLM.
//   2. Descubrimiento — keywords × países por FETCH same-origin (ssr-fetch).
//   3. Medición     — 1 fetch por anunciante: total de anuncios (rango) y share
//                     del producto dominante (product-key). Sin LLM.
//   4. Veredicto    — un LLM, y SOLO para "¿es un producto físico DEL nicho?".
//
// El paso 4 es el único que no se puede escribir en código: medido sobre acné,
// buscar el término del nicho en el copy sube el recall pero mete un curso de
// idiomas y unas plantillas de pádel. El modelo nunca ve números ni puede
// cambiarlos — recibe texto y devuelve un enum.
//
// ── Por qué no reemplaza a scrape-raw + verify-products ──────────────────────
// Convive con ellos. El share determinista de acá NO está medido todavía contra
// `classifyShare` (el del verificador viejo, que lleva adentro varios fallos ya
// corregidos) sobre las mismas filas. Escribe en las MISMAS tablas y con los
// mismos estados, así que los dos motores se pueden comparar con datos reales
// antes de jubilar ninguno.
//
// ⚠️ COSTO: el LLM solo acá, 1 llamada por candidato medido. El motor lo elige
// `juezDelEntorno` (PH_NICHO_MOTOR=openai → gpt-5.6-luna; default Haiku), nunca
// este script. Vercel solo lee. Ver AGENTS.md, reglas de costo.
//
// ── --hibrido (el modo del barrido desde 2026-10-17) ─────────────────────────
// La medición corre SIN juez y el veredicto de los productos se decide al final, con el nicho
// entero a la vista (`hibrido-nicho.ts`): dos filtros por embeddings locales, el LLM solo para los
// productos sin juzgar del nicho (tope dinámico de 10 a 80, `topeSello`) y gpt-5.4-nano para el
// nombre y la descripción del resto. La fila del ANUNCIANTE queda con el veredicto de código
// (`sin_verificar` o el descarte por share/lista negra).
// Ver agents/buscador-productos.md, "Veredicto híbrido".
import './bootstrap'
import type { Page } from 'playwright'
import {
  launchScraperContext, runPool, searchUrl, noteNavResult, rateGateMs,
  isPersistentlyBlocked, PersistentBlockError, CONCURRENCY,
} from '../lib/product-hunter/scraper'
import { abrirSesiones, readConnection } from '../lib/product-hunter/ssr-fetch'
import {
  leerAnunciante, medicionDe, juzgarAnunciante, clustersDeAnunciante, esFalloDeApi,
  type Medicion, type Lectura,
} from '../lib/product-hunter/scan-verify'
import { juezDelEntorno, resumenOpenAI } from '../lib/product-hunter/nicho-verdict'
import { isLikelyService } from '../lib/product-hunter/competitors'
import {
  seedKeywords, getNicheStatus, upsertRawProducts, saveRawVerdict, upsertRawNiche,
  updateRawNicheAfterScrape, upsertRawClusters, isBlocked, descubrimientoSignal, clustersPreviosDelNicho, type RawClusterRow,
} from '@ph/shared'
import { veredictoHibrido, type ResumenHibrido } from '../lib/product-hunter/hibrido-nicho'
import { cargarModelo, redactarConNano, usoNano, MODELO_NANO } from '../lib/product-hunter/veredicto-hibrido'
import { embeber } from '../lib/product-hunter/embeddings'

// Los 5 mercados del experimento. PE queda fuera a propósito: acá se busca lo
// que AÚN NO está pautado en Perú. COUNTRIES (@ph/shared) no se toca porque el
// resto de los scripts depende de esa lista.
const PAISES_DEFAULT = ['MX', 'EC', 'CO', 'CL', 'AR']
const KEYWORD_LIMIT = Math.max(0, Number(process.env.PH_SCAN_KEYWORDS ?? 12))
// Anunciantes que reciben el fetch de medición, rankeados por presencia en las
// búsquedas. Cada uno cuesta un fetch (~2s) y, si pasa, una llamada Haiku.
const MEDIR_LIMIT = Math.max(1, Number(process.env.PH_SCAN_MEDIR ?? 60))
const JITTER_MS = Math.max(0, Number(process.env.PH_JITTER_MS ?? 500))

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

interface Candidato {
  pageId: string
  pageName: string | null
  adId: string | null
  country: string
  keyword: string
  title: string | null
  body: string | null
  categories: string[]
  vistas: number      // presencia en las búsquedas → ranking de la medición
}

// Keywords SIN LLM, mismo criterio que scrape-raw.ts: cache del nicho → seed
// estático → el nicho a secas. resolveKeywords() no se usa: cae a Haiku.
async function keywordsFor(niche: string): Promise<string[]> {
  const row = await getNicheStatus(niche).catch(() => null)
  const all = row?.keywords?.length ? row.keywords : (seedKeywords(niche) ?? [niche])
  return KEYWORD_LIMIT ? all.slice(0, KEYWORD_LIMIT) : all
}

/** Espera lo que pida el rate-control compartido antes de tocar la IP. */
async function esperarTurno(): Promise<void> {
  if (isPersistentlyBlocked()) throw new PersistentBlockError()
  const gate = rateGateMs()
  if (gate > 0) await sleep(gate)
  if (JITTER_MS) await sleep(Math.random() * JITTER_MS)
}

// ── Fase 2: descubrimiento ───────────────────────────────────────────────────
async function descubrir(
  pages: Page[], niche: string, keywords: string[], paises: string[],
): Promise<{ candidatos: Map<string, Candidato>; busquedas: number; fallos: number; servicios: number; noFisicos: number }> {
  const byPage = new Map<string, Candidato>()
  // Apps, juegos, dramas/novelas (`descubrimientoSignal`): no entran a la base
  // ni gastan una medición. Basta UN anuncio así para sacar a la página.
  const noFisicos = new Set<string>()
  let busquedas = 0, fallos = 0, servicios = 0

  const tareas = keywords.flatMap((keyword) => paises.map((country) => ({ keyword, country })))
  await runPool(tareas, pages, async ({ keyword, country }, page: Page) => {
    await esperarTurno()
    const res = await readConnection(page, searchUrl(keyword, country))
    busquedas++
    // null = inconcluso (bloqueo o HTML raro), NO "no hay resultados".
    if (!res) { fallos++; noteNavResult(0); return }
    noteNavResult(res.ads.length)

    for (const ad of res.ads) {
      if (isLikelyService(ad.page_name ?? '', ad.page_categories ?? [])) { servicios++; continue }
      if (noFisicos.has(ad.page_id)) continue
      if (descubrimientoSignal(`${ad.title ?? ''} ${ad.body ?? ''}`, ad.page_name, ad.link_url)) {
        noFisicos.add(ad.page_id)
        byPage.delete(ad.page_id)
        continue
      }
      const prev = byPage.get(ad.page_id)
      if (prev) { prev.vistas++; continue }
      byPage.set(ad.page_id, {
        pageId: ad.page_id, pageName: ad.page_name, adId: ad.ad_archive_id,
        country, keyword, title: ad.title, body: ad.body,
        categories: ad.page_categories ?? [], vistas: 1,
      })
    }
  })
  return { candidatos: byPage, busquedas, fallos, servicios, noFisicos: noFisicos.size }
}

// ── Fase 3: medición (determinista) ──────────────────────────────────────────
// La medición y el veredicto viven en scan-verify.ts: los comparte con
// scan-base.ts, que verifica lo ya scrapeado en vez de descubrir.
// Devuelve la LECTURA junto a la medición: los clusters se calculan sobre
// `l.todos` (los anuncios sin filtrar) y la medición sola no los lleva.
async function medir(
  page: Page, cand: Candidato, terminos: string[],
): Promise<{ l: Lectura; m: Medicion } | null> {
  await esperarTurno()
  // El rango se mide en el país donde se encontró el producto, no en el mundo:
  // la tool busca lo que pauta en LATAM, no volumen global.
  const l = await leerAnunciante(page, cand.pageId, cand.country)
  // Se reporta si la IP respondió, no cuántos anuncios tiene el anunciante: un
  // anunciante sin anuncios legibles no es una señal de bloqueo. Ver el mismo
  // comentario en scan-base.ts.
  noteNavResult(l ? 1 : 0)
  return l ? { l, m: medicionDe(l, terminos) } : null
}

async function main() {
  const args = process.argv.slice(2)
  const val = (flag: string) => { const i = args.indexOf(flag); return i !== -1 ? args[i + 1] : undefined }
  const niche = (val('--niche') ?? '').trim().toLowerCase()
  if (!niche) { console.error('Falta --niche <nombre>'); process.exit(1) }
  // Un nicho bloqueado no se re-escanea: esta corrida lo re-activaría (`upsertRawNiche`)
  // y `saveRawVerdict` pisaría el `descartado` de sus filas, devolviéndolas a la
  // vitrina. Desbloquear es editar el status a mano, no volver a correrlo.
  if (isBlocked(niche)) { console.error(`"${niche}" es un nicho bloqueado (blocklist.ts); no se escanea.`); process.exit(1) }

  const paises = (val('--paises') ?? PAISES_DEFAULT.join(',')).split(',').map((p) => p.trim().toUpperCase()).filter(Boolean)
  const medirLimit = Number(val('--limit') ?? MEDIR_LIMIT)
  const sinLlm = args.includes('--sin-llm')
  const hibrido = args.includes('--hibrido')
  const dryRun = args.includes('--dry-run')
  if (sinLlm && hibrido) { console.error('--sin-llm y --hibrido no van juntos'); process.exit(1) }

  const keywords = await keywordsFor(niche)
  const terminos = [niche, ...keywords]
  console.log(
    `Nicho "${niche}" · ${keywords.length} keywords × ${paises.length} países (${paises.join('/')}) · ` +
    `conc ${CONCURRENCY}${sinLlm ? ' · SIN LLM' : ''}${hibrido ? ' · HÍBRIDO' : ''}${dryRun ? ' · DRY-RUN' : ''}`,
  )
  // ANTES de medir: la medición reescribe las filas, y lo que el híbrido necesita saber (qué tiene
  // juicio del LLM, qué ya tiene nombre) es lo de antes de esta corrida.
  const previos = hibrido ? await clustersPreviosDelNicho(niche) : []
  const modelo = hibrido ? cargarModelo() : null

  const { browser, pages } = await launchScraperContext(CONCURRENCY)
  const juez = juezDelEntorno(sinLlm)
  // En el híbrido la medición no juzga: el juez se usa recién al final, solo para el sello.
  const juezMedicion = hibrido ? null : juez
  const productosDelNicho: RawClusterRow[] = []
  let resumenHibrido: ResumenHibrido | null = null
  const tally = { monoproducto: 0, descartado: 0, sin_verificar: 0, pendiente: 0, inconcluso: 0, errores: 0 }
  // Los clusters se cuentan aparte: son los PRODUCTOS, y es donde cae el sello.
  const porProducto = { monoproducto: 0, descartado: 0, sin_verificar: 0 }
  const sellados: string[] = []
  let apiCaida = false

  try {
    // Una sola navegación por página; el resto son fetches same-origin.
    const vivas = await abrirSesiones(pages, paises[0])

    const { candidatos, busquedas, fallos, servicios, noFisicos } = await descubrir(vivas, niche, keywords, paises)
    console.log(
      `\nDescubrimiento: ${busquedas} búsquedas · ${fallos} inconclusas · ` +
      `${servicios} servicios descartados · ${noFisicos} apps/dramas descartados · ${candidatos.size} anunciantes únicos`,
    )
    if (!candidatos.size) { console.log('PH_SCAN_EMPTY'); return }

    const orden = [...candidatos.values()].sort((a, b) => b.vistas - a.vistas).slice(0, medirLimit)
    console.log(`Midiendo ${orden.length} anunciantes (de ${candidatos.size})…\n`)

    const filaDe = (c: Candidato, adCount = 0, adStartDate?: number | null) => ({
      niche, page_id: c.pageId, ad_id: c.adId, name: c.pageName, ad_count: adCount,
      country: c.country,
      // Sin fecha medida no se manda la clave: un null borraría la que ya hubiera.
      ...(adStartDate && adStartDate > 0 ? { ad_start_date: adStartDate } : {}),
      raw_data: { title: c.title, body: c.body, keyword: c.keyword, categories: c.categories },
    })

    // Se guarda el descubrimiento ANTES de verificar: si la corrida se corta, el
    // inventario ya está y la cola de verificación lo retoma como 'pendiente'.
    // Solo filas nuevas: el `ad_count: 0` de relleno pisaría el conteo de las que
    // ya existen. Las que se miden se refrescan enteras abajo, con su conteo real.
    if (!dryRun) {
      await upsertRawNiche(niche, 'active').catch(() => {})
      await upsertRawProducts([...candidatos.values()].map((c) => filaDe(c)), { soloNuevas: true })
    }

    const settled = await runPool(orden, vivas, async (cand, page: Page) => {
      const leido = await medir(page, cand, terminos)
      if (!leido) return { cand, estado: 'inconcluso' as const }
      const { l, m } = leido

      // El rango sale del conteo real y el monoproducto del share determinista;
      // solo lo que pasa ese filtro gasta una llamada a Haiku. La regla vive en
      // scan-verify.ts, compartida con scan-base.ts.
      const v = await juzgarAnunciante(juezMedicion, niche, cand.pageName, m)
      // Y aparte, un veredicto por PRODUCTO. La fila del anunciante se sigue
      // escribiendo igual: es el denominador con el que se estima cada cluster.
      const clusters = await clustersDeAnunciante(
        juezMedicion, { niche, pageId: cand.pageId, advertiser: cand.pageName, country: cand.country }, l, m,
      )
      if (!dryRun) {
        // País, anuncio y copy de ESTA lectura: el conteo se midió en `cand.country`
        // y no puede quedar junto al país de una corrida vieja. Un 0 no se escribe
        // (mismo criterio que saveRawVerdict).
        if (m.adCount > 0) await upsertRawProducts([filaDe(cand, m.adCount, m.masViejo)])
        // Sin LLM, un `sin_verificar` no pisa lo que el modelo ya juzgó (`juicio.ts` de @ph/shared):
        // si no, cada re-escaneo quitaría sellos y devolvería a la vitrina lo descartado por nicho.
        await saveRawVerdict({
          niche, page_id: cand.pageId, ad_count: m.adCount, status: v.status,
          kind: v.kind, share: m.share, product_name: v.productName,
          verdict_note: v.nota, senal_nicho: m.senal, product_path: m.dominante,
          ad_start_date: m.masViejo,
        }, { conservarJuicio: sinLlm || hibrido })
        // En el híbrido los productos se escriben al final, ya con su veredicto.
        if (!hibrido) await upsertRawClusters(clusters, { conservarJuicio: sinLlm })
      }
      return { cand, m, estado: v.status, motivo: v.nota, clusters }
    })

    for (const [i, s] of settled.entries()) {
      // El índice ES el rango: runPool devuelve en el orden de `orden` (por presencia).
      const rango = ` · #${i + 1} ${orden[i].pageId}`
      if (s.status !== 'fulfilled') {
        const raw = s.reason instanceof Error ? s.reason.message : String(s.reason)
        if (esFalloDeApi(raw)) {
          console.error(`\n🛑 fallo de API, no del producto: ${raw.split('\n')[0].slice(0, 160)}`)
          console.error('   Las filas de esta tanda quedan pendientes. Corregí el problema y volvé a correr.')
          apiCaida = true
          break
        }
        tally.errores++
        console.error(`✗ ${raw.split('\n')[0].slice(0, 120)}${rango}`)
        continue
      }
      const r = s.value
      if (r.estado === 'inconcluso') { tally.inconcluso++; console.log(`? ${String(r.cand.pageName).slice(0, 30)} — no se pudo leer${rango}`); continue }
      tally[r.estado as keyof typeof tally]++
      const icon = { monoproducto: '✓', descartado: '✗', sin_verificar: '?' }[r.estado as 'monoproducto' | 'descartado' | 'sin_verificar']
      console.log(
        `${icon} ${String(r.cand.pageName ?? '').slice(0, 26).padEnd(27)} ` +
        `${String(r.m!.adCount).padStart(5)} ads · ${String(Math.round(r.m!.share * 100)).padStart(3)}% ` +
        `· ${r.m!.senal.padEnd(7)} · ${String(r.m!.dominante ?? '').slice(0, 40)}${rango}`,
      )
      if (hibrido) { productosDelNicho.push(...(r.clusters ?? [])); continue }
      for (const c of r.clusters ?? []) {
        porProducto[c.status as keyof typeof porProducto]++
        if (c.status === 'monoproducto') {
          sellados.push(`${c.product_name ?? c.cluster_key} — ${c.ad_count} ads (${c.muestra_n}/${c.muestra_tot})`)
        }
      }
    }

    if (hibrido && productosDelNicho.length) {
      const { filas, resumen } = await veredictoHibrido(niche, productosDelNicho, previos, {
        modelo: modelo!, embeber, juez, redactar: redactarConNano, log: (s) => console.log(s),
      })
      resumenHibrido = resumen
      // `conservarJuicio`: lo que ya juzgó el LLM no lo pisan ni un `sin_verificar` ni un filtro.
      if (!dryRun) await upsertRawClusters(filas, { conservarJuicio: true })
      for (const c of filas) {
        porProducto[c.status as keyof typeof porProducto]++
        if (c.status === 'monoproducto') sellados.push(`${c.product_name ?? c.cluster_key} — ${c.ad_count} ads (${c.muestra_n}/${c.muestra_tot})`)
      }
    }

    if (!dryRun) await updateRawNicheAfterScrape(niche).catch(() => {})
  } finally {
    await browser.close()
  }

  console.log(
    `\n═══ ${tally.monoproducto} aprobados · ${tally.descartado} descartados · ` +
    `${tally.sin_verificar} sin verificar · ${tally.inconcluso} inconclusos · ${tally.errores} errores ═══`,
  )
  console.log(
    `    productos: ${porProducto.monoproducto} monoproducto · ` +
    `${porProducto.descartado} descartados · ${porProducto.sin_verificar} sin verificar`,
  )
  for (const s of sellados) console.log(`    ✓ ${s}`)
  if (resumenHibrido) {
    const h = resumenHibrido
    console.log(
      `    híbrido: ${h.candidatos} pasaron el código · ${h.yaJuzgados} ya juzgados · ` +
      `filtro físico ${h.filtroFisico} · filtro nicho ${h.filtroNicho}${h.sinHistoria ? ' (sin historia)' : ''} · ` +
      `${h.alLlm} al LLM de tope ${h.tope} (${h.sellados} sellos) · ${h.nano} por nano · ${h.reusados} con nombre previo`,
    )
    for (const d of h.degradado) console.log(`    ⚠ degradado — ${d}`)
    if (usoNano.llamadas) console.log(`    ${MODELO_NANO}: ${usoNano.llamadas} llamadas`)
  }
  const gasto = resumenOpenAI()
  if (gasto) console.log(gasto)
  if (apiCaida) process.exitCode = 2
  if (isPersistentlyBlocked()) {
    console.error('🛑 block persistente durante la corrida')
    console.log('PH_PERSISTENT_BLOCK')
  }
}

main().catch((e) => { console.error(e); process.exit(1) })
