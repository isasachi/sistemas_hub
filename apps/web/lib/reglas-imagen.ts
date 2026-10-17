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
 * Fidelidad de producto en el ad final (anuncios): el producto real (Image 2) pasa tal cual al ad,
 * reemplazando al producto que tuviera la referencia (Image 1); si la referencia no muestra producto
 * físico, se inserta de forma natural. Anclado en el choke point para garantizarlo aunque el
 * instructivo de razonamiento sea débil.
 */
export const PRODUCT_RULE =
  'PRODUCT FIDELITY (mandatory): Image 2 is the REAL product. Render it in the final ad EXACTLY as it appears in Image 2 — identical shape, proportions, colors, finish and label (every text and graphic printed on the label reproduced faithfully; do not simplify, alter or omit any detail). This product MUST REPLACE whatever product appears in Image 1 (the reference ad), taking over its physical position and integration. If Image 1 shows no physical product, insert the product from Image 2 into the scene naturally and believably. Never invent, redraw, restyle or substitute the product.'
