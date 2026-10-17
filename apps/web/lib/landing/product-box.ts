import { z } from 'zod'
import { geminiCallStructured } from '@/lib/gemini'
import type { Part } from '@google/genai'

// Recorte del producto para el ANCLA. El ancla es el render de la 1ª sección (un diseño
// completo con layout); pasar ese render entero a las demás secciones les hace clonar su
// estructura. Aislamos el producto: bbox por visión (Gemini) + crop con sharp →
// el ancla queda como un "swatch" del producto sin layout que imitar. Si el bbox falla o es
// absurdo, el caller se cae al render completo (nunca peor que hoy). Todo Gemini, $0-rule OK.

export type ProductBox = { x: number; y: number; w: number; h: number }

// Formato NATIVO de detección de Gemini: box_2d = [ymin, xmin, ymax, xmax] normalizado a
// 0-1000. Pedirlo en este formato (en el que el modelo está entrenado) da bboxes precisos;
// una convención custom {x,y,w,h}[0,1] pelea con el training y sale corrida/ancha.
export const BoxSchema = z.object({
  box_2d: z.array(z.number()).length(4), // [ymin, xmin, ymax, xmax] en 0-1000
})

/** Lo comparte anuncios (`lib/anuncios/recorte.ts`), que recorta la foto de la tienda con la MISMA regla. */
export const SISTEMA_CAJA = [
  'You are an object-detection annotator. You will be shown ONE image of a physical product',
  '(a bottle, jar, tube, box, sachet or package). It may be a clean packshot on a plain/white',
  'background, a product photo in context, or a marketing piece with text, people and scenery around it.',
  'Return the TIGHT 2D bounding box of the MAIN physical product CONTAINER ONLY — just the packaging',
  'object itself (the bottle/jar/tube/box). EXCLUDE everything around it: its shadow and reflection,',
  'any surrounding or overlaid text, headlines, bullet points, prices, badges, seals, icons, arrows or',
  'callouts, AND any decorative props — ingredients, fruit, plants, leaves, flowers, petals, seeds,',
  'powder, splashes, water droplets, ice, fabric — even when they touch or overlap the product. If those',
  'props sit in front of the container, still box only the container and clip them out of the box.',
  'Output box_2d as [ymin, xmin, ymax, xmax], each value an integer 0-1000 normalized to the image',
  '(y = top→bottom, x = left→right). If a pack of several identical units is shown, box the whole group tightly.',
].join(' ')

// Devuelve el box (en fracciones {x,y,w,h}) o null (falla / valores fuera de rango / recorte
// degenerado → el caller se cae al render completo).
export async function extractProductBox(base64: string, mimeType: string): Promise<ProductBox | null> {
  try {
    const parts: Part[] = [
      { inlineData: { mimeType, data: base64 } },
      { text: 'Detect the main physical product and return its box_2d as [ymin, xmin, ymax, xmax] in 0-1000.' },
    ]
    // ⚠️ SIN RESPALDO, y a propósito (decisión del dueño del repo, 2026-09-17): la detección de
    // bbox es netamente mejor en Gemini —`box_2d [0-1000]` es el formato en el que está
    // entrenado— y el modelo de respaldo devuelve cajas cortadas. Un recorte mal hecho es PEOR
    // que no recortar: el caller ya sabe caerse al render completo cuando esto devuelve null,
    // así que fallar es una salida mejor que entregar el producto amputado.
    const { box_2d } = await geminiCallStructured('product_box', BoxSchema, parts, 2, SISTEMA_CAJA)
    return cajaDe(box_2d)
  } catch {
    return null
  }
}

/** La caja en fracciones, o null si es inválida o degenerada (ver los umbrales abajo). */
export function cajaDe(box_2d: number[]): ProductBox | null {
    const [ymin, xmin, ymax, xmax] = box_2d.map((n) => n / 1000)
    const box: ProductBox = { x: xmin, y: ymin, w: xmax - xmin, h: ymax - ymin }
    const inRange = [box.x, box.y, box.w, box.h].every((n) => n >= 0 && n <= 1)
    const ar = box.w / box.h
    // Válido y no-degenerado: descarta desbordes. Y RECHAZA cajas demasiado ANGOSTAS/finas
    // (w < 0.2 o w/h < 0.33): en gráficos de marketing (envase central + texto/bullets alrededor)
    // el bbox tiende a cortar DENTRO del producto → un recorte delgado que el modelo renderiza
    // ESTIRADO. Devolver null hace que el caller use la FOTO COMPLETA (proporciones reales), que
    // el prompt igual sabe aislar. Trade-off: puede reintroducir texto circundante (menos malo que
    // el estirado reportado); afinable si reaparece.
    if (!inRange || box.w < 0.2 || box.h < 0.08 || ar < 0.33 || box.x + box.w > 1.001 || box.y + box.h > 1.001) return null
    return box
}

// Recorta el producto del buffer del render, con ~6% de padding, clamp a los bordes.
// sharp trae binario nativo: se importa DINÁMICO dentro de la función y con try/catch, para
// que un fallo de carga en Vercel devuelva el render completo (fallback real) en vez de
// romper el módulo en import-time y 500-ear TODA generación de sección.
export async function cropProduct(buffer: Buffer, box: ProductBox): Promise<Buffer> {
  try {
    const sharp = (await import('sharp')).default
    const img = sharp(buffer)
    const meta = await img.metadata()
    const W = meta.width ?? 0
    const H = meta.height ?? 0
    if (!W || !H) return buffer
    const padX = box.w * 0.06
    const padY = box.h * 0.06
    const left = Math.max(0, Math.round((box.x - padX) * W))
    const top = Math.max(0, Math.round((box.y - padY) * H))
    const right = Math.min(W, Math.round((box.x + box.w + padX) * W))
    const bottom = Math.min(H, Math.round((box.y + box.h + padY) * H))
    const width = right - left
    const height = bottom - top
    if (width < 1 || height < 1) return buffer
    return await img.extract({ left, top, width, height }).png().toBuffer()
  } catch {
    return buffer // sharp no cargó o el extract falló → render completo (nunca peor que hoy)
  }
}

// Pack multi-unidad para oferta/cta-final. La difusión, al inventar un pack de 2-3 frascos desde
// UN solo frasco de referencia, garabatea el label distinto en cada uno (CLEARSTE/BSTEM). Aquí
// duplicamos el MISMO crop canónico N veces con sharp → una imagen-referencia donde las N unidades
// llevan el label IDÉNTICO, así el modelo tiene menos margen para variarlo por frasco. Es una
// REFERENCIA (la difusión re-dibuja el pack en la escena), no un composite final — el crop es
// rectangular con fondo, no un recorte transparente. ponytail: si el label sigue saliendo mal,
// el siguiente escalón es recortar el fondo y compositar el pack en una zona reservada.
export async function buildProductPack(canonical: Buffer, units = 3): Promise<Buffer> {
  try {
    const sharp = (await import('sharp')).default
    const H = 900
    const one = await sharp(canonical).resize({ height: H }).png().toBuffer()
    const w = (await sharp(one).metadata()).width ?? H
    const step = w - Math.round(w * 0.24) // solape del 24% entre unidades contiguas
    const canvasW = w + step * (units - 1)
    const layers = Array.from({ length: units }, (_, i) => ({ input: one, left: i * step, top: 0 }))
    return await sharp({ create: { width: canvasW, height: H, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 0 } } })
      .composite(layers)
      .png()
      .toBuffer()
  } catch {
    return canonical // sin sharp o falla de composición → una sola unidad (nunca peor que hoy)
  }
}
