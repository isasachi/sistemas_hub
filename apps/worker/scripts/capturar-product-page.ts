// Poller de capturas Playwright para el Clonador de Product Page (2026-12-19, Fase 1).
//   npx tsx scripts/capturar-product-page.ts --url https://ejemplo.com/products/algo  (prueba local sin DB)
//   npx tsx scripts/capturar-product-page.ts                                           (drena la cola y sale)
//   npx tsx scripts/capturar-product-page.ts --loop                                    (servicio: revisa cada 3 s)
import './bootstrap'
import { createClient } from '@supabase/supabase-js'
import {
  guardarCapturaClonador,
  reclamarCapturaClonador,
  type ClonadorSesionRow,
} from '@ph/shared'
import { capturarProductPage } from '../lib/clonador/capturar'

const BUCKET = 'ad-uploads'
const POLL_MS = 3_000
const CONCURRENCIA_SUBIDA = 6

const log = (...a: unknown[]) => console.log(`[${new Date().toISOString()}]`, ...a)

async function mapConLimite<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  if (!items.length) return
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const idx = next++
      if (idx >= items.length) break
      await fn(items[idx])
    }
  })
  await Promise.all(workers)
}

function storage() {
  return createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!).storage.from(BUCKET)
}

function errorAmigable(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  if (/no permitida|privada|interna|no es válido|WhatsApp|red social|tienda de apps/i.test(msg)) return msg
  if (/ERR_NAME_NOT_RESOLVED|resolver el dominio/i.test(msg)) {
    return 'No pudimos abrir ese dominio. Revisa que el enlace esté bien escrito y vuelve a intentarlo.'
  }
  if (/timeout|Timeout/i.test(msg)) {
    return 'La página tardó demasiado en responder. Puede estar caída o bloquear lectores automáticos; prueba con otro enlace.'
  }
  return 'No pudimos capturar esa página. Puede bloquear navegadores automáticos o estar caída; prueba con otra landing.'
}

async function subirArchivo(ruta: string, buffer: Buffer, contentType: string): Promise<string | null> {
  const { error } = await storage().upload(ruta, buffer, { contentType, upsert: true })
  if (error) {
    log(`  ⚠ subida fallida (${ruta}): ${error.message}`)
    return null
  }
  return storage().getPublicUrl(ruta).data.publicUrl
}

async function procesar(row: ClonadorSesionRow): Promise<void> {
  const t0 = Date.now()
  log(`capturando sesión ${row.id} (${row.source_domain}) intento ${row.captura_intentos}`)
  try {
    const res = await capturarProductPage(row.source_url, { onLog: log })
    const base = `clonador/${row.id}/captura`

    await Promise.all([
      mapConLimite(res.screenshots, CONCURRENCIA_SUBIDA, async (s) => {
        const ruta = `${base}/${s.vista}-${s.indice}.jpg`
        const publicUrl = await subirArchivo(ruta, s.buffer, s.mimeType)
        if (!publicUrl) return
        const target = res.captura.screenshots.find((x) => x.vista === s.vista && x.indice === s.indice)
        if (target) target.url = publicUrl
      }),
      mapConLimite(res.seccionScreenshots, CONCURRENCIA_SUBIDA, async (s) => {
        const sufijo = s.vista === 'mobile' ? 'm' : 'd'
        const ruta = `${base}/sec-${String(s.seccionIndice).padStart(2, '0')}-${sufijo}.jpg`
        const publicUrl = await subirArchivo(ruta, s.buffer, s.mimeType)
        if (!publicUrl) return
        const target = res.captura.secciones.find((x) => x.indice === s.seccionIndice)
        if (!target) return
        if (s.vista === 'mobile') target.screenshotMovilUrl = publicUrl
        else target.screenshotDesktopUrl = publicUrl
      }),
      mapConLimite(res.assetsDescargados, CONCURRENCIA_SUBIDA, async (a) => {
        const ruta = `${base}/${a.assetId}.${a.ext}`
        const publicUrl = await subirArchivo(ruta, a.buffer, a.mimeType)
        if (!publicUrl) return
        const target = res.captura.assets.find((x) => x.id === a.assetId)
        if (target) target.urlCopia = publicUrl
      }),
    ])

    await guardarCapturaClonador(row.id, {
      captura_estado: 'lista',
      captura: res.captura,
      captura_error: null,
      ...(res.captura.producto.titulo ? { titulo: res.captura.producto.titulo.slice(0, 140) } : {}),
    })
    log(`  ✓ lista en ${Math.round((Date.now() - t0) / 1000)} s`)
  } catch (e) {
    const msg = errorAmigable(e)
    log(`  ✗ error en ${row.id}: ${e instanceof Error ? e.message : String(e)}`)
    await guardarCapturaClonador(row.id, {
      captura_estado: 'error',
      captura_error: msg,
    })
  }
}

async function modoUrl(url: string): Promise<void> {
  const res = await capturarProductPage(url, { onLog: log })
  console.log(
    JSON.stringify(
      {
        dominio: res.captura.dominio,
        urlFinal: res.captura.urlFinal,
        altoMovil: res.captura.altoMovil,
        producto: res.captura.producto,
        tokens: res.captura.tokens,
        screenshots: res.screenshots.map((s) => ({ vista: s.vista, indice: s.indice, bytes: s.buffer.byteLength, scrollY: s.scrollY })),
        seccionScreenshots: res.seccionScreenshots.length,
        secciones: res.captura.secciones.map((s) => ({
          indice: s.indice,
          zona: s.zona,
          idDom: s.idDom,
          alto: s.alto,
          titulo: s.titulo,
          visibleMovil: s.visibleMovil,
          visibleDesktop: s.visibleDesktop,
          tieneShotMovil: res.seccionScreenshots.some((x) => x.seccionIndice === s.indice && x.vista === 'mobile'),
          tieneShotDesktop: res.seccionScreenshots.some((x) => x.seccionIndice === s.indice && x.vista === 'desktop'),
          colsDesktop: s.estilosDesktop?.columnas ?? null,
          maxWidthDesktop: s.estilosDesktop?.maxWidth ?? null,
          htmlLen: s.htmlEsqueleto?.length ?? 0,
          pistas: s.pistas,
        })),
        assetsTotal: res.captura.assets.length,
        assetsDescargados: res.assetsDescargados.length,
      },
      null,
      2,
    ),
  )
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const urlIdx = args.indexOf('--url')
  if (urlIdx >= 0 && args[urlIdx + 1]) {
    await modoUrl(args[urlIdx + 1])
    return
  }

  const loop = args.includes('--loop')
  if (loop) log('clonador-captura: esperando capturas pendientes…')

  for (;;) {
    let row: ClonadorSesionRow | null = null
    try {
      row = await reclamarCapturaClonador()
    } catch (e) {
      log('⚠ no se pudo reclamar captura:', e instanceof Error ? e.message : String(e))
    }

    if (row) {
      await procesar(row)
      continue
    }

    if (!loop) return
    await new Promise((r) => setTimeout(r, POLL_MS))
  }
}

main().catch((e) => {
  console.error('[clonador-captura] fatal:', e)
  process.exit(1)
})
