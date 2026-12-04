// Los prompts del modo REBRANDING: la foto de un producto que ya tiene marca → el mismo logo, la misma
// etiqueta y el mismo producto, con OTRO NOMBRE y, si el usuario la cambió, OTRA COMPOSICIÓN
// (ingredientes, fórmula, componentes). Es todo lo que cambia (decisión del dueño, 2026-11-13): el
// envase, la etiqueta, los colores y el sistema de diseño se quedan como están.
//
// ⚠️ LA ORDEN VA DE TITULAR, ANTES QUE LO QUE SE CONSERVA: "entre quince bullets, una orden es una
// sugerencia" (ley del repo). Y no se le suma ninguna regla que toque el resto del texto: por eso estas
// imágenes van SIN la `SPANISH_RULE` (`imagen({ reglaIdioma: false })`), que manda traducir todo texto
// de las referencias y le cambiaría la etiqueta entera.
import { BRAND_NAME_MAX } from './brief'
import type { ComponenteRebranding } from '@/lib/client/ports/branding'
import { filaComposicion, normalizarComposicion } from './composicion'
import type { ClaveRebranding } from './marcas-db'

/**
 * El nombre tal como entra al prompt: una línea, sin comillas que corten la frase y con el tope del
 * nombre de marca. Lo escribe el usuario: no puede abrir otra instrucción.
 */
export function nombreParaPrompt(s: string, max = BRAND_NAME_MAX): string {
  return s.replace(/["“”«»\n\r\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
}

/**
 * El encabezado común: qué es la foto y lo ÚNICO que cambia —el nombre y, si el usuario la cambió,
 * la composición—, con la lista escrita AHÍ, en el titular. `composicion` null o vacía = se conserva.
 */
function cambio(nueva: string, actual: string | null, composicion: readonly ComponenteRebranding[] | null): string {
  const n = nombreParaPrompt(nueva)
  const a = actual ? nombreParaPrompt(actual) : ''
  const lista = normalizarComposicion(composicion ?? [])
  const foto = a
    ? `The attached photo shows a product of the brand "${a}".`
    : 'The attached photo shows a product that already carries a brand: the brand name is the most prominent name on the label and in the logo, not the product type, the flavour or the size.'
  const nombre = [
    `replace ${a ? `"${a}"` : 'it'} with "${n}" everywhere it appears,`,
    `set in the same lettering style, weight, colour, size and position, as if this product had always been called "${n}".`,
  ].join(' ')
  const resto = [
    'Keep everything else exactly as in the photo: the container, its shape and material, the label layout, the colours,',
    `the graphics and icons, and every other text — product name, claims, net content${lista.length ? '' : ', composition'} — with the same`,
    'typography and in its original language. Do not redesign, restyle, translate or add anything.',
  ].join(' ')
  if (!lista.length) return [foto, `REBRAND IT. The ONLY change is the brand name: ${nombre}`, resto].join(' ')
  return [
    foto,
    'REBRAND IT. The ONLY changes are the brand name and the composition list:',
    `1. Brand name: ${nombre}`,
    '2. Composition: the block that lists what the product contains (ingredients, formula, active components or materials)',
    `now has exactly these ${lista.length} entries, in this order, spelled exactly as written here:`,
    ...lista.map((c) => `- ${filaComposicion(c)}`),
    "Keep that block's heading, typography, layout and position; only its entries change.",
    resto,
  ].join('\n')
}

/** Qué sale en cada pieza. La etiqueta cambia según haya o no composición nueva que imprimir. */
function pieza(clave: ClaveRebranding, conComposicion: boolean): string {
  if (clave === 'logo')
    return [
      "Output ONLY the brand's logo as it appears on that product, redrawn as a clean flat graphic: the same symbol,",
      'the same letterform style and the same colours, with the new brand name. Centred on a plain white background',
      'with generous margins. No product, no container, no label background, no mockup, no shadow, no frame.',
    ].join(' ')
  if (clave === 'etiqueta')
    return [
      "Output the product's label as flat printable artwork seen straight on, unwrapped from the container: the front",
      'of the label exactly as in the photo, with the changes above. Where the photo does not show part of the wrap,',
      'continue the same background, colours and pattern.',
      conComposicion
        ? "Print the full composition list where the label shows it or, if the photo does not show it, on the back panel under a short heading in the label's language. Leave any other regulatory text area as blank space — never invent claims."
        : 'Leave the regulatory text area as blank space — never invent claims.',
      'NOT applied to a container: no bottle, no jar, no 3D, no perspective, no shadow. Print-ready.',
    ].join(' ')
  return [
    'Output ONE photorealistic studio product shot of this same product, from the same angle, with the label exactly',
    'as in the photo except for the changes above. Clean uncluttered studio background, soft realistic shadow, no people,',
    'no hands, no extra objects.',
  ].join(' ')
}

/**
 * El prompt de una pieza. El LOGO no lleva la composición: no la dibuja, y una lista que no va en la
 * pieza es una orden de más que el modelo intenta cumplir igual.
 */
export function promptRebranding(
  clave: ClaveRebranding,
  nueva: string,
  actual: string | null,
  composicion: readonly ComponenteRebranding[] | null = null,
): string {
  const comp = clave === 'logo' ? null : composicion
  const con = normalizarComposicion(comp ?? []).length > 0
  return `${cambio(nueva, actual, comp)}${con ? '\n' : ' '}${pieza(clave, con)}`
}
