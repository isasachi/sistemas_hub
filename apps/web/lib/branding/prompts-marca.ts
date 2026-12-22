// Los prompts de la herramienta nueva de branding (2026-10-19), armados SOBRE los del flujo viejo
// (`generation.ts`), que siguen siendo la fuente de verdad: el board de identidad sale del mismo
// prompt maestro y las piezas, de las mismas frases medidas. Lo que se agrega acá es lo que el flujo
// viejo no tenía: referencias visuales de la ficha (marca/packaging/logo y producto real), adaptación
// explícita a la vibra/estilo elegidos, varias opciones de logo y piezas hechas con el logo ELEGIDO
// (respetando si el producto físico lleva o no branding en su cuerpo).
//
// ⚠️ Antes de "mejorarlo", leé las lecciones de la cabecera de `generation.ts`: menos instrucción =
// mejor board, y el orden de las frases decide el resultado.
import type { Ficha } from '@/lib/client/types'
import type { BriefMarca } from '@/lib/client/ports/branding'
import type { Brief } from './brief'
import { feelWords } from './brief'
import { buildIdentityPrompt, buildPiecePrompt } from './generation'
import { ESTILOS } from './catalogo-marca'
import type { BrandSystem } from './brand-system'
import type { ReferenciaVisual } from './referencias-ficha'

const corta = (t: string, n: number) => (t.length <= n ? t : `${t.slice(0, n).replace(/\s+\S*$/, '')}…`)

/** Vibra y estilo elegidos traducidos a inglés, o cadena vacía si no se eligió ninguno. */
export function caracterDeBrief(b: Pick<BriefMarca, 'vibras' | 'estilos'>): string {
  const estilos = b.estilos.map((e) => ESTILOS.find((x) => x.value === e)?.prompt ?? e)
  return [feelWords(b.vibras), ...estilos].filter(Boolean).join(', ')
}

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

export interface OpcionesPromptMarca {
  brief?: Pick<BriefMarca, 'vibras' | 'estilos'>
  ref?: ReferenciaVisual | null
  brandSystem?: BrandSystem | null
}

const PRIORIDAD_ROL: Record<string, number> = {
  primary: 0,
  secondary: 1,
  accent: 2,
  background: 3,
  neutral: 4,
}

