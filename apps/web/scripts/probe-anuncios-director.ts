/**
 * probe-anuncios-director.ts — A/B del director de diseño (`lib/anuncios/director.ts`) contra la
 * instrucción de hoy, sobre los conceptos creativos.
 *
 *   cd apps/web && npx tsx --env-file=.env.local scripts/probe-anuncios-director.ts <salida> [draws=2] [motor=gemini|gpt55]
 *
 * Brazos por ficha: `control` (la base manda el aspecto, como hoy) · `director` (el director arma el
 * sistema desde la foto) · `branding` (el director expande la marca de Branding; solo fichas con marca).
 * ⚠️ El COPY se redacta una vez por (ficha, concepto, draw) y se reusa en todos los brazos: lo único
 * que cambia entre brazos es el aspecto. El director corre una vez por (ficha, brazo, draw).
 * Mismo camino y mismas opciones que el workflow (`redactar` + `generarPieza`). No escribe en la base
 * ni cobra créditos; sí gasta texto e imagen. Deja una hoja por ficha (filas = brazos) y el JSON de
 * cada dirección.
 */
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { createClient } from '@supabase/supabase-js'
import { fotoDelProducto } from '@ph/shared'
import { imagen, structured } from '../lib/ai-sdk'
import { toFicha, type FichaRow } from '../lib/fichas/db'
import { NANO_BANANA_2 } from '../lib/modelos'
import { PRODUCT_RULE, SOLO_EL_PRODUCTO } from '../lib/reglas-imagen'
import { fetchAsBase64 } from '../lib/storage'
import { plantillaDelCatalogo, type ConceptoId } from '../lib/anuncios/catalogo'
import { CONCEPTOS } from '../lib/anuncios/conceptos'
import { dirigir, varianteElegida, type DireccionAnuncio, type MarcaDeBranding } from '../lib/anuncios/director'
import { archivoVariante } from '../lib/anuncios/variantes'
import { instruccionPlantilla, loteSchema, ofertaDe, promptRedactor, REDACTOR_SYSTEM, verificarCasillas, type Casillas, type Contexto } from '../lib/anuncios/plantillas'
import type { BrandSystem } from '../lib/branding/brand-system'

const FICHAS = ['62b4f673-718f-404a-a1ab-9c0250af303f', '2f41ba95-fea1-4d7d-87bc-522b22c544db']
const CONCEPTOS_PROBE: ConceptoId[] = ['antes-despues-foto', 'producto-titular']
type Brazo = 'control' | 'director' | 'branding'

async function pool<T>(xs: T[], n: number, f: (x: T) => Promise<void>) {
  let i = 0
  await Promise.all(Array.from({ length: n }, async () => { while (i < xs.length) await f(xs[i++]) }))
}

