/**
 * A/B de landing v2 (plan "landing agnóstico al modelo", 2026-12-13). PAGADO: genera imágenes.
 *
 *   npx tsx scripts/probe-landing-ab.ts <outDir> [fase=0] [draws]
 *
 * Cada modelo de imagen va FORZADO por `imagen()` con `soloPrimario` (un respaldo silencioso mezclaría
 * los brazos) y con el MISMO encargo y dialecto que la app (`encargoDelRender` + `dialectoDe`).
 *
 * FASE 0 — `SPANISH_RULE` sí/no, en cada modelo (draws por defecto 1). Un diseño del director POR
 * SECCIÓN, compartido por todas las celdas: la única variable es el brazo.
 *   sunburst-con / sunburst-sin / pro-con / pro-sin. Desde el 2026-12-13 la app va SIN la regla: el
 *   control (lo de antes) es "con". La corrida original fue por los SDK directos.
 *
 * FASE 5 — director `previo` contra `personalidad` (draws por defecto 3). Cada draw es un diseño NUEVO
 * de cada director (su variación es parte de lo que se mide), y cada diseño lo pintan sunburst Y pro,
 * los dos sin la regla (lo de producción). Control = `previo`.
 *   3 secciones × 2 directores × draws diseños, × 2 modelos imágenes.
 *
 * Medición:
 *  - automática: la puerta de calidad (`revisarRender`) → faltas y sobrantes por imagen; en la fase 5
 *    además los textos con un ícono concreto por diseño (`iconoConcreto`), sin render;
 *  - humana, a ciegas: `ciego-<seccion>[-<modelo>].jpg` barajadas con un código por imagen; la clave
 *    está en `clave.json` (no la mires antes de puntuar).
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
const FASE = (process.argv[3] ?? '0') as '0' | '5'
const DRAWS = Number(process.argv[4] ?? (FASE === '5' ? 3 : 1))
const PHOTO = `${process.env.SUPABASE_URL}/storage/v1/object/public/ad-uploads/f4c30797-59c3-485f-bc24-2d7c360e65db/photo-0.png`
const SECCIONES = ['hero', 'immediate_benefits', 'offer_pricing'] as const
type Modelo = 'sunburst' | 'pro'
type Estilo = 'previo' | 'personalidad'
/** Una imagen a pintar: qué diseño (director + draw), con qué modelo y con o sin la regla. */
type Celda = { brazo: string; estilo: Estilo; modelo: Modelo; regla: boolean; draw: number }

const CELDAS: Celda[] = FASE === '5'
  ? (['previo', 'personalidad'] as const).flatMap((estilo) => (['sunburst', 'pro'] as const).flatMap((modelo) =>
      Array.from({ length: DRAWS }, (_, i) => ({ brazo: `${estilo}-${modelo}`, estilo, modelo, regla: false, draw: i + 1 }))))
  : (['sunburst', 'pro'] as const).flatMap((modelo) => [true, false].flatMap((regla) =>
      Array.from({ length: DRAWS }, (_, i) => ({ brazo: `${modelo}-${regla ? 'con' : 'sin'}`, estilo: 'previo' as const, modelo, regla, draw: i + 1 }))))
