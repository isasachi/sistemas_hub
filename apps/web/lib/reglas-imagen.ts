// Reglas que viajan pegadas a TODA generación de imagen, en un módulo HOJA (sin imports, sin
// efectos): las usan `lib/gemini.ts` (los SDK directos) y `lib/ai-sdk.ts` (`imagen`). Si vivieran en
// `gemini.ts`, el AI SDK tendría que importar un módulo que lee prompts del disco al cargarse.

/**
 * Regla de idioma compartida por TODA generación de imagen (branding, landing, anuncios). El texto
 * visible del resultado siempre va en español neutro, traduciendo cualquier texto en otro idioma que
 * venga en refs/plantillas. Se inyecta en el choke point para no repetirla en cada builder de prompt.
 */
export const SPANISH_RULE =
  'MANDATORY LANGUAGE RULE: every visible word rendered in the output image MUST be in neutral Latin-American Spanish (español neutro). If any reference image, template or input contains text in English or another language, TRANSLATE it into neutral Spanish — never copy, keep or render foreign-language words. This overrides any text seen in the inputs.'

/**
 * La imagen del producto puede ser una INFOGRAFÍA de tienda, no una foto limpia: de ella se toma solo
 * el objeto. Va ANTES de la `PRODUCT_RULE`, que pide reproducir "cada texto y gráfico" de la etiqueta
 * y, sin esta regla, el modelo lo leyó como toda la imagen.
 *
 * ⚠️ Medido el 2026-10-17 (primer anuncio real por lotes, almohada cervical con la foto de la tienda):
 * la foto traía "La almohada #1 · más vendida de 2025" y cuatro sellos (premios 2025, avalada por
 * quiroprácticos, 100 noches de garantía…) y el anuncio los copió tal cual — promesas del anunciante
 * impresas en el anuncio del usuario.
 */
export const SOLO_EL_PRODUCTO =
  'PRODUCT IMAGE = THE OBJECT ONLY: Image 2 may be a store marketing graphic, not a clean photo. Take ONLY the physical product from it (its shape, materials, colors and whatever is printed ON the product itself). IGNORE and NEVER reproduce anything else in Image 2: headlines, banners, badges, seals, awards, rankings, ratings, guarantees, icons, backgrounds or any text that is not physically printed on the product.'

/**
 * Fidelidad de producto en el ad final (anuncios): el producto real (Image 2) pasa tal cual al ad,
 * reemplazando al producto que tuviera la referencia (Image 1); si la referencia no muestra producto
 * físico, se inserta de forma natural. Anclado en el choke point para garantizarlo aunque el
 * instructivo de razonamiento sea débil.
 */
export const PRODUCT_RULE =
  'PRODUCT FIDELITY (mandatory): Image 2 is the REAL product. Render it in the final ad EXACTLY as it appears in Image 2 — identical shape, proportions, colors, finish and label (every text and graphic printed on the label reproduced faithfully; do not simplify, alter or omit any detail). This product MUST REPLACE whatever product appears in Image 1 (the reference ad), taking over its physical position and integration. If Image 1 shows no physical product, insert the product from Image 2 into the scene naturally and believably. Never invent, redraw, restyle or substitute the product.'
