/**
 * generar-variantes-anuncios.ts — genera las VARIANTES de los conceptos creativos (`lib/anuncios/variantes.ts`)
 * con gpt-image-2.5-sunburst, usando como inspiración los ganadores de la carpeta de cada concepto.
 *
 *   cd apps/web && npx tsx --env-file=.env.local scripts/generar-variantes-anuncios.ts "<carpeta de conceptos>" [solo=antes-despues-foto,meme-2] [--rehacer]
 *
 * Cada imagen se LEE después de generarla (Gemini, visión): tiene que traer todas las casillas del
 * concepto, exactas, y ninguna de más. Si no, se regenera (hasta 3 intentos); la que no pasa queda
 * en `assets/anuncios/variantes/_fallidas/` para mirarla. El modelo redacta, el código verifica.
 * Escribe `assets/anuncios/variantes/variante-<id>.jpg` (1080x1350).
 */
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { z } from 'zod'
import { imagen, structured } from '../lib/ai-sdk'
import { NANO_BANANA_2 } from '../lib/modelos'
import type { ConceptoId } from '../lib/anuncios/catalogo'
import { archivoVariante, CASILLAS_CONCEPTO, VARIANTES, type Variante } from '../lib/anuncios/variantes'

const SALIDA = path.join(process.cwd(), 'assets/anuncios/variantes')
const CARPETA: Partial<Record<ConceptoId, string>> = {
  'antes-despues-foto': '01_antes-y-despues', progresion: '02_progresion-en-el-tiempo', 'stories-pregunta': '03_caja-de-preguntas-y-stories',
  prensa: '04_prensa-noticia', 'pizarra-marcador': '05_nota-manuscrita-pizarra-post-it', 'ugc-texto': '06_ugc-con-texto',
  comparativa: '07_comparativa-nosotros-vs-ellos', anatomica: '08_ilustracion-anatomica', resena: '09_resenas-y-testimonios',
  'producto-titular': '10_producto-con-titular', 'oferta-urgencia': '11_oferta-y-urgencia', ingredientes: '12_beneficios-e-ingredientes',
  comunicado: '13_carta-o-comunicado', meme: '14_meme-humor',
}
const MAX_EJEMPLOS = 4
/**
 * Variantes que se generan SIN los ganadores de referencia. Medido 2026-12-11: con el ejemplo de la
 * carpeta, dos memes salieron con el personaje de un meme conocido (con derechos), copiado del ejemplo.
 */
const SIN_REFERENCIAS = new Set(['meme-1', 'meme-2', 'meme-3', 'meme-4', 'meme-5'])
const INTENTOS = 3

function prompt(v: Variante): string {
  const { casillas, fijos } = CASILLAS_CONCEPTO[v.concepto]
  return [
    'You are the senior art director of a direct-response ad agency. Create ONE finished, scroll-stopping static ad for social media, 4:5 portrait.',
    `THE AD: ${v.brief}`,
    'It must look like a REAL, FINAL ad from a confident brand: expressive art direction, a real setting or a deliberate graphic world, rich color, depth, texture and light. Never a neutral or empty background, never a wireframe, never a generic template look.',
    'The attached images are winning ads of the same creative concept: take their energy and craft as inspiration only. Never copy their brands, logos, products, people, handles or texts.',
    'ONLY TWO THINGS STAY GENERIC:',
    '  1. THE PRODUCT: a plain unbranded white container — a bottle, jar or tube, NEVER a device, appliance or tool — whose label clearly says "[PRODUCTO]" in black, on EVERY unit shown. Never any other brand or product.',
    `  2. THE TEXT: the copy is written as these slots, each EXACTLY as written (with its square brackets), each ONCE, in the typography and size it would have in the final ad: ${casillas.join(', ')}.`,
    fijos.length ? `  Fixed labels of the format, written exactly, without brackets: ${fijos.map((f) => `"${f}"`).join(', ')}.` : null,
    'No real brand marks of any kind: no social-network, app or platform logos or icons.',
    'NO OTHER TEXT anywhere: no extra slots, no fake words, no logos, no prices, no ratings, no stars, no badges, no UI text or buttons, no calendar day names or numbers, no watermark.',
    // Medido 2026-12-11: en reseña, comunicado y prensa el modelo transcribía el texto de los ganadores.
    'NEVER TRANSCRIBE the text of the attached ads: where they have a headline, a review, a letter or an article, your ad has the bracketed slot instead. Every word in your ad is one of the slots or fixed labels above.',
    'Keep generous margins: no text touching the edges.',
  ].filter(Boolean).join('\n')
}

async function ejemplos(raiz: string, c: ConceptoId, desde: number): Promise<{ data: Buffer; mediaType: string }[]> {
  const carpeta = CARPETA[c]
  if (!carpeta) return []
  const todos = fs.readdirSync(path.join(raiz, carpeta)).filter((f) => /\.(jpe?g|png)$/i.test(f)).sort()
  // Cada variante ve otro subconjunto de ganadores: más variedad entre las cinco.
  const elegidos = Array.from({ length: Math.min(MAX_EJEMPLOS, todos.length) }, (_, k) => todos[(desde * MAX_EJEMPLOS + k) % todos.length])
  return Promise.all([...new Set(elegidos)].map(async (f) => ({
    data: await sharp(path.join(raiz, carpeta, f)).resize(1024, 1024, { fit: 'inside' }).jpeg({ quality: 85 }).toBuffer(),
    mediaType: 'image/jpeg',
  })))
}