const BRAZOS = [...new Set(CELDAS.map((c) => c.brazo))]

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const sharp = (await import('sharp')).default
  const { emptySession } = await import('../lib/landing-v2/schemas')
  const { analyzeProduct } = await import('../lib/landing-v2/analyze')
  const { directSection, encargoDelRender, revisarRender, iconoConcreto } = await import('../lib/landing-v2/section')
  const { dialectoDe } = await import('../lib/landing-v2/adaptadores')
  const { describir } = await import('../lib/landing-v2/puerta')
  const { imagen } = await import('../lib/ai-sdk')
  const { NANO_BANANA_PRO } = await import('../lib/modelos')
  type Design = Awaited<ReturnType<typeof directSection>>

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
  fs.writeFileSync(path.join(OUT, 'sistema-visual.json'), JSON.stringify(s.visualSystem, null, 2))
  console.log(`análisis listo (kit: ${s.visualSystem?.graphicKit ? 'sí' : 'no'})`)

  const pintar = (c: Celda, encargo: Awaited<ReturnType<typeof encargoDelRender>>) => imagen({
    name: `ab_${c.brazo}`,
    ...encargo,
    dialecto: (modelId) => dialectoDe(modelId)(encargo.texto),
    aspectRatio: '9:16',
    respaldo: NANO_BANANA_PRO,
    imageSizeGoogle: '2K',
    reglaIdioma: c.regla,
    soloPrimario: true,
    maxRetries: 0,
    ...(c.modelo === 'pro' ? { primarioGoogle: NANO_BANANA_PRO } : {}),
  })

  type Fila = { seccion: string; brazo: string; estilo: Estilo; modelo: Modelo; draw: number; iconos: number; archivo: string | null; problemas: string[] | null; error?: string; seg: number }
  const filas: Fila[] = []
  for (const id of SECCIONES) {
    // Los diseños: uno por (director, draw) en la fase 5; uno solo, compartido, en la fase 0.
    const claves = [...new Set(CELDAS.map((c) => FASE === '5' ? `${c.estilo}-d${c.draw}` : 'unico'))]
    const disenos = new Map<string, Design>()
    await Promise.all(claves.map(async (k) => {
      const estilo: Estilo = k.startsWith('personalidad') ? 'personalidad' : 'previo'
      const d = await directSection(s, id, estilo)
      disenos.set(k, d)
      fs.writeFileSync(path.join(OUT, `${id}-${k}.design.json`), JSON.stringify(d, null, 2))
    }))
    const hechas = await Promise.all(CELDAS.map(async (c): Promise<Fila> => {
      const t = Date.now()
      const design = disenos.get(FASE === '5' ? `${c.estilo}-d${c.draw}` : 'unico')!
      const iconos = design.texts.filter((x) => iconoConcreto(x.iconSubject)).length
      const base = { seccion: id, brazo: c.brazo, estilo: c.estilo, modelo: c.modelo, draw: c.draw, iconos }
      try {
        const r = await pintar(c, await encargoDelRender(s, id, design))
        const archivo = `${id}-${c.brazo}-d${c.draw}.jpg`
        await sharp(r.data).resize(1080, 1920, { fit: 'cover' }).jpeg({ quality: 90 }).toFile(path.join(OUT, archivo))
        const problemas = await revisarRender(s, id, design, r)
        return { ...base, archivo, problemas: problemas?.map(describir) ?? null, seg: Math.round((Date.now() - t) / 1000) }
      } catch (e) {
        return { ...base, archivo: null, problemas: null, error: e instanceof Error ? e.message.slice(0, 200) : String(e), seg: Math.round((Date.now() - t) / 1000) }
      }
    }))
    for (const f of hechas) console.log(`${f.seccion} ${f.brazo} d${f.draw} (${f.seg}s, ${f.iconos} íconos): ${f.error ? `ERROR ${f.error}` : f.problemas === null ? 'sin revisar' : f.problemas.length ? f.problemas.join('; ') : 'sin problemas'}`)
    filas.push(...hechas)
  }
  fs.writeFileSync(path.join(OUT, 'resultados.json'), JSON.stringify(filas, null, 2))

  // ── Grillas a ciegas: barajadas, con un código que no dice el brazo. En la fase 5, una por sección y
  // modelo (lo que se compara son los directores sobre el MISMO pintor). ──
  const clave: Record<string, string> = {}
  const grupos = FASE === '5'
    ? SECCIONES.flatMap((id) => (['sunburst', 'pro'] as const).map((m) => ({ nombre: `${id}-${m}`, filtro: (f: Fila) => f.seccion === id && f.modelo === m })))
    : SECCIONES.map((id) => ({ nombre: id, filtro: (f: Fila) => f.seccion === id }))
  for (const [g, grupo] of grupos.entries()) {
    const imgs = filas.filter((f) => grupo.filtro(f) && f.archivo).sort(() => Math.random() - 0.5)
    if (!imgs.length) continue
    const W = 400, H = 711, G = 10, COLS = Math.min(imgs.length, FASE === '5' ? 3 : 4)
    const comp = await Promise.all(imgs.map(async (f, i) => {
      const codigo = `${String.fromCharCode(65 + g)}${i + 1}`
      clave[codigo] = f.archivo!
      const etiqueta = Buffer.from(`<svg width="${W}" height="48"><rect width="${W}" height="48" fill="#000"/><text x="16" y="34" font-size="28" font-family="Arial" fill="#fff">${codigo}</text></svg>`)
      const img = await sharp(path.join(OUT, f.archivo!)).resize(W, H).composite([{ input: etiqueta, top: 0, left: 0 }]).toBuffer()
      return { input: img, left: (i % COLS) * (W + G), top: Math.floor(i / COLS) * (H + G) }
    }))
    const filasGrilla = Math.ceil(imgs.length / COLS)
    await sharp({ create: { width: COLS * W + (COLS - 1) * G, height: filasGrilla * H + (filasGrilla - 1) * G, channels: 3, background: '#222' } })
      .composite(comp).jpeg({ quality: 85 }).toFile(path.join(OUT, `ciego-${grupo.nombre}.jpg`))
  }
  fs.writeFileSync(path.join(OUT, 'clave.json'), JSON.stringify(clave, null, 2))

  // ── Tabla por brazo ──
  console.log('\nbrazo                    imágenes  con problemas  problemas  íconos/diseño  errores')
  for (const b of BRAZOS) {
    const f = filas.filter((x) => x.brazo === b)
    const ok = f.filter((x) => x.problemas)
    const iconos = f.length ? (f.reduce((n, x) => n + x.iconos, 0) / f.length).toFixed(1) : '-'
    console.log(`${b.padEnd(24)} ${String(ok.length).padStart(8)}  ${String(ok.filter((x) => x.problemas!.length).length).padStart(13)}  ${String(ok.reduce((n, x) => n + x.problemas!.length, 0)).padStart(9)}  ${iconos.padStart(13)}  ${f.filter((x) => x.error).length}`)
  }
  console.log(`\n→ ${OUT}`)
}

main().catch((e) => { console.error(e); process.exit(1) })
