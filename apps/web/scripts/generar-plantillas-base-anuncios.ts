/**
 * generar-plantillas-base-anuncios.ts — arma la PLANTILLA BASE de cada concepto creativo con
 * nano-banana-pro, a partir de los anuncios ganadores que el equipo recopiló por concepto.
 *
 * La base es a la vez la miniatura del catálogo y la imagen 1 que ve el modelo de imagen (igual que
 * las cuatro plantillas de Claude Design): un anuncio TERMINADO en su estética, sin marca, con el
 * producto como envase genérico rotulado "[PRODUCTO]" y cada texto como una casilla entre corchetes.
 *
 *   cd apps/web && npx tsx --env-file=.env.local scripts/generar-plantillas-base-anuncios.ts \
 *     "<carpeta de conceptos>" [draws=2] [solo=01,05] [motor=pro|sunburst]
 *
 * `motor=sunburst` genera con el primario de imagen de OpenAI (`imagen()`), para cuando la clave de
 * Google no tiene saldo (2026-12-11: la pizarra y el espejo salieron así).
 *
 * Escribe en `assets/anuncios/plantillas-base/<concepto>-<draw>.png`. Elegir el draw y subirlo es
 * otro paso (seed): este script no toca el bucket.
 */
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import type { Part } from '@google/genai'
import { imagen } from '../lib/ai-sdk'
import { geminiGenerateImage } from '../lib/gemini'
import { NANO_BANANA_2, NANO_BANANA_PRO } from '../lib/modelos'

const SALIDA = path.join(process.cwd(), 'assets/anuncios/plantillas-base')
const MAX_EJEMPLOS = 8