const LecturaSchema = z.object({
  corchetes: z.array(z.string()).describe('Cada texto entre corchetes que se ve en la imagen, con sus corchetes, tal cual está escrito.'),
  otros: z.array(z.string()).describe('Todo otro texto legible que NO esté entre corchetes, tal cual.'),
})
const norm = (t: string) => t.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim()

/** null = la imagen trae exactamente las casillas del concepto (más "[PRODUCTO]") y sus rótulos fijos. */
async function verificar(img: Buffer, c: ConceptoId): Promise<string | null> {
  const { casillas, fijos } = CASILLAS_CONCEPTO[c]
  const { output } = await structured({
    name: 'leer_casillas', schema: LecturaSchema, system: 'Lees texto en imágenes con exactitud. No corriges ni completas nada.',
    content: [{ type: 'file', data: img, mediaType: 'image/jpeg' }, { type: 'text', text: 'Transcribe todos los textos visibles de esta imagen, separando los que están entre corchetes de los demás.' }],
    maxRetries: 0,
  })
  const vistos = output.corchetes.map(norm).filter((t) => t !== '[PRODUCTO]')
  const esperados = casillas.map(norm)
  const faltan = esperados.filter((e) => !vistos.includes(e))
  const sobran = vistos.filter((t) => !esperados.includes(t))
  const otros = output.otros.map(norm).filter((t) => t && !fijos.map(norm).includes(t))
  const errores = [
    faltan.length ? `faltan ${faltan.join(' ')}` : '',
    sobran.length ? `sobran ${sobran.join(' ')}` : '',
    otros.length ? `texto de más: ${otros.slice(0, 4).join(' | ')}` : '',
  ].filter(Boolean)
  return errores.length ? errores.join(' · ') : null
}

async function main() {
  const args = process.argv.slice(2)
  const raiz = args[0]
  if (!raiz) throw new Error('uso: generar-variantes-anuncios.ts "<carpeta de conceptos>" [solo] [--rehacer]')
  const solo = args.slice(1).find((a) => !a.startsWith('--'))?.split(',').filter(Boolean) ?? []
  const rehacer = args.includes('--rehacer')
  fs.mkdirSync(path.join(SALIDA, '_fallidas'), { recursive: true })

  const tareas = VARIANTES.filter((v) => !solo.length || solo.some((s) => v.id === s || v.concepto === s))
  let i = 0
  const resumen: string[] = []
  const trabajar = async () => {
    while (i < tareas.length) {
      const v = tareas[i++]
      const destino = path.join(SALIDA, archivoVariante(v.id))
      if (fs.existsSync(destino) && !rehacer) { resumen.push(`= ${v.id}`); continue }
      const n = Number(v.id.split('-').pop())
      let ok = false
      for (let intento = 1; intento <= INTENTOS && !ok; intento++) {
        const t = Date.now()
        try {
          const out = await imagen({ name: `variante_${v.id}`, imagenes: SIN_REFERENCIAS.has(v.id) ? [] : await ejemplos(raiz, v.concepto, n + intento), texto: prompt(v), aspectRatio: '4:5', respaldo: NANO_BANANA_2, maxRetries: 0 })
          // Solo sunburst (decisión del dueño, 2026-12-11): si el primario falla, imagen() cae al respaldo de
          // Google EN SILENCIO — eso pasó con la cuenta de OpenAI sin crédito. Una variante de otro modelo no sirve.
          if (!out.model.startsWith('gpt-image')) throw new Error(`respondió ${out.model}, no sunburst (sin crédito o rechazo de moderación: el motivo está en el log de [ai-sdk])`)
          const jpg = await sharp(out.data).resize(1080, 1350).jpeg({ quality: 86, mozjpeg: true }).toBuffer()
          const falla = await verificar(jpg, v.concepto)
          if (!falla) {
            fs.writeFileSync(destino, jpg)
            ok = true
            console.log(`  OK ${v.id} (intento ${intento}, ${out.model}, ${((Date.now() - t) / 1000).toFixed(0)} s)`)
          } else {
            fs.writeFileSync(path.join(SALIDA, '_fallidas', `${v.id}-${intento}.jpg`), jpg)
            console.log(`  ✗ ${v.id} intento ${intento}: ${falla}`)
          }
        } catch (e) {
          console.log(`  ✗ ${v.id} intento ${intento}: ${(e as Error).message.slice(0, 140)}`)
        }
      }
      resumen.push(`${ok ? 'OK' : 'FALLA'} ${v.id}`)
    }
  }
  await Promise.all(Array.from({ length: 4 }, trabajar))
  const fallas = resumen.filter((r) => r.startsWith('FALLA'))
  console.log(`\nlisto: ${resumen.length - fallas.length}/${resumen.length}${fallas.length ? ` · sin pasar: ${fallas.map((f) => f.slice(6)).join(', ')}` : ''}`)
}

main().catch((e) => { console.error(e); process.exit(1) })
