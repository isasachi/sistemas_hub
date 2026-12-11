// El DIRECTOR DE DISEÑO de un lote de anuncios (2026-12-11, en prueba: `scripts/probe-anuncios-director.ts`).
//
// POR QUÉ: con una sola base por concepto, todo anuncio heredaba su mundo genérico y se leía como
// una plantilla rellena (medido en `scripts/probe-anuncios-director.ts`, 2026-12-11). El director
// ELIGE la variante del concepto que mejor calza con el producto (`variantes.ts`) y escribe el
// SISTEMA DE DISEÑO de la marca y el MUNDO en el que vive el anuncio; la variante conserva su
// composición y su energía, y su aspecto se lleva al de la marca.
//
// De dónde sale: si la ficha pasó por Branding, la paleta, la tipografía, el concepto y el acabado son
// los de la marca (decisión, no lectura: mandan); el director los EXPANDE al mundo del anuncio. Sin
// marca, lo arma desde la foto del producto. El modelo redacta; las paletas con hex inválido o sin
// rol de fondo se rechazan y se reintenta.
import { z } from 'zod'
import { structured } from '@/lib/ai-sdk'
import type { BrandSystem } from '@/lib/branding/brand-system'
import { styleOf } from '@/lib/landing/style-dna'
import type { Ficha } from '@/lib/client/types'
import { esConceptoId, type ConceptoId } from './catalogo'
import { MINIATURA, varianteDe, variantesDe } from './variantes'

/** Lo que Branding sabe de la marca, si la ficha pasó por ahí. */
export interface MarcaDeBranding {
  nombre: string | null
  concepto: string | null
  vibras: string[]
  sistema: BrandSystem
}

const Rol = z.enum(['fondo', 'superficie', 'texto', 'acento', 'apoyo'])

// ⚠️ Schema "de salida" (ley del repo): todo en `required`, sin `.min`/`.max`. Las cuentas las
// verifica `verificarDireccion`.
export const DireccionSchema = z.object({
  paleta: z.array(z.object({ hex: z.string().describe('#RRGGBB'), rol: Rol })).describe(
    'De 4 a 6 colores con su rol; exactamente uno de rol "fondo". Si la marca trae paleta, son SUS colores (puedes agregar a lo sumo un tono de apoyo derivado de ellos).',
  ),
  tipografia: z.object({
    titulares: z.string().describe('Los titulares: familia (si la marca la trae, esa) y su expresión: peso, caja, tracking, contraste. En inglés.'),
    texto: z.string().describe('El texto de apoyo, igual. En inglés.'),
  }),
  mundo: z.string().describe('Dónde vive esta marca: el tipo de espacio, sus superficies y materiales, el momento del día. Concreto y propio de ESTE producto y su público, nunca "fondo limpio" ni "moderno". 2 o 3 frases en inglés.'),
  luz: z.string().describe('La luz de la marca: fuente, dirección, temperatura, dureza y contraste. Una frase en inglés.'),
  objetos: z.array(z.string()).describe('De 3 a 5 objetos o materiales que acompañan al producto en ese mundo, en inglés. Nada que compita con el producto ni que prometa algo.'),
  personas: z.string().describe('Cómo son las personas que aparecen: edad, estilo, vestuario y actitud, del público de la ficha. Una frase en inglés.'),
  recursos: z.string().describe('Los recursos gráficos propios de la marca para los textos y las formas: cajas, trazos, texturas, iconos. Una frase en inglés.'),
  escenas: z.array(z.object({
    concepto: z.string().describe('El id del concepto, tal cual.'),
    variante: z.string().describe('El id de la VARIANTE de ese concepto que mejor calza con este producto, esta marca y este público (de la lista de ese concepto).'),
    porque: z.string().describe('Por qué esa variante y no otra, en una frase.'),
    escena: z.string().describe('Cómo se ve esa variante dentro del mundo de la marca, sin cambiar su composición: qué escena, qué fondo, qué objetos. 1 o 2 frases en inglés.'),
  })).describe('Una por cada concepto pedido.'),
})
export type DireccionAnuncio = z.infer<typeof DireccionSchema>

const HEX = /^#[0-9a-fA-F]{6}$/

export function verificarDireccion(d: DireccionAnuncio, conceptos: string[]): string | null {
  const e: string[] = []
  if (d.paleta.length < 4 || d.paleta.length > 6) e.push('"paleta" lleva de 4 a 6 colores.')
  if (d.paleta.some((c) => !HEX.test(c.hex))) e.push('Cada color de "paleta" va como #RRGGBB.')
  if (d.paleta.filter((c) => c.rol === 'fondo').length !== 1) e.push('"paleta" lleva exactamente un color de rol "fondo".')
  if (d.objetos.length < 3 || d.objetos.length > 5) e.push('"objetos" lleva de 3 a 5 elementos.')
  const faltan = conceptos.filter((c) => !d.escenas.some((x) => x.concepto === c))
  if (faltan.length) e.push(`Falta la escena de: ${faltan.join(', ')}.`)
  for (const x of d.escenas) {
    const v = varianteDe(x.variante)
    if (conceptos.includes(x.concepto) && (!v || v.concepto !== x.concepto)) e.push(`"${x.variante}" no es una variante de ${x.concepto}: elige un id de su lista.`)
  }
  return e.length ? e.join('\n') : null
}

const ROL_BRANDING: Record<string, string> = { background: 'fondo', primary: 'texto', secondary: 'apoyo', accent: 'acento', neutral: 'apoyo' }

