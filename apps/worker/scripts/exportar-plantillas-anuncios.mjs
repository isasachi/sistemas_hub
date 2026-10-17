// Exporta las plantillas del generador de anuncios desde el canvas de Claude Design a PNG.
//
//   node apps/worker/scripts/exportar-plantillas-anuncios.mjs <carpeta project/ del canvas>
//
// La carpeta es la copia local del canvas "Plantillas de anuncios"
// (https://claude.ai/artifact/6Tnf85BsoJ58NACxGiou68): sus `*.dc.html`. Escribe en
// `apps/web/assets/anuncios/plantillas/`, que después sube `apps/web/scripts/subir-plantillas-anuncios.ts`.
//
// Vive en el worker porque es el único workspace con Playwright (apps/web no puede declararlo).
// Usa el Chrome instalado (`channel: 'chrome'`) para no depender de `playwright install`.
//
// Cada artboard se renderiza con los DEFAULTS de su `data-props` (la paleta neutra de la
// plantilla; la del cliente la pone el modelo de imagen) y los `<sc-if>` resueltos.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const SALIDA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/assets/anuncios/plantillas')

/** archivo del canvas → [png, overrides de props] */
const EXPORTS = [
  ['Main.dc.html', 'antes-despues.png', {}],
  ['Main.dc.html', 'antes-despues-sin-oferta.png', { oferta: false }],
  ['Vidrio.dc.html', 'vidrio.png', {}],
  ['LineaTiempo.dc.html', 'linea-tiempo.png', {}],
  ['LineaTiempo.dc.html', 'linea-tiempo-sin-oferta.png', { oferta: false }],
  ['Pizarra.dc.html', 'pizarra.png', {}],
]

/** El artboard como HTML plano: huecos con sus valores, `<sc-if>` resueltos, sin runtime. */
export function aHtml(src, overrides = {}) {
  const props = JSON.parse(src.match(/data-props='([^']*)'/)[1].replace(/&#39;/g, "'").replace(/&amp;/g, '&'))
  const vals = { ...Object.fromEntries(Object.entries(props).filter(([k]) => !k.startsWith('$')).map(([k, v]) => [k, v.default])), ...overrides }
  let body = src.match(/<x-dc>([\s\S]*)<\/x-dc>/)[1]
  const helmet = body.match(/<helmet>([\s\S]*?)<\/helmet>/)?.[1] ?? ''
  body = body.replace(/<helmet>[\s\S]*?<\/helmet>/, '')
  body = body.replace(/<sc-if value="\{\{\s*(\w+)\s*\}\}"[^>]*>([\s\S]*?)<\/sc-if>/g, (_, k, inner) => (vals[k] ? inner : ''))
  body = body.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => {
    if (!(k in vals)) throw new Error(`hueco sin valor: ${k}`)
    return String(vals[k])
  })
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">${helmet}</head><body>${body}</body></html>`
}

const carpeta = process.argv[2]
if (!carpeta) {
  console.error('uso: node exportar-plantillas-anuncios.mjs <carpeta project/ del canvas>')
  process.exit(1)
}
fs.mkdirSync(SALIDA, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  for (const [archivo, png, overrides] of EXPORTS) {
    const page = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 })
    await page.setContent(aHtml(fs.readFileSync(path.join(carpeta, archivo), 'utf8'), overrides), { waitUntil: 'networkidle' })
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: path.join(SALIDA, png), clip: { x: 0, y: 0, width: 1080, height: 1350 } })
    await page.close()
    console.log('✓', png)
  }
} finally {
  await browser.close()
}