async function main() {
  const [salidaArg, drawsArg, motorArg] = process.argv.slice(2)
  if (!salidaArg) throw new Error('uso: probe-anuncios-director.ts <salida> [draws] [motor=gemini|gpt55]')
  const salida = path.resolve(salidaArg)
  const draws = Number(drawsArg ?? 2)
  fs.mkdirSync(salida, { recursive: true })
  const models = motorArg === 'gpt55' ? (await import('../lib/landing-v2/models')).DIRECTOR : undefined
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

  for (const fichaId of FICHAS) {
    const { data: row } = await db.from('fichas').select('*').eq('id', fichaId).single()
    const ficha = toFicha(row as FichaRow)
    const foto = fotoDelProducto(ficha.fotos)!
    const prod = await fetchAsBase64(foto.url)
    const producto = { data: Buffer.from(prod.data, 'base64'), mediaType: prod.mimeType }
    const { data: m } = await db.from('branding_sessions').select('brand_name,concepto,vibras,brand_system')
      .eq('ficha_id', fichaId).not('brand_system', 'is', null).order('actualizada_en', { ascending: false }).limit(1).maybeSingle()
    const marca: MarcaDeBranding | null = m ? { nombre: m.brand_name, concepto: m.concepto, vibras: m.vibras ?? [], sistema: m.brand_system as BrandSystem } : null
    const brazos: Brazo[] = marca ? ['control', 'director', 'branding'] : ['control', 'director']
    const slug = ficha.nombre.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').slice(0, 30)
    console.log(`\n### ${ficha.nombre} — foto ${foto.origen}, marca ${marca ? marca.nombre : 'no'} · brazos ${brazos.join(', ')}`)

    const base: Contexto = { ficha, oferta: ofertaDe({ descuento: '', regalos: '' }), frio: false, angulo: null, research: null, scan: null }
    const plantillas = Object.fromEntries(CONCEPTOS_PROBE.map((id) => {
      const archivo = path.join(process.cwd(), 'assets/anuncios/variantes', plantillaDelCatalogo(id)!.archivo)
      return [id, { data: fs.readFileSync(archivo), mediaType: 'image/jpeg' }]
    })) as Record<ConceptoId, { data: Buffer; mediaType: string }>

    // 1. El copy, una vez por (concepto, draw): lo comparten los brazos.
    const copy = new Map<string, Casillas>()
    for (const id of CONCEPTOS_PROBE) {
      const { output, model } = await structured({
        name: `casillas_${id}`, schema: loteSchema(id), system: REDACTOR_SYSTEM,
        content: [{ type: 'file', data: plantillas[id].data, mediaType: plantillas[id].mediaType }, { type: 'text', text: promptRedactor(id, draws, base) }],
        validate: (o) => verificarCasillas(id, o.anuncios as Record<string, unknown>[], draws, base), intentos: 3,
      })
      ;(output.anuncios as Casillas[]).forEach((c, d) => copy.set(`${id}|${d + 1}`, c))
      console.log(`  copy ${id} por ${model}`)
    }

    // 2. El director, una vez por (brazo, draw).
    const direcciones = new Map<string, DireccionAnuncio | null>()
    for (const brazo of brazos) for (let d = 1; d <= draws; d++) {
      if (brazo === 'control') { direcciones.set(`${brazo}|${d}`, null); continue }
      const t = Date.now()
      const r = await dirigir({ ficha, producto, marca: brazo === 'branding' ? marca : null, conceptos: CONCEPTOS_PROBE.map((id) => ({ id, que: CONCEPTOS[id].que })), models })
      direcciones.set(`${brazo}|${d}`, r.direccion)
      fs.writeFileSync(path.join(salida, `${slug}-${brazo}-${d}.json`), JSON.stringify(r.direccion, null, 2))
      console.log(`  director ${brazo} #${d} por ${r.model} en ${((Date.now() - t) / 1000).toFixed(0)} s — mundo: ${r.direccion.mundo.slice(0, 110)}…`)
    }

    // 3. Las imágenes.
    const tareas = brazos.flatMap((brazo) => CONCEPTOS_PROBE.flatMap((id) => Array.from({ length: draws }, (_, k) => ({ brazo, id, d: k + 1 }))))
    await pool(tareas, 4, async ({ brazo, id, d }) => {
      const destino = path.join(salida, `${slug}-${brazo}-${id}-${d}.png`)
      if (fs.existsSync(destino)) return
      const ctx: Contexto = { ...base, direccion: direcciones.get(`${brazo}|${d}`) ?? null }
      const texto = `${instruccionPlantilla(id, copy.get(`${id}|${d}`)!, ctx)}\n\n${SOLO_EL_PRODUCTO}\n${PRODUCT_RULE}`
      // La variante que eligió el director (control: la de la miniatura), como en el workflow.
      const variante = varianteElegida(id, ctx.direccion)
      const plantilla = { data: fs.readFileSync(path.join(process.cwd(), 'assets/anuncios/variantes', archivoVariante(variante))), mediaType: 'image/jpeg' }
      try {
        const out = await imagen({ name: `pieza_${id}`, imagenes: [plantilla, producto], texto, aspectRatio: '4:5', respaldo: NANO_BANANA_2 })
        fs.writeFileSync(destino, out.data)
        console.log(`  ${brazo} ${id} #${d} (${variante}) por ${out.model}`)
      } catch (e) {
        console.error(`  ✗ ${brazo} ${id} #${d}: ${(e as Error).message.slice(0, 160)}`)
      }
    })

    // 4. La hoja: una fila por brazo, columnas = concepto × draw.
    const W = 400, H = 500, L = 36
    const cols = CONCEPTOS_PROBE.flatMap((id) => Array.from({ length: draws }, (_, k) => ({ id, d: k + 1 })))
    const capas: sharp.OverlayOptions[] = []
    for (const [r, brazo] of brazos.entries()) {
      capas.push({ input: Buffer.from(`<svg width="${cols.length * W}" height="${L}"><rect width="100%" height="100%" fill="#111"/><text x="10" y="25" font-size="20" font-family="Arial" fill="#fff">${brazo}</text></svg>`), left: 0, top: r * (H + L) })
      for (const [c, { id, d }] of cols.entries()) {
        const f = path.join(salida, `${slug}-${brazo}-${id}-${d}.png`)
        if (fs.existsSync(f)) capas.push({ input: await sharp(f).resize(W, H).toBuffer(), left: c * W, top: r * (H + L) + L })
      }
    }
    await sharp({ create: { width: cols.length * W, height: brazos.length * (H + L), channels: 3, background: '#555' } })
      .composite(capas).jpeg({ quality: 82 }).toFile(path.join(salida, `_hoja-${slug}.jpg`))
    console.log(`  hoja: _hoja-${slug}.jpg`)
  }
}

main().catch((e) => { console.error(e); process.exit(1) })