function bloqueMarca(m: MarcaDeBranding): string {
  const s = m.sistema
  const dna = styleOf(s.style)
  return [
    'LA MARCA YA TIENE IDENTIDAD (sale de Branding: es una decisión del usuario, no la cambies; expándela):',
    m.nombre ? `  Nombre: ${m.nombre}` : null,
    m.concepto ? `  Concepto: ${m.concepto}` : null,
    m.vibras.length ? `  Vibras: ${m.vibras.join(', ')}` : null,
    `  Paleta: ${s.palette.map((c) => `${c.hex} ${c.name} (${ROL_BRANDING[c.role] ?? c.role})`).join(' · ')}`,
    `  Polaridad: ${s.polarity === 'dark' ? 'oscura' : 'clara'}`,
    `  Tipografía: titulares en ${s.font_family}${s.font_accent ? `, acento en ${s.font_accent}` : ''}`,
    `  Acabado: ${dna.name} — luz: ${dna.light}; fondo: ${dna.background}; tipografía: ${dna.type}`,
  ].filter((l) => l !== null).join('\n')
}

/** El sistema de diseño y el mundo del lote. Una llamada de texto+visión por lote. */
export async function dirigir(opts: {
  ficha: Pick<Ficha, 'nombre' | 'problema' | 'beneficios' | 'publico'>
  producto: { data: Buffer; mediaType: string }
  marca: MarcaDeBranding | null
  /** Los conceptos del lote, con qué es cada uno: el director adapta la escena de cada uno. */
  conceptos: { id: string; que: string }[]
  models?: Parameters<typeof structured>[0]['models']
}): Promise<{ direccion: DireccionAnuncio; model: string }> {
  const ids = opts.conceptos.map((c) => c.id)
  const { output, model } = await structured({
    name: 'direccion_anuncio',
    schema: DireccionSchema,
    system: [
      'Eres el director de diseño de una agencia de anuncios de respuesta directa que vende en Perú.',
      'Tu trabajo es que cada anuncio se vea como una pieza FINAL de esa marca, fotografiada o ilustrada en su propio mundo, y no como una plantilla rellena.',
      'Cada concepto tiene varias VARIANTES: anuncios finales distintos con el mismo mecanismo. Eliges la que mejor calza con el producto y la llevas al mundo de la marca: conservas su composición y su energía, y decides colores, tipografía, escenario, objetos, luz, personas y recursos gráficos.',
      'Nunca inventes textos, sellos, premios ni promesas: no escribes copy.',
    ].join('\n'),
    content: [
      { type: 'file', data: opts.producto.data, mediaType: opts.producto.mediaType },
      { type: 'text', text: [
        'La imagen es el PRODUCTO, con su envase y su etiqueta reales.',
        '',
        `Producto: ${opts.ficha.nombre}`,
        `Problema: ${opts.ficha.problema || 'no indicado'}`,
        `Beneficios: ${opts.ficha.beneficios.join(' | ') || 'no indicados'}`,
        `Público: ${opts.ficha.publico || 'no indicado'}`,
        '',
        opts.marca
          ? bloqueMarca(opts.marca)
          : 'LA MARCA NO TIENE IDENTIDAD DEFINIDA: derívala del envase (sus colores, su material, su tipografía, su nivel de precio) y del público.',
        '',
        'Los conceptos de este lote. Para cada uno, elige la VARIANTE que mejor calza con este producto y esta marca, y escribe su escena:',
        ...opts.conceptos.flatMap((c) => [
          `  ${c.id}: ${c.que}`,
          ...(esConceptoId(c.id) ? variantesDe(c.id).map((v) => `    · ${v.id} — ${v.nombre}. Calza con: ${v.encaja}. ${v.brief.split('. ')[0]}.`) : []),
        ]),
      ].join('\n') },
    ],
    validate: (o) => verificarDireccion(o, ids),
    intentos: 3,
    maxRetries: 0,
    ...(opts.models ? { models: opts.models } : {}),
  })
  return { direccion: output, model }
}

/** La variante con la que se arma un concepto: la que eligió el director, o la de la miniatura. */
export function varianteElegida(concepto: ConceptoId, d: DireccionAnuncio | null | undefined): string {
  const id = d?.escenas.find((e) => e.concepto === concepto)?.variante
  const v = id ? varianteDe(id) : null
  return v && v.concepto === concepto ? v.id : `${concepto}-${MINIATURA[concepto]}`
}

/** El bloque que la instrucción de imagen pega cuando el lote tiene director. En inglés, como el resto. */
export function bloqueDireccion(d: DireccionAnuncio, concepto: string): string[] {
  const escena = d.escenas.find((e) => e.concepto === concepto)?.escena
  return [
    `DESIGN DIRECTION (bring the template into this brand's own world: keep its composition, art style and energy; take colors, setting, props, light and people from here):`,
    `  - World: ${d.mundo}`,
    escena ? `  - This ad's scene: ${escena}` : null,
    `  - Light: ${d.luz}`,
    `  - Props and materials: ${d.objetos.join(', ')}`,
    `  - People: ${d.personas}`,
    `  - Graphic devices: ${d.recursos}`,
  ].filter((l): l is string => !!l)
}

export const paletaDireccion = (d: DireccionAnuncio) =>
  `PALETTE (the brand's, by role — use these exact colors and no others besides the product's own): ${d.paleta.map((c) => `${c.rol === 'fondo' ? 'background' : c.rol === 'superficie' ? 'surfaces' : c.rol === 'texto' ? 'text' : c.rol === 'acento' ? 'accent' : 'support'} ${c.hex}`).join(', ')}. Keep every text at least as readable as in the template.`

export const tipografiaDireccion = (d: DireccionAnuncio) =>
  `TYPOGRAPHY (the brand's): headlines — ${d.tipografia.titulares}; supporting text — ${d.tipografia.texto}. Keep each block's relative size and position from the template.`
