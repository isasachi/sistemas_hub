// Recorta el PRODUCTO de una foto de la tienda antes de que la vea el modelo de imagen.
//
// ⚠️ La foto de la tienda es casi siempre una INFOGRAFÍA del anunciante: titular, sellos, premios,
// garantías. Medido el 2026-10-17: el primer anuncio real copió los cuatro sellos de la foto de la
// almohada ("avalada por quiroprácticos", "100 noches de garantía"…). La regla del prompt
// (`SOLO_EL_PRODUCTO`) lo frenó, pero que el modelo NO VEA esos gráficos es más seguro que pedirle
// que los ignore. Por eso, para la foto de la tienda, se recorta la caja del producto.
//
// Misma detección que landing (`lib/landing/product-box.ts`: su system prompt y su validación de
// caja), por el AI SDK y SOLO con Gemini — sin respaldo, por la doctrina de esa función: el formato
// `box_2d [0-1000]` es el de Gemini y un recorte mal hecho es peor que no recortar. Si falla o la
// caja es degenerada, devuelve null y se usa la foto completa (con la regla del prompt).
import { generateText, Output } from 'ai'
import { primario } from '@/lib/ai-sdk'
import { BoxSchema, cajaDe, cropProduct, SISTEMA_CAJA } from '@/lib/landing/product-box'

export async function recortarProducto(bytes: Buffer, mediaType: string): Promise<Buffer | null> {
  try {
    const { output } = await generateText({
      model: primario,
      system: SISTEMA_CAJA,
      messages: [{
        role: 'user',
        content: [
          { type: 'file', data: bytes, mediaType },
          { type: 'text', text: 'Detect the main physical product and return its box_2d as [ymin, xmin, ymax, xmax] in 0-1000.' },
        ],
      }],
      output: Output.object({ schema: BoxSchema, name: 'product_box' }),
      abortSignal: AbortSignal.timeout(30_000),
    })
    const caja = cajaDe(output.box_2d)
    if (!caja) return null
    const recorte = await cropProduct(bytes, caja)
    // `cropProduct` devuelve el original si sharp falla: eso no es un recorte.
    return recorte === bytes ? null : recorte
  } catch (e) {
    console.warn('[anuncios] recorte del producto falló; sigue con la foto completa', e)
    return null
  }
}
