// Los prompts de la herramienta nueva de branding (2026-10-19), armados SOBRE los del flujo viejo
// (`generation.ts`), que siguen siendo la fuente de verdad: el board de identidad sale del mismo
// prompt maestro y las piezas, de las mismas frases medidas. Lo que se agrega acá es lo que el flujo
// viejo no tenía: varias opciones de logo y piezas hechas con el logo ELEGIDO (y con la foto del
// producto, en el mockup).
//
// ⚠️ Lo agregado NO está medido todavía como el resto de la tool. Antes de "mejorarlo", leé las
// lecciones de la cabecera de `generation.ts`: menos instrucción = mejor board, y el orden de las
// frases decide el resultado.
import type { Ficha } from '@/lib/client/types'
import type { BriefMarca } from '@/lib/client/ports/branding'
import type { Brief } from './brief'
import { buildIdentityPrompt, buildPiecePrompt } from './generation'
import { ESTILOS } from './catalogo-marca'

const corta = (t: string, n: number) => (t.length <= n ? t : `${t.slice(0, n).replace(/\s+\S*$/, '')}…`)

/**
 * El brief del prompt maestro a partir de la ficha y del panel. Las casillas van CORTAS (lección de
 * `generation.ts`): el producto es el nombre de la ficha y, si hay, el problema en una línea. El
 * estilo gráfico entra como parte del carácter ("Brand feel"), junto a las vibras.
 */
export function briefDeMarca(ficha: Pick<Ficha, 'nombre' | 'problema' | 'publico'>, b: BriefMarca): Brief {
  const problema = ficha.problema.trim()
  const estilos = b.estilos.map((e) => ESTILOS.find((x) => x.value === e)?.prompt ?? e)
  return {
    category: 'otro',
    productDescription: problema ? `${ficha.nombre} — ${corta(problema, 90)}` : ficha.nombre,
    brandName: b.nombre.trim(),
    audience: ficha.publico.trim() ? [corta(ficha.publico.trim(), 90)] : [],
    // `feelWords` traduce los chips conocidos; los estilos ya van en inglés y pasan tal cual.
    feel: [...b.vibras, ...estilos],
    style: { palette: [], inspiration: '' },
  }
}

export const promptIdentidad = (ficha: Pick<Ficha, 'nombre' | 'problema' | 'publico'>, b: BriefMarca) =>
  buildIdentityPrompt(briefDeMarca(ficha, b))

// ─── Logos ───────────────────────────────────────────────────────────────────

/**
 * Las opciones de logo, en orden. La 1 es la del flujo viejo (el logo del board, aislado): la que la
 * marca ya "es". Las demás exploran OTRO lockup con la misma paleta y el mismo carácter tipográfico,
 * para que haya entre qué elegir. Una tanda de 4 toma las siguientes 4 de la lista.
 */
const VARIANTES = [
  null, // la del board, tal cual
  'a wordmark only, with one refined custom detail in the lettering',
  'a simple symbol or monogram placed above the wordmark (stacked lockup)',
  'a simple symbol placed to the left of the wordmark (horizontal lockup)',
  'a compact emblem or badge that contains the brand name',
  'a bold monogram of the initial, with the brand name small underneath',
  'an all-lowercase, friendly wordmark with rounded details',
  'an elegant wordmark with generous letter-spacing',
  'a geometric icon built from the initial, next to the wordmark',
  'a hand-drawn feeling wordmark, still clean and legible',
  'a wordmark with a small graphic accent taken from the identity (a leaf, a drop, a line…)',
  'a strong, condensed uppercase wordmark',
] as const

export function promptLogo(nombre: string, opcion: number): string {
  const variante = VARIANTES[opcion % VARIANTES.length]
  if (!variante) return buildPiecePrompt('logo', { brandName: nombre } as Brief)
  return [
    `The attached image is the finished visual identity for "${nombre}".`,
    `Design ONE alternative primary logo for this same brand: ${variante}.`,
    `Spell the brand name exactly "${nombre}". Keep the same colour palette and the same typographic`,
    'character as the identity; change only the lockup.',
    'Output ONLY the logo, isolated and centred on a plain white background, at large size with generous',
    'margins. No packaging, no mockup, no board layout, no swatches, no specimen text, no shadow, no frame.',
  ].join(' ')
}

// ─── Etiqueta y mockup con el logo elegido ───────────────────────────────────

