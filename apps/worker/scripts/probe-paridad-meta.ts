// Fase 0.3 del plan: PARIDAD entre leer la Ad Library con el browser actual
// (`readConnection`, brazo de CONTROL) y con el cliente HTTP/2 sin navegador
// (`MetaHttp`). Misma URL, misma IP: lo que se compara es el camino, no la IP.
//
//   PH_PROXY="" npx tsx scripts/probe-paridad-meta.ts [--busquedas 6] [--anunciantes 8]
//
// Es el probe INVERTIDO: si la Fase 1 adopta el cliente HTTP, el brazo de
// control reconstruye el camino viejo y sigue siendo re-corrible. Solo lee.
import './bootstrap'
import { createClient } from '@supabase/supabase-js'
import { launchScraperContext } from '../lib/product-hunter/scraper'
import { abrirSesiones, advertiserUrl, readConnection, type SsrResult } from '../lib/product-hunter/ssr-fetch'
import { searchUrl } from '../lib/product-hunter/scraper'
import { MetaHttp } from '../lib/product-hunter/meta-http'

const arg = (k: string, d: number) => Number(process.argv[process.argv.indexOf(k) + 1] || d) || d
const N_BUSQ = arg('--busquedas', 6)
const N_ANUN = arg('--anunciantes', 8)

const KW = ['faja reductora', 'almohada cervical', 'mopa giratoria', 'corrector de postura', 'masajeador cervical', 'plantillas ortopedicas', 'crema antiarrugas', 'cepillo alisador']
const PAISES = ['MX', 'CO', 'CL', 'AR', 'EC', 'PE']

interface Caso { kind: 'busqueda' | 'anunciante'; ref: string; url: string }

async function casos(): Promise<Caso[]> {
  const out: Caso[] = []
  for (let i = 0; i < N_BUSQ; i++) out.push({ kind: 'busqueda', ref: `${KW[i % KW.length]} · ${PAISES[i % PAISES.length]}`, url: searchUrl(KW[i % KW.length], PAISES[i % PAISES.length]) })
  const db = createClient((process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL)!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const off = Math.floor(Math.random() * 50_000)
  const { data } = await db.from('ph_raw_products').select('page_id,country').not('status', 'in', '(inactivo,descartado)').not('page_id', 'is', null).order('ad_count', { ascending: false }).range(off, off + N_ANUN - 1)
  for (const r of (data ?? []) as { page_id: string; country: string | null }[]) {
    out.push({ kind: 'anunciante', ref: `${r.page_id} · ${r.country ?? 'ALL'}`, url: advertiserUrl(r.page_id, r.country ?? 'ALL') })
  }
  return out
}

const ids = (r: SsrResult | null, kind: Caso['kind']) => new Set((r?.ads ?? []).map((a) => (kind === 'busqueda' ? a.page_id : a.ad_archive_id ?? '')).filter(Boolean))
const jaccard = (a: Set<string>, b: Set<string>) => {
  const u = new Set([...a, ...b])
  if (!u.size) return 1
  return [...a].filter((x) => b.has(x)).length / u.size
}

async function main() {
  const lista = await casos()
  console.log(`paridad sobre ${lista.length} casos (${N_BUSQ} búsquedas, ${lista.length - N_BUSQ} anunciantes)\n`)

  // Brazo de control: el browser de hoy.
  const { browser, pages } = await launchScraperContext(1)
  const [page] = await abrirSesiones(pages)
  const control: (SsrResult | null)[] = []
  let msControl = 0
  for (const c of lista) {
    const t0 = Date.now()
    control.push(await readConnection(page, c.url))
    msControl += Date.now() - t0
  }
  await browser.close()

  // Brazo nuevo: HTTP/2 sin navegador.
  const http = new MetaHttp()
  const nuevo: (SsrResult | null)[] = []
  let msNuevo = 0
  for (const c of lista) {
    const t0 = Date.now()
    nuevo.push(await http.leerConnection(c.url))
    msNuevo += Date.now() - t0
  }
  http.close()

  let iguales = 0
  console.log('caso'.padEnd(44), 'count ctrl→http', 'ads ctrl→http', 'solape ids')
  lista.forEach((c, i) => {
    const a = control[i], b = nuevo[i]
    const j = jaccard(ids(a, c.kind), ids(b, c.kind))
    const mismoCount = a?.count === b?.count
    if (mismoCount && j >= 0.8) iguales++
    console.log(
      `${mismoCount && j >= 0.8 ? '✓' : '✗'} ${c.kind.padEnd(10)} ${c.ref.padEnd(32).slice(0, 32)}`,
      `${String(a?.count ?? 'null').padStart(5)}→${String(b?.count ?? 'null').padEnd(5)}`,
      `${String(a?.ads.length ?? '-').padStart(4)}→${String(b?.ads.length ?? '-').padEnd(4)}`,
      `${Math.round(j * 100)} %`,
    )
  })
  console.log(`\niguales (mismo count y ≥80 % de ids en común): ${iguales}/${lista.length}`)
  console.log(`tiempo medio por lectura: browser ${Math.round(msControl / lista.length)} ms · http ${Math.round(msNuevo / lista.length)} ms · rechallenges http: ${http.rechallenges}`)
  console.log(`inconclusos: browser ${control.filter((x) => !x).length} · http ${nuevo.filter((x) => !x).length}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
