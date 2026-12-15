/**
 * A/B de landing v2 (plan "landing agnóstico al modelo", 2026-12-13). PAGADO: genera imágenes.
 *
 *   npx tsx scripts/probe-landing-ab.ts <outDir> [draws=1]
 *
 * FASE 0 — `SPANISH_RULE` sí/no, en cada modelo. Un diseño del director POR SECCIÓN, compartido por
 * todas las celdas: la única variable es el brazo. Cada modelo va FORZADO por `imagen()` con
 * `soloPrimario` (un respaldo silencioso mezclaría los brazos) y con el MISMO encargo y dialecto que
 * la app (`encargoDelRender` + `dialectoDe`):
 *   sunburst-con / sunburst-sin  → sunburst, con o sin la regla
 *   pro-con / pro-sin            → `primarioGoogle: NANO_BANANA_PRO`, con o sin la regla
 * Desde el 2026-12-13 la app va SIN la regla: el brazo de control (lo de antes) es "con".
 * La corrida original de la fase 0 fue por los SDK directos (`openaiGenerateImage`/`geminiGenerateImage`).
 * 3 secciones × 4 brazos × draws imágenes.
 *
 * Medición:
 *  - automática: la puerta de calidad (`revisarRender`: dos lecturas de visión + comparación en código)
 *    → faltas y sobrantes por imagen, en `resultados.json` y en la tabla final;
 *  - humana, a ciegas: `ciego-<seccion>.jpg` con las imágenes barajadas y un código por imagen; la
 *    clave está en `clave.json` (no la mires antes de puntuar).
 *
 * Producto: el del QA (`qa-landing-v2.ts`), Complejo Linfático Vitella. Sesión en memoria.
 */
import fs from 'fs'
import path from 'path'
import { randomUUID } from 'crypto'