/**
 * El logo elegido va como SEGUNDA imagen y manda sobre el del board: la etiqueta y el mockup tienen
 * que llevar el que el usuario eligió, que puede no ser el que dibujó el board.
 *
 * ⚠️ SE REESCRIBEN LAS FRASES DEL PROMPT VIEJO EN SU LUGAR, no se agrega "usa este logo" al final:
 * el prompt viejo abre con "same logo" / "same brand lockup", y dos instrucciones opuestas en el
 * mismo prompt las gana la primera (ley del repo). `reemplazar` tira si la frase cambió en
 * `generation.ts`: el test lo detecta antes de que salga un prompt contradictorio.
 */
function reemplazar(s: string, de: string, a: string): string {
  if (!s.includes(de)) throw new Error(`prompts-marca: el prompt base ya no dice "${de}" (¿cambió generation.ts?)`)
  return s.replace(de, a)
}

const PRIMERA = ['The attached image is the finished visual identity', 'The FIRST attached image is the finished visual identity'] as const

export function promptEtiqueta(nombre: string): string {
  let p = buildPiecePrompt('etiqueta', { brandName: nombre } as Brief)
  p = reemplazar(p, ...PRIMERA)
  p = reemplazar(p, 'same brand lockup,', 'the logo of the SECOND attached image (the chosen logo, exactly as drawn) as the brand lockup,')
  return p
}

/**
 * Qué objeto dibuja el mockup cuando no hay envase: el producto mismo, o su envase solo si el producto
 * no existe sin él (ver la nota del mockup en `generation.ts`). Con un envase subido se REEMPLAZA en su
 * lugar: dejarlo y agregar "usa este envase" al final serían dos órdenes opuestas —"un sólido va sin
 * envase" contra "ponlo en este envase"— y gana la primera (ley del repo).
 */
const QUE_OBJETO = [
  'Output ONE photorealistic product shot of the product ITSELF, as the buyer holds it after unboxing:',
  'clean, out of any packaging, with the same artwork and the same copy.',
  'If the product only exists inside a container (a liquid, a cream, a powder), that container IS the',
  'product — show the one it is used from, the one carrying the printed artwork.',
  'If the product is a solid object, show the bare object and never invent a container for it.',
  'Never the outer retail packaging: no carton, box, sleeve, blister or wrapper, and never the product',
  'still inside one. If it would normally ship in an outer package, render only what comes out of it.',
].join(' ')

/**
 * El envase que subió el usuario (recortado) es la TERCERA imagen. La orden va de titular, en el lugar
 * donde el prompt base dice qué objeto mostrar, y no en una lista al final: el envase puede traer la
 * etiqueta y el logo de OTRA marca, y una regla lejos de su campo es una sugerencia (ley del repo).
 */
const EN_EL_ENVASE = [
  "Output ONE photorealistic product shot of this brand's product in the container shown in the THIRD",
  'attached image, carrying the same artwork and the same copy.',
  'From that image take ONLY the container format: its shape, silhouette, proportions, container type,',
  'closure (cap, lid, pump, dropper or spout) and material.',
  'That container may be blank and generic or may belong to another brand: ignore everything printed,',
  'labelled or stuck on it — its label, logo, brand name, text, graphics, print colours, badges and',
  'stickers — and ignore its background, lighting, props and hands. Nothing from its branding may',
  "appear: dress it only with this brand's label artwork, logo and colours.",
].join(' ')

/**
 * De dónde sale la forma del mockup:
 *   · `envase`: el envase que subió el usuario en Branding. De él sale solo el FORMATO; lo impreso,
 *     sea genérico o de otra marca, se ignora (`EN_EL_ENVASE`).
 *   · `producto`: una foto de la ficha (la que subió el usuario o la de la tienda, recortada). La foto
 *     es la del competidor o una casera: de ella se toma el objeto, nunca su etiqueta ni su fondo.
 *   · null: se dibuja desde la descripción.
 */
export type ReferenciaMockup = 'envase' | 'producto' | null

export function promptMockup(nombre: string, referencia: ReferenciaMockup): string {
  let p = buildPiecePrompt('mockup', { brandName: nombre } as Brief)
  p = reemplazar(p, ...PRIMERA)
  p = reemplazar(
    p,
    'Reproduce its brand exactly: same logo, same letterforms, same colours, same graphic elements.',
    'Reproduce its brand exactly — same colours, same graphic elements — with the logo of the SECOND attached image (the chosen logo: same letterforms, same symbol, same colours).',
  )
  if (referencia === 'envase') return reemplazar(p, QUE_OBJETO, EN_EL_ENVASE)
  if (referencia !== 'producto') return p
  return [
    p,
    'The THIRD attached image is a photo of the real product: keep its exact shape, proportions, container',
    "type, material and closure, and dress it with this brand's label artwork. Take only the object from",
    'that photo — never its label, its text, its badges or its background.',
  ].join(' ')
}