/** El mecanismo de cada concepto y la composición que tiene que sintetizar la base. */
const BRIEFS: Record<string, string> = {
  '01_antes-y-despues':
    'BEFORE / AFTER. A split-screen of the SAME body zone of the SAME person: left half the problem, right half the result, a thin divider in the middle. ' +
    'Pill labels "ANTES" and "DESPUÉS" on each half. A bold headline slot "[el cambio en la zona]" and a one-line subhead "[De cómo está antes a cómo queda]". ' +
    'The product stands in the lower area overlapping the divider. A thin footer line "[Garantía o prueba real]".',
  '02_progresion-en-el-tiempo':
    'PROGRESSION OVER TIME. Three equal panels in a row showing the SAME person at three moments, the problem fading from left to right, in a clean pencil-sketch / editorial illustration style on white. ' +
    'Stage labels under each panel: "[Etapa 1]", "[Etapa 2]", "[Etapa 3]". Headline slot on top "[el resultado en el tiempo]". ' +
    'Bottom: the product on the left and an offer block on the right ("OFERTA ESPECIAL", "[Precio]" big, "[Precio anterior]" struck through, "[Condición de la oferta]").',
  '03_caja-de-preguntas-y-stories':
    'INSTAGRAM-STORY Q&A. A candid, natural-light smartphone photo of a person from the target audience at home holding the product toward the camera. ' +
    'Over the photo: a white rounded "question box" sticker with a small grey header "Hazme una pregunta" and the follower question "[Pregunta del seguidor]". ' +
    'Below it, the answer in bold white text with a soft shadow, three short lines "[Respuesta en primera persona que presenta el producto]", and a hand-drawn white arrow pointing to the product. ' +
    'No app logos, no usernames, no real brand.',
  '04_prensa-noticia':
    'NEWS ARTICLE / ADVERTORIAL. A mobile screenshot of a generic online news site: a simple masthead bar with the slot "[MEDIO]" and a menu icon, a small red section tag "[Sección]", ' +
    'a large serif news headline "[Titular de noticia sobre el problema y el descubrimiento]", a byline line "[Autor] · [Hace 2 horas]", ' +
    'a wide editorial photo of the product in a real-life setting, and two lines of article body text "[Bajada de la noticia]". No real newspaper name or logo.',
  '05_nota-manuscrita-pizarra-post-it':
    'WHITEBOARD. A photorealistic white magnetic whiteboard with a thin aluminium frame, standing in a bright real room (kitchen or home office), everything hand-written with real dry-erase markers. ' +
    'Top: a big hand-lettered marker headline in two lines "[Pregunta o titular escrito a mano]". Left half: a simple black marker line drawing of the body zone with the problem, ' +
    'and under it three short hand-written bullet points "[Beneficio 1]", "[Beneficio 2]", "[Beneficio 3]". The product stands on the board tray, in the lower right, in front of the board. ' +
    'One marker accent color for underlines and arrows. Natural light, slight board glare.',
  // Sin carpeta de ganadores: reemplaza al "vidrio empañado" de Claude Design, que es su referencia.
  '15_espejo-empanado':
    'FOGGED MIRROR TESTIMONIALS. A photorealistic bathroom mirror covered in steam after a hot shower, in warm dim light. Two large circles are wiped into the fog side by side in the upper half, slightly tilted, ' +
    'each with a short finger-written quote: "[Testimonio real 1]" and "[Testimonio real 2]", with drips running down from the circles. ' +
    'In the lower center, a real hand enters from the bottom edge holding the product upright toward the mirror. Blurred bathroom tiles and a towel reflected behind the fog.',
  '06_ugc-con-texto':
    'UGC WITH TEXT OVERLAY. A candid vertical-feel smartphone photo of a person from the target audience in an everyday setting (desk, kitchen, bathroom mirror) using the product. ' +
    'TikTok-style caption: a bold white-on-black rounded box at the top "[Gancho: POV o pregunta del problema]" and a second smaller box mid-frame "[Experiencia en primera persona con el producto]", ' +
    'plus a hand-drawn arrow toward the product. Authentic, unpolished, no app UI or logos.',
  '07_comparativa-nosotros-vs-ellos':
    'US VS THEM COMPARISON. Headline slot on top "[¿Por qué [PRODUCTO] es diferente?]". Two rounded columns side by side: ' +
    'left column headed "[PRODUCTO]" with the product photo and four rows with green check icons "[Ventaja 1]"…"[Ventaja 4]"; ' +
    'right column headed "OTRAS OPCIONES" with generic unbranded alternatives crossed out and four rows with red X icons "[Desventaja 1]"…"[Desventaja 4]". Footer line "[Cierre con la garantía real]".',
  '08_ilustracion-anatomica':
    'ANATOMICAL ILLUSTRATION. A clean medical-style illustration of the affected body zone (outline body, organ or joint) with a red glowing area where the problem is, ' +
    'and two or three thin callout arrows with handwritten-style labels "[Causa 1]", "[Causa 2]". Two-line headline on top: "[MITO: no es lo que crees.]" in dark and "[VERDAD: la causa real.]" in red. ' +
    'The product photo stands at the right of the illustration. A dark bottom band with "[Promesa en una línea]".',
  '09_resenas-y-testimonios':
    'REVIEW / TESTIMONIAL. A warm lifestyle photo of the product (held or on a table) with, overlaid, a white social-media-style review card: small round avatar, "[Nombre del cliente]", ' +
    'five gold stars, a "Compra verificada" tick, and the review text "[Testimonio real del cliente]" in 3-4 lines. Under the card, a small pill "★★★★★ [N] reseñas". No real platform logos.',
  '10_producto-con-titular':
    'HERO PRODUCT + HEADLINE. A premium, photorealistic product shot in a real context (a hand holding it, or on a surface) with soft natural light and lots of negative space. ' +
    'A short, punchy headline slot "[Titular corto e intrigante]" in large type in the empty area, a subline "[Bajada: el beneficio principal]", and tiny fine print "[Letra chica]" at the bottom.',
  '11_oferta-y-urgencia':
    'OFFER + URGENCY. A bold promotional layout: a red pill badge "[¡OFERTA LIMITADA!]" in a corner, a huge headline "[Oferta: 2x1 o XX % OFF]", ' +
    'a line "[Condición: hasta agotar stock]", several units of the product in an open shipping box or stacked, and a dark trust strip at the bottom with three icon items "[Garantía]" · "[Envío]" · "[Prueba social]".',
  '12_beneficios-e-ingredientes':
    'BENEFITS & INGREDIENTS. The product in the center on a clean background, surrounded by five or six small line icons on a circular path, each with a label "[Ingrediente o beneficio 1]"…"[6]". ' +
    'Headline on top "[N ingredientes. 1 objetivo.]", a rating line "★ [Calificación] · [N] reseñas", and a rounded CTA button "[Llamado a la acción]".',
  '13_carta-o-comunicado':
    'LETTER / ANNOUNCEMENT. A text-first layout that looks like a brand statement: a big bold headline "[¡Lo sentimos! / Solo por hoy]", ' +
    'then three short paragraphs of body text "[Párrafo 1: qué pasó]", "[Párrafo 2: la oferta o la noticia]", "[Párrafo 3: la garantía]", a bold line "[Condición clave]", ' +
    'and a handwritten-style signature "[Equipo de la marca]". A small product photo in a lower corner. Plain paper or solid color background.',
  '14_meme-humor':
    'TWO-PANEL REACTION MEME. A two-row grid: on the left of each row an ORIGINAL expressive cartoon character (not any existing meme or copyrighted character) — top row disgusted / disappointed, bottom row delighted; ' +
    'on the right of each row a white cell with bold black text: top "[La alternativa cara o que no funciona]", bottom "[Nuestra solución + la oferta]" with the product photo under the bottom text.',
}

