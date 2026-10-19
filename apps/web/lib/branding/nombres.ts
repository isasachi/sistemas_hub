// Nombres de marca propuestos para la ficha (herramienta nueva). Texto: no gasta créditos. El prompt
// es el de `nombre-sugerido` (flujo viejo), con el producto y el público tomados de la ficha.
import { z } from 'zod'
import { structured } from '@/lib/ai-sdk'
import { BRANDING_SYSTEM_PROMPT } from '@/lib/gemini'
import type { Ficha } from '@/lib/client/types'
import type { BriefMarca } from '@/lib/client/ports/branding'
import { BRAND_NAME_MAX, cleanNameSuggestions, feelWords } from './brief'
import { ESTILOS } from './catalogo-marca'

// `max` generoso a propósito: el recorte duro (BRAND_NAME_MAX) lo hace `cleanNameSuggestions`, que
// descarta en vez de truncar. Sin `.min()` por nombre: un nombre corto no tumba el parse entero.
const NombresOut = z.object({ names: z.array(z.string()) })

/** Cuántos chips muestra la vista por pedido. */
const POR_PEDIDO = 4

export async function sugerirNombres(ficha: Pick<Ficha, 'nombre' | 'problema' | 'publico'>, b: BriefMarca): Promise<string[]> {
  const caracter = [feelWords(b.vibras), ...b.estilos.map((e) => ESTILOS.find((x) => x.value === e)?.prompt ?? e)].filter(Boolean).join(', ')
  const actual = b.nombre.trim()
  const prompt = [
    'Propose 6 brand names for the product below.',
    '',
    `Product: ${ficha.nombre}${ficha.problema.trim() ? ` — ${ficha.problema.trim()}` : ''}`,
    ficha.publico.trim() ? `Buyer: ${ficha.publico.trim()}` : '',
    caracter ? `Brand feel: ${caracter}` : '',
    actual ? `Do not propose "${actual}" again.` : '',
    '',
    'Rules:',
    '- Names a Latin-American buyer can read, say and remember. Spanish, or an invented',
    '  word that sounds natural in Spanish. No English marketing words.',
    `- One or two words, never over ${BRAND_NAME_MAX} characters, no punctuation, no slogans,`,
    '  no legal suffixes (SAC, SRL) and no descriptive labels ("Magnesio Premium").',
    '- Vary the register: some evocative, some invented, some plain. Six near-identical',
    '  names are worth one name.',
  ].filter(Boolean).join('\n')

  const { output } = await structured({
    name: 'branding_names', schema: NombresOut, system: BRANDING_SYSTEM_PROMPT,
    content: [{ type: 'text', text: prompt }],
  })
  return cleanNameSuggestions(output.names.filter((n) => n.trim().toLowerCase() !== actual.toLowerCase())).slice(0, POR_PEDIDO)
}
