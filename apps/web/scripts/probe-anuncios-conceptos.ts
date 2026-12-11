/**
 * probe-anuncios-conceptos.ts — corre UN anuncio por concepto creativo por el mismo camino que el
 * workflow (`redactar` + `generarPieza` de `lib/anuncios/workflows/pasos.ts`), con las mismas opciones
 * de modelo, pero leyendo la plantilla del disco (la variante de la miniatura, `assets/anuncios/variantes/`):
 * sirve para probar una variante ANTES de subirla. No escribe en la base ni cobra créditos; sí gasta imagen.
 *
 *   cd apps/web && npx tsx --env-file=.env.local scripts/probe-anuncios-conceptos.ts <fichaId> <concepto,concepto> [salida]
 *
 * Imprime las casillas y el modelo que respondió; guarda cada anuncio en <salida>/<concepto>.png.
 * ⚠️ n = 1 por concepto: es una prueba de humo (¿la base se lee bien?), no una medición.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { fotoDelProducto } from '@ph/shared'
import { imagen, structured } from '../lib/ai-sdk'
import { toFicha, type FichaRow } from '../lib/fichas/db'
import { NANO_BANANA_2 } from '../lib/modelos'
import { PRODUCT_RULE, SOLO_EL_PRODUCTO } from '../lib/reglas-imagen'
import { fetchAsBase64 } from '../lib/storage'
import { esConceptoId, plantillaDelCatalogo } from '../lib/anuncios/catalogo'
import { instruccionPlantilla, loteSchema, ofertaDe, promptRedactor, REDACTOR_SYSTEM, verificarCasillas, type Casillas, type Contexto } from '../lib/anuncios/plantillas'

async function main() {
  const [fichaId, lista, salidaArg] = process.argv.slice(2)
  if (!fichaId || !lista) throw new Error('uso: probe-anuncios-conceptos.ts <fichaId> <concepto,concepto> [salida]')
  const salida = salidaArg ?? path.join(process.cwd(), '.probe-conceptos')
  fs.mkdirSync(salida, { recursive: true })

  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const { data: row, error } = await db.from('fichas').select('*').eq('id', fichaId).single()
  if (error || !row) throw new Error(`ficha ${fichaId}: ${error?.message ?? 'no existe'}`)
  const ficha = toFicha(row as FichaRow)
  const foto = fotoDelProducto(ficha.fotos)
  if (!foto) throw new Error('la ficha no tiene foto del producto')
  const prod = await fetchAsBase64(foto.url)
  const producto = { data: Buffer.from(prod.data, 'base64'), mediaType: prod.mimeType }
  // Un lote de plantilla con oferta, sin scan ni investigación (los insumos no cambian la base).
  const ctx: Contexto = { ficha, oferta: ofertaDe({ descuento: '30', regalos: '' }), frio: false, angulo: null, research: null, scan: null }

  for (const id of lista.split(',').map((s) => s.trim())) {
    if (!esConceptoId(id)) { console.error(`✗ ${id}: no es un concepto`); continue }
    const archivo = path.join(process.cwd(), 'assets/anuncios/variantes', plantillaDelCatalogo(id)!.archivo)
    if (!fs.existsSync(archivo)) { console.error(`✗ ${id}: falta ${archivo}`); continue }
    const plantilla = { data: fs.readFileSync(archivo), mediaType: archivo.endsWith('.jpg') ? 'image/jpeg' : 'image/png' }
    const t = Date.now()
    const { output, model } = await structured({
      name: `casillas_${id}`, schema: loteSchema(id), system: REDACTOR_SYSTEM,
      content: [{ type: 'file', data: plantilla.data, mediaType: plantilla.mediaType }, { type: 'text', text: promptRedactor(id, 1, ctx) }],
      validate: (o) => verificarCasillas(id, o.anuncios as Record<string, unknown>[], 1, ctx),
      intentos: 3,
    })
    const c = (output.anuncios as Casillas[])[0]
    const falla = verificarCasillas(id, [c as Record<string, unknown>], 1, ctx)
    console.log(`\n=== ${id} — casillas por ${model}${falla ? ` ⚠️ ${falla}` : ''}\n${JSON.stringify(c, null, 2)}`)
    const texto = `${instruccionPlantilla(id, c, ctx)}\n\n${SOLO_EL_PRODUCTO}\n${PRODUCT_RULE}`
    const out = await imagen({ name: `pieza_${id}`, imagenes: [plantilla, producto], texto, aspectRatio: '4:5', respaldo: NANO_BANANA_2 })
    fs.writeFileSync(path.join(salida, `${id}.png`), out.data)
    console.log(`→ ${id}.png por ${out.model} en ${((Date.now() - t) / 1000).toFixed(0)} s`)
  }
}

main().catch((e) => { console.error(e); process.exit(1) })