for (const line of fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf-8').split('\n')) {
  const m = line.match(/^([A-Z_]+)=(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim()
}

const OUT = process.argv[2] ?? path.join(process.cwd(), '.probe-landing-ab')
const DRAWS = Number(process.argv[3] ?? 1)
const PHOTO = `${process.env.SUPABASE_URL}/storage/v1/object/public/ad-uploads/f4c30797-59c3-485f-bc24-2d7c360e65db/photo-0.png`
const SECCIONES = ['hero', 'immediate_benefits', 'offer_pricing'] as const
const BRAZOS = ['sunburst-con', 'sunburst-sin', 'pro-con', 'pro-sin'] as const
type Brazo = (typeof BRAZOS)[number]

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const sharp = (await import('sharp')).default
  const { emptySession } = await import('../lib/landing-v2/schemas')
  const { analyzeProduct } = await import('../lib/landing-v2/analyze')
  const { directSection, encargoDelRender, revisarRender } = await import('../lib/landing-v2/section')
  const { dialectoDe } = await import('../lib/landing-v2/adaptadores')
  const { describir } = await import('../lib/landing-v2/puerta')
  const { imagen } = await import('../lib/ai-sdk')
  const { NANO_BANANA_PRO } = await import('../lib/modelos')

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
  s = await analyzeProduct(s)
  console.log('análisis listo')

  const pintar = (brazo: Brazo, encargo: Awaited<ReturnType<typeof encargoDelRender>>) => imagen({
    name: `ab_${brazo}`,
    ...encargo,
    dialecto: (modelId) => dialectoDe(modelId)(encargo.texto),
    aspectRatio: '9:16',
    respaldo: NANO_BANANA_PRO,
    imageSizeGoogle: '2K',
    reglaIdioma: brazo.endsWith('-con'),
    soloPrimario: true,
    maxRetries: 0,
    ...(brazo.startsWith('pro') ? { primarioGoogle: NANO_BANANA_PRO } : {}),
  })

  type Fila = { seccion: string; brazo: Brazo; draw: number; archivo: string | null; problemas: string[] | null; error?: string; seg: number }
  const filas: Fila[] = []
  for (const id of SECCIONES) {
    const design = await directSection(s, id)
    fs.writeFileSync(path.join(OUT, `${id}.design.json`), JSON.stringify(design, null, 2))
    s = { ...s, designs: { ...s.designs, [id]: design } }
    const encargo = await encargoDelRender(s, id, design)
    // Los brazos de una sección en paralelo: comparten diseño y no dependen entre sí.
    const celdas = BRAZOS.flatMap((brazo) => Array.from({ length: DRAWS }, (_, i) => ({ brazo, draw: i + 1 })))
    const hechas = await Promise.all(celdas.map(async ({ brazo, draw }): Promise<Fila> => {
      const t = Date.now()
      try {
        const r = await pintar(brazo, encargo)
        const archivo = `${id}-${brazo}-d${draw}.jpg`
        await sharp(r.data).resize(1080, 1920, { fit: 'cover' }).jpeg({ quality: 90 }).toFile(path.join(OUT, archivo))
        const problemas = await revisarRender(s, id, design, r)
        return { seccion: id, brazo, draw, archivo, problemas: problemas?.map(describir) ?? null, seg: Math.round((Date.now() - t) / 1000) }
      } catch (e) {
        return { seccion: id, brazo, draw, archivo: null, problemas: null, error: e instanceof Error ? e.message.slice(0, 200) : String(e), seg: Math.round((Date.now() - t) / 1000) }
      }
    }))
    for (const f of hechas) console.log(`${f.seccion} ${f.brazo} d${f.draw} (${f.seg}s): ${f.error ? `ERROR ${f.error}` : f.problemas?.length ? f.problemas.join('; ') : 'sin problemas'}`)
    filas.push(...hechas)
  }
  fs.writeFileSync(path.join(OUT, 'resultados.json'), JSON.stringify(filas, null, 2))

  // ── Grillas a ciegas: por sección, barajadas, con un código que no dice el brazo ──
  const clave: Record<string, string> = {}
  for (const id of SECCIONES) {
    const imgs = filas.filter((f) => f.seccion === id && f.archivo).sort(() => Math.random() - 0.5)
    const W = 400, H = 711, G = 10
    const comp = await Promise.all(imgs.map(async (f, i) => {
      const codigo = `${id.slice(0, 1).toUpperCase()}${i + 1}`
      clave[codigo] = f.archivo!
      const etiqueta = Buffer.from(`<svg width="${W}" height="48"><rect width="${W}" height="48" fill="#000"/><text x="16" y="34" font-size="28" font-family="Arial" fill="#fff">${codigo}</text></svg>`)
      const img = await sharp(path.join(OUT, f.archivo!)).resize(W, H).composite([{ input: etiqueta, top: 0, left: 0 }]).toBuffer()
      return { input: img, left: (i % 4) * (W + G), top: Math.floor(i / 4) * (H + G) }
    }))
    const filasGrilla = Math.ceil(imgs.length / 4)
    await sharp({ create: { width: 4 * W + 3 * G, height: filasGrilla * H + (filasGrilla - 1) * G, channels: 3, background: '#222' } })
      .composite(comp).jpeg({ quality: 85 }).toFile(path.join(OUT, `ciego-${id}.jpg`))
  }
  fs.writeFileSync(path.join(OUT, 'clave.json'), JSON.stringify(clave, null, 2))

  // ── Tabla por brazo ──
  console.log('\nbrazo            imágenes  con problemas  problemas totales  errores')
  for (const b of BRAZOS) {
    const f = filas.filter((x) => x.brazo === b)
    const ok = f.filter((x) => x.problemas)
    console.log(`${b.padEnd(16)} ${String(ok.length).padStart(8)}  ${String(ok.filter((x) => x.problemas!.length).length).padStart(13)}  ${String(ok.reduce((n, x) => n + x.problemas!.length, 0)).padStart(17)}  ${f.filter((x) => x.error).length}`)
  }
  console.log(`\n→ ${OUT}`)
}

main().catch((e) => { console.error(e); process.exit(1) })