const PROMPT = (brief: string) => [
  'You are the senior art director of a direct-response ad agency. The attached images are winning static ads that all share ONE creative concept.',
  'Design ONE original ad TEMPLATE that captures that shared concept — the mechanism and the composition that make it work — so our team can reuse it for any product.',
  `THE CONCEPT AND LAYOUT TO BUILD: ${brief}`,
  'NO BRAND: never reproduce any brand name, logo, product, package, person, handle or website from the attached ads. They are references of the CONCEPT only.',
  'THE PRODUCT is a generic, unbranded, plain white container (bottle or jar) whose label only says "[PRODUCTO]" in black. It marks where the user\'s product goes.',
  'EVERY TEXT IS A COPY SLOT: each piece of text is written in Spanish between square brackets, describing its role (as in the layout above), in the typography and size it would have in the finished ad. ' +
    'Fixed labels that are part of the format (like "ANTES", "DESPUÉS", "OFERTA ESPECIAL", "Hazme una pregunta") are written as plain text without brackets.',
  'Everything else must look like a FINISHED, high-performing ad: real photography or illustration in the style of the references, real lighting, polished typography and a coherent palette. ' +
    'Use a neutral palette with ONE accent color, so a brand palette can replace it later.',
  'Format: 4:5 portrait. Keep generous margins: no text touching the edges.',
].join('\n')

/** Los conceptos sin carpeta de ganadores: su referencia es la plantilla vieja que reemplazan. */
const REFERENCIA_PROPIA: Record<string, string> = { '15_espejo-empanado': 'assets/anuncios/plantillas/vidrio.png' }

async function ejemplos(raiz: string, concepto: string): Promise<Buffer[]> {
  const propia = REFERENCIA_PROPIA[concepto]
  const rutas = propia
    ? [path.join(process.cwd(), propia)]
    : fs.readdirSync(path.join(raiz, concepto)).filter((f) => /\.(jpe?g|png)$/i.test(f)).sort().slice(0, MAX_EJEMPLOS).map((f) => path.join(raiz, concepto, f))
  return Promise.all(rutas.map((r) => sharp(r).resize(1024, 1024, { fit: 'inside' }).jpeg({ quality: 85 }).toBuffer()))
}

async function main() {
  const [raiz, drawsArg, soloArg, motorArg] = process.argv.slice(2)
  const motor = motorArg === 'sunburst' ? 'sunburst' : 'pro'
  if (!raiz) throw new Error('uso: generar-plantillas-base-anuncios.ts "<carpeta de conceptos>" [draws] [solo=01,05]')
  const draws = Number(drawsArg ?? 2)
  const solo = soloArg?.split(',').map((s) => s.trim()).filter(Boolean) ?? []
  fs.mkdirSync(SALIDA, { recursive: true })

  const conceptos = [...new Set([...fs.readdirSync(raiz), ...Object.keys(REFERENCIA_PROPIA)])]
    .filter((d) => BRIEFS[d] && (!solo.length || solo.some((s) => d.startsWith(s)))).sort()
  const faltan = fs.readdirSync(raiz).filter((d) => fs.statSync(path.join(raiz, d)).isDirectory() && !BRIEFS[d])
  if (faltan.length) console.warn(`sin brief (se saltan): ${faltan.join(', ')}`)

  const tareas = conceptos.flatMap((c) => Array.from({ length: draws }, (_, i) => ({ c, draw: i + 1 })))
  let i = 0
  const trabajar = async () => {
    while (i < tareas.length) {
      const { c, draw } = tareas[i++]
      const destino = path.join(SALIDA, `${c}-${draw}.png`)
      if (fs.existsSync(destino)) { console.log(`  = ${c} #${draw} (ya existe)`); continue }
      const t = Date.now()
      try {
        const refs = await ejemplos(raiz, c)
        let modelo: string = NANO_BANANA_PRO
        if (motor === 'sunburst') {
          const out = await imagen({ name: `plantilla_base_${c}`, imagenes: refs.map((data) => ({ data, mediaType: 'image/jpeg' })), texto: PROMPT(BRIEFS[c]), aspectRatio: '4:5', respaldo: NANO_BANANA_2, maxRetries: 0 })
          fs.writeFileSync(destino, out.data)
          modelo = out.model
        } else {
          const parts: Part[] = [...refs.map((b) => ({ inlineData: { mimeType: 'image/jpeg', data: b.toString('base64') } })), { text: PROMPT(BRIEFS[c]) }]
          fs.writeFileSync(destino, Buffer.from(await geminiGenerateImage(NANO_BANANA_PRO, parts, 2, { aspectRatio: '4:5', imageSize: '2K' }), 'base64'))
        }
        const { width, height } = await sharp(destino).metadata()
        console.log(`  OK ${c} #${draw} ${width}x${height} por ${modelo} ${((Date.now() - t) / 1000).toFixed(0)} s`)
      } catch (e) {
        console.error(`  ✗ ${c} #${draw}: ${(e as Error).message}`)
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, trabajar))
}

main().catch((e) => { console.error(e); process.exit(1) })
