/**
 * Prueba de landing v2 con tres secciones por el pipeline de PRODUCCIÓN (el del workflow):
 * análisis → por sección: director (`directSection`) → render + puerta (`renderConPuerta`) → `subirVersion`
 * → aprobar. Sesión en memoria (no crea fila de landing). PAGADO: genera imágenes.
 *
 *   npx tsx scripts/probe-landing-tres.ts <outDir>
 */
import fs from 'fs'
import path from 'path'
import { randomUUID } from 'crypto'

for (const line of fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf-8').split('\n')) {
  const m = line.match(/^([A-Z_]+)=(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim()
}

const OUT = process.argv[2] ?? path.join(process.cwd(), '.probe-landing-tres')
const PHOTO = `${process.env.SUPABASE_URL}/storage/v1/object/public/ad-uploads/f4c30797-59c3-485f-bc24-2d7c360e65db/photo-0.png`
const SECCIONES = ['hero', 'offer_pricing', 'immediate_benefits'] as const

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const { emptySession, latestVersion } = await import('../lib/landing-v2/schemas')
  const { analyzeProduct } = await import('../lib/landing-v2/analyze')
  const { approveSection } = await import('../lib/landing-v2/flow')
  const { directSection, renderConPuerta, subirVersion } = await import('../lib/landing-v2/section')

  let s = emptySession(randomUUID(), 'wizard')
  s = {
    ...s,
    selected: [...SECCIONES],
    inputs: {
      productName: 'Complejo Linfático Vitella',
      niche: 'health', nicheOther: null, productImageUrl: PHOTO, proofImageUrls: [],
      marketResearch: [
        'Público: mujeres de 28 a 50 años en Lima y provincias que sienten las piernas pesadas e hinchadas al final del día y se notan "infladas" aunque coman bien.',
        'Dolor: retención de líquidos, sensación de pesadez, ropa que aprieta por la tarde, frustración porque las dietas no lo resuelven.',
        'Deseo: sentirse ligeras, desinflamadas y cómodas con su ropa durante todo el día.',
        'Objeciones: "¿es seguro?", "¿cuánto demora?", "¿y si no me funciona?".',
        'Producto: suplemento dietético en cápsulas, 6 en 1: bardana, diente de león, kelp, cleavers, rutina y bromelina. Sin soya, sin gluten, sin OGM. Se toman 2 cápsulas al día con agua, después del desayuno.',
        'Mecanismo: las plantas apoyan el drenaje natural de líquidos del cuerpo; la bromelina apoya la digestión.',
      ].join('\n'),
      pricing: {
        packs: [
          { name: '1 bolsa', quantity: 1, price: 79.9, compareAt: null, label: null },
          { name: 'Pack 2 bolsas', quantity: 2, price: 139.9, compareAt: 159.8, label: 'Más vendido' },
          { name: 'Pack 3 bolsas', quantity: 3, price: 189.9, compareAt: 239.7, label: 'Máximo ahorro' },
        ],
        notes: 'Pago contra entrega en Lima. Envío a provincias por agencia.',
      },
    },
  }

  const t0 = Date.now()
  s = await analyzeProduct(s)
  console.log(`análisis (${((Date.now() - t0) / 1000).toFixed(0)}s): ${JSON.stringify(s.visualSystem)}`)
  fs.writeFileSync(path.join(OUT, 'sistema-visual.json'), JSON.stringify(s.visualSystem, null, 2))

  for (const [i, id] of SECCIONES.entries()) {
    const t = Date.now()
    const design = await directSection(s, id)
    // Lo que corre el workflow: render + puerta de calidad (y su reintento si hace falta).
    const { render: r, pasa, avisos } = await renderConPuerta(s, id, design)
    console.log(`${id}: puerta ${pasa ? 'pasa' : 'NO pasa'}${avisos.length ? ` — ${avisos.join('; ')}` : ''}`)
    const version = await subirVersion(s, id, r, null, avisos)
    const prev = s.sections[id] ?? { versions: [], approved: false }
    s = { ...s, current: id, designs: { ...s.designs, [id]: design }, sections: { ...s.sections, [id]: { approved: false, versions: [...prev.versions, version] } } }
    const v = latestVersion(s, id)!
    fs.writeFileSync(path.join(OUT, `${i + 1}-${id}.jpg`), Buffer.from(await (await fetch(v.imageUrl, { signal: AbortSignal.timeout(30_000) })).arrayBuffer()))
    fs.writeFileSync(path.join(OUT, `${i + 1}-${id}.design.json`), JSON.stringify(design, null, 2))
    console.log(`${id} (${((Date.now() - t) / 1000).toFixed(0)}s) por ${v.model} → ${v.imageUrl}`)
    s = approveSection(s, id)
  }
  console.log(`\nlisto en ${((Date.now() - t0) / 60000).toFixed(1)} min → ${OUT}`)
}

main().catch((e) => { console.error(e); process.exit(1) })