const limpiarNombreColor = (s: string): string =>
  s.replace(/#[0-9a-fA-F]{3,8}\b/g, '').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim()

/** Extrae solo NOMBRES de color (nunca hex) de `brand_system`, con el rol `primary` como dominante. */
function resumenPaletaMarca(bs?: BrandSystem | null): { dominante: string; todos: string[] } | null {
  const palette = bs?.palette ?? []
  if (!palette.length) return null
  const ordenados = [...palette].sort(
    (a, b) => (PRIORIDAD_ROL[a.role] ?? 9) - (PRIORIDAD_ROL[b.role] ?? 9),
  )
  const todos: string[] = []
  for (const c of ordenados) {
    const n = limpiarNombreColor(c.name)
    if (!n || todos.some((x) => x.toLowerCase() === n.toLowerCase())) continue
    todos.push(n)
    if (todos.length >= 4) break
  }
  if (!todos.length) return null
  const primario = ordenados.find((c) => c.role === 'primary' && limpiarNombreColor(c.name))
  const noFondo = ordenados.find((c) => c.role !== 'background' && limpiarNombreColor(c.name))
  const dominante = limpiarNombreColor(primario?.name ?? noFondo?.name ?? todos[0]) || todos[0]
  return { dominante, todos }
}

/**
 * Reemplaza una frase exacta del prompt base EN SU LUGAR (nunca agrega una orden opuesta al final:
 * dos instrucciones contradictorias en el mismo prompt las gana la primera — ley del repo).
 * `reemplazar` tira si la frase cambió en `generation.ts`, así los tests lo detectan.
 */
function reemplazar(s: string, de: string, a: string): string {
  if (!s.includes(de)) throw new Error(`prompts-marca: el prompt base ya no dice "${de}" (¿cambió generation.ts?)`)
  return s.replace(de, a)
}

const PRIMERA = ['The attached image is the finished visual identity', 'The FIRST attached image is the finished visual identity'] as const

const marcaRefTexto = (ref?: ReferenciaVisual | null) => (ref?.marcaReferencia ? ` "${ref.marcaReferencia}"` : '')

// ─── Identidad ───────────────────────────────────────────────────────────────

export function promptIdentidad(
  ficha: Pick<Ficha, 'nombre' | 'problema' | 'publico'>,
  b: BriefMarca,
  ref?: ReferenciaVisual | null,
): string {
  const base = briefDeMarca(ficha, b)
  if (!ref) return buildIdentityPrompt(base)

  const caracter = caracterDeBrief(b)
  const conEstilo = caracter.length > 0
  const dosImagenes = ref.fotoMarcaUrl !== ref.fotoProductoUrl
  const imgRef = dosImagenes
    ? 'the FIRST attached reference photo (reference brand and packaging) and the SECOND attached reference photo (the real physical product)'
    : 'the attached reference photo (reference brand, packaging and physical product)'
  const nombre = b.nombre.trim()
  const prohibicion =
    `Replace the reference brand completely: NEVER copy the reference brand name${marcaRefTexto(ref)}, ` +
    'its exact logo, promotional banners, discount badges or secondary gift items.'

  // Anclamos la descripción al objeto físico real para no inventar otro formato (p. ej. un frasco de cápsulas).
  const briefRef: Brief = {
    ...base,
    productDescription: `${corta(ficha.nombre, 40)} — ${corta(ref.productoFisico, 85)}`,
    ...(conEstilo
      ? { style: { palette: [], inspiration: '' } }
      : {
          feel: ref.esteticaReferencia ? [ref.esteticaReferencia] : [],
          style: { palette: ref.paletaReferencia, inspiration: '' },
        }),
  }

  const titular = conEstilo
    ? `Create a complete visual identity for "${nombre}", using ${imgRef} as the starting reference for the real physical product and for the original logo/packaging structure — and TRANSFORM that brand language (palette, typography, logo, packaging AND the physical product's own colours) to clearly express the requested Brand feel (${caracter}). ${prohibicion}`
    : `Create a complete visual identity for "${nombre}", adapting it directly from ${imgRef}. Take the real physical product, visual language, colour harmony, typographic register, logo style (if visible) and packaging/label structure as your direct visual reference. ${prohibicion}`

  let p = buildIdentityPrompt(briefRef)
  p = reemplazar(p, 'Create a complete visual identity for the brand below.', titular)

  const recolorIdentidad = conEstilo
    ? `ACTIVELY RECOLOR every coloured part of the physical product (body/shell, top cap/lid, rims, trim, rings/collars, buttons, sliders and tinted windows or reservoirs) to match the new brand's dominant colours — do NOT keep the original reference colours${ref.paletaReferencia.length ? ` (${ref.paletaReferencia.join(', ')})` : ''} on the product; leave only unpainted functional metal (such as stainless steel tips/pins) neutral.`
    : ''

  if (ref.brandingEnProducto === 'ninguno') {
    p = reemplazar(
      p,
      '* Realistic product mockup',
      `* Realistic product mockup (IMPORTANT: the physical product body itself carries NO logo, NO brand name, NO text and NO marketing icons — keep the object surface clean and unbranded, with branding placed ONLY on the outer box/packaging, just like the reference.${recolorIdentidad ? ` ${recolorIdentidad}` : ''})`,
    )
  } else if (ref.brandingEnProducto === 'solo_logo') {
    p = reemplazar(
      p,
      '* Realistic product mockup',
      `* Realistic product mockup (keep the physical product clean, placing ONLY a minimal brand logo directly on its body — no full wrap label or icon rows, just like the reference.${recolorIdentidad ? ` ${recolorIdentidad}` : ''})`,
    )
  } else if (recolorIdentidad) {
    p = reemplazar(p, '* Realistic product mockup', `* Realistic product mockup (${recolorIdentidad})`)
  }

  return p
}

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

export function promptLogo(nombre: string, opcion: number, opts?: OpcionesPromptMarca): string {
  const variante = VARIANTES[opcion % VARIANTES.length]
  const conRefLogo = !!opts?.ref?.tieneLogoReferencia
  const caracter = opts?.brief ? caracterDeBrief(opts.brief) : ''
  const marcaRef = marcaRefTexto(opts?.ref)
  const estiloTxt = caracter ? ` Clearly adapt the logo to the requested brand feel (${caracter}).` : ''

  if (!variante) {
    if (!conRefLogo && !caracter) return buildPiecePrompt('logo', { brandName: nombre } as Brief)
    let p = buildPiecePrompt('logo', { brandName: nombre } as Brief)
    if (conRefLogo) {
      p = reemplazar(p, ...PRIMERA)
      p = reemplazar(
        p,
        'Reproduce its brand exactly: same logo, same letterforms, same colours, same graphic elements. Do not redesign anything and do not invent new elements.',
        `Design the primary logo for "${nombre}" using the colour palette and visual identity of the FIRST attached image, taking the logo visible in the SECOND attached image as structural and typographic reference. NEVER copy the reference brand name${marcaRef} or reproduce its exact symbol.${estiloTxt}`,
      )
      return p
    }
    return `${p} Keep the logo faithful to the requested brand feel (${caracter}).`
  }

  if (conRefLogo) {
    return [
      `The FIRST attached image is the finished visual identity for "${nombre}".`,
      `Design ONE alternative primary logo for this same brand: ${variante}.`,
      `Use the logo visible in the SECOND attached image only as a subtle structural and typographic reference — NEVER copy the reference brand name${marcaRef} or its exact symbol.`,
      `Spell the brand name exactly "${nombre}". Keep the colour palette of the FIRST attached image and adapt the lockup${caracter ? ` to the requested brand feel (${caracter})` : ' to the identity'}.`,
      'Output ONLY the logo, isolated and centred on a plain white background, at large size with generous',
      'margins. No packaging, no mockup, no board layout, no swatches, no specimen text, no shadow, no frame.',
    ].join(' ')
  }

  return [
    `The attached image is the finished visual identity for "${nombre}".`,
    `Design ONE alternative primary logo for this same brand: ${variante}.`,
    `Spell the brand name exactly "${nombre}". Keep the same colour palette and the same typographic`,
    `character as the identity${caracter ? `, reflecting the requested brand feel (${caracter})` : ''}; change only the lockup.`,
    'Output ONLY the logo, isolated and centred on a plain white background, at large size with generous',
    'margins. No packaging, no mockup, no board layout, no swatches, no specimen text, no shadow, no frame.',
  ].join(' ')
}

// ─── Etiqueta y mockup con el logo elegido ───────────────────────────────────

/**
 * El logo elegido va como SEGUNDA imagen y manda sobre el del board: la etiqueta y el mockup tienen
 * que llevar el que el usuario eligió, que puede no ser el que dibujó el board.
 */
export function promptEtiqueta(
  nombre: string,
  opts?: OpcionesPromptMarca & { conImagenReferencia?: boolean },
): string {
  let p = buildPiecePrompt('etiqueta', { brandName: nombre } as Brief)
  p = reemplazar(p, ...PRIMERA)
  p = reemplazar(p, 'same brand lockup,', 'the logo of the SECOND attached image (the chosen logo, exactly as drawn) as the brand lockup,')

  const caracter = opts?.brief ? caracterDeBrief(opts.brief) : ''
  const marcaRef = marcaRefTexto(opts?.ref)

  if (opts?.conImagenReferencia) {
    const adaptacion = caracter
      ? `Use the THIRD attached image as structural reference for the packaging/label design (layout, hierarchy and graphic blocks), restyled and adapted to clearly express the requested brand feel (${caracter}), using the palette of the FIRST attached image and the chosen logo of the SECOND attached image. NEVER copy the reference brand name${marcaRef}, promotional banners, discount badges or secondary gift items from the THIRD attached image.`
      : `Use the THIRD attached image as structural reference for the packaging/label design (layout, hierarchy and graphic blocks), adapted directly for "${nombre}" with the palette of the FIRST attached image and the chosen logo of the SECOND attached image. NEVER copy the reference brand name${marcaRef}, promotional banners, discount badges or secondary gift items from the THIRD attached image.`
    p = reemplazar(p, 'Do not restyle it, do not rearrange its elements and do not invent new ones.', adaptacion)
  } else if (caracter) {
    p = reemplazar(
      p,
      'Do not restyle it, do not rearrange its elements and do not invent new ones.',
      `Keep it faithful to the FIRST attached image while ensuring the label reflects the requested brand feel (${caracter}).`,
    )
  }

  if (opts?.ref?.productoFisico) {
    p = reemplazar(
      p,
      'ingredients, directions of use, warnings, storage, net weight',
      `details appropriate for ${opts.ref.productoFisico}: ingredients or technical specifications, directions of use, warnings, storage/care and net content — never invent supplement capsules or unrelated ingredients`,
    )
  }

  return p
}

/**
 * Qué objeto dibuja el mockup cuando no hay envase: el producto mismo, o su envase solo si el producto
 * no existe sin él (ver la nota del mockup en `generation.ts`). Con un envase subido o con un
 * producto sin branding se REEMPLAZA en su lugar (ley del repo: nunca dejar órdenes opuestas).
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
 * donde el prompt base dice qué objeto mostrar, y no en una lista al final.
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
 *   · `producto`: una foto de la ficha (la que subió el usuario o la de la tienda, recortada).
 *     Si el análisis detecta `brandingEnProducto === 'ninguno'`, el mockup adjunta SOLO 2 imágenes
 *     (`[board, productoRecortado]`) y mantiene el cuerpo del producto limpio y sin branding.
 *   · null: se dibuja desde la descripción.
 */
export type ReferenciaMockup = 'envase' | 'producto' | null

export function promptMockup(
  nombre: string,
  referencia: ReferenciaMockup,
  opts?: OpcionesPromptMarca,
): string {
  const caracter = opts?.brief ? caracterDeBrief(opts.brief) : ''
  const conEstilo = caracter.length > 0
  const branding = opts?.ref?.brandingEnProducto ?? 'etiqueta_completa'
  const marcaRef = marcaRefTexto(opts?.ref)
  const paleta = resumenPaletaMarca(opts?.brandSystem)
  const paletaTxt = paleta
    ? ` Use the new brand's dominant colour "${paleta.dominante}" (palette: ${paleta.todos.join(', ')}) as the finish for those coloured parts.`
    : ''
  const noRefColors =
    conEstilo && opts?.ref?.paletaReferencia?.length
      ? ` Do NOT keep the original reference colours (${opts.ref.paletaReferencia.join(', ')}) on the cap, rims, collars, buttons, sliders or tinted window.`
      : ''

  // Caso crítico (p. ej. sesión f838a87a): el producto físico no lleva logo ni iconos en su cuerpo.
  // Se adjuntan SOLO 2 imágenes: [board, productoRecortado] — ni siquiera se manda el logo.
  if (referencia === 'producto' && branding === 'ninguno') {
    let p = buildPiecePrompt('mockup', { brandName: nombre } as Brief)
    p = reemplazar(p, ...PRIMERA)
    p = reemplazar(
      p,
      'Reproduce its brand exactly: same logo, same letterforms, same colours, same graphic elements. Do not redesign anything and do not invent new elements.',
      `Take from the FIRST attached image ONLY the brand's colour palette, material finishes and editorial studio mood${caracter ? ` (${caracter})` : ''}.`,
    )
    p = reemplazar(
      p,
      QUE_OBJETO,
      [
        'Output ONE photorealistic studio product shot of the EXACT physical product shown in the SECOND attached image.',
        'CRITICAL — UNBRANDED PRODUCT: the reference product has NO logo, NO brand name, NO marketing text and NO icons printed on its body.',
        'Keep the physical product surface 100% CLEAN and UNBRANDED: NEVER print, engrave, stamp, emboss or stick any logo, brand name, label, badge, claim or icon onto the product.',
        `RECOLOR THE PRODUCT TO THIS BRAND'S PALETTE: keep ONLY the exact shape, proportions, structure and functional markings (such as numeric measurement scales, buttons, LEDs or nozzles) from the SECOND attached image — NOT its original colours. ACTIVELY RECOLOR every coloured part of the product (body/shell, top cap/rim, trim, rings/collars, buttons, sliders and tinted windows or reservoirs) to match the dominant brand colours of the FIRST attached image${caracter ? ` (${caracter})` : ''}, leaving only unpainted functional metal (such as stainless steel tips/pins) neutral.${paletaTxt}${noRefColors} Harmonize the studio surface and editorial lighting with the same brand palette.`,
        'Ignore any outer box, background, promotional banners, text or secondary gift items from the SECOND attached image.',
      ].join(' '),
    )
    p = reemplazar(
      p,
      'no text other than what belongs on the container.',
      'no brand logo, no brand name, no icons, no badges, no label and no marketing text anywhere on the product or in the image.',
    )
    return p
  }

  let p = buildPiecePrompt('mockup', { brandName: nombre } as Brief)
  p = reemplazar(p, ...PRIMERA)
  p = reemplazar(
    p,
    'Reproduce its brand exactly: same logo, same letterforms, same colours, same graphic elements.',
    'Reproduce its brand exactly — same colours, same graphic elements — with the logo of the SECOND attached image (the chosen logo: same letterforms, same symbol, same colours).',
  )

  if (referencia === 'envase') {
    p = reemplazar(p, QUE_OBJETO, EN_EL_ENVASE)
    return caracter ? `${p} Adapt the applied label artwork and studio mood to the requested brand feel (${caracter}).` : p
  }
  if (referencia !== 'producto') {
    return caracter ? `${p} Keep the product styling and studio mood aligned with the requested brand feel (${caracter}).` : p
  }

  if (branding === 'solo_logo') {
    return reemplazar(
      p,
      QUE_OBJETO,
      [
        'Output ONE photorealistic studio product shot of the EXACT physical product shown in the THIRD attached image.',
        'Keep its exact shape, proportions, container type, material and closure. Strip any original brand name, text, badges, background and secondary items from the THIRD attached image.',
        'Place ONLY the chosen logo from the SECOND attached image subtly on the product body in the same placement and scale as the original mark — NO full wrap label, NO marketing copy blocks, NO feature claims and NO rows of icons.',
        `RECOLOR THE PRODUCT TO THIS BRAND'S PALETTE: actively recolor every coloured part of the product (body/shell, top cap/rim, trim, rings/collars, buttons, sliders and tinted windows or reservoirs) to match the dominant brand colours of the FIRST attached image${caracter ? ` (${caracter})` : ''}, leaving only unpainted functional metal neutral.${paletaTxt}${noRefColors} Harmonize the lighting and background with the same brand palette.`,
      ].join(' '),
    )
  }

  const recolorEnvase =
    paleta || conEstilo
      ? `RECOLOR the container's cap, lid, closure, pump, rims, trim and accent parts to match the dominant brand colours of the FIRST attached image, leaving only unpainted functional metal neutral.${paletaTxt}${noRefColors}`
      : ''

  return [
    p,
    'The THIRD attached image is a photo of the real product: keep its exact shape, proportions, container',
    "type, material and closure, and dress it with this brand's label artwork. Take only the object from",
    `that photo — never its label, its brand name${marcaRef}, its text, its badges or its background.`,
    recolorEnvase,
    caracter ? `Adapt the label styling and studio mood to the requested brand feel (${caracter}).` : '',
  ].filter(Boolean).join(' ')
}
