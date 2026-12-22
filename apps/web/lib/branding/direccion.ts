// La DIRECCIÓN de una marca de la herramienta nueva: lo que se lee del board de identidad ya generado.
//   · el sistema de diseño (paleta con roles + tipografía): el MISMO prompt y el MISMO schema que el
//     flujo viejo (`brand-system.ts`), ahora por el AI SDK. Sigue siendo la fuente de la landing.
//   · el concepto: una línea que dice qué es la marca, para la vista y el kit.
import { z } from 'zod'
import { structured } from '@/lib/ai-sdk'
import { BRANDING_SYSTEM_PROMPT, SYSTEM_PROMPT } from '@/lib/gemini'
import type { BriefMarca } from '@/lib/client/ports/branding'
import { BRAND_FONTS, BrandSystemExtractSchema, PROMPT_BRAND_SYSTEM, type BrandSystem } from './brand-system'
import { feelWords } from './brief'
import { ESTILOS } from './catalogo-marca'

type Imagen = { data: Buffer; mediaType: string }

/**
 * ⚠️ `BrandSystemExtractSchema` ya es un schema "de salida" (todo en `required`, `font_accent`
 * `.nullable()`, sin `.catch`/`.optional`): pasa por el AI SDK sin que se le caiga ningún campo.
 * Si alguien le agrega un `.optional()`, el modelo lo va a omitir en silencio (ley del repo).
 */
export async function leerSistemaDeMarca(board: Imagen): Promise<{ sistema: BrandSystem; model: string }> {
  const { output, model } = await structured({
    name: 'brand_system_extract',
    schema: BrandSystemExtractSchema,
    system: SYSTEM_PROMPT,
    content: [
      { type: 'file', data: board.data, mediaType: board.mediaType },
      { type: 'text', text: `${PROMPT_BRAND_SYSTEM}\n\nCatálogo de fuentes (elegí SOLO de acá): ${BRAND_FONTS.join(', ')}` },
    ],
    intentos: 2,
  })
  return { sistema: output, model }
}

const ConceptoOut = z.object({ concepto: z.string() })

const MIN_CONCEPTO = 20
const MAX_CONCEPTO = 170

/** El concepto, verificado en código: largo y sin el nombre del producto. */
export function verificarConcepto(c: string, producto: string): string | null {
  const t = c.trim()
  if (t.length < MIN_CONCEPTO) return `El concepto quedó muy corto (${t.length} caracteres). Escribe las dos frases completas.`
  if (t.length > MAX_CONCEPTO) return `El concepto pasa de ${MAX_CONCEPTO} caracteres (${t.length}). Acórtalo.`
  if (producto && t.toLowerCase().includes(producto.toLowerCase())) return 'No nombres el producto: el concepto habla de la marca.'
  return null
}

/**
 * Dos frases cortas: la idea de la marca y cómo se siente. Se lee del board (la marca que el usuario
 * va a ver) y del brief. Sin ejemplo en el prompt: un ejemplo con forma de respuesta vuelve copiado.
 */
export async function escribirConcepto(board: Imagen, b: BriefMarca, producto: string): Promise<string> {
  const caracter = [
    feelWords(b.vibras),
    ...b.estilos.map((e) => ESTILOS.find((x) => x.value === e)?.prompt ?? e),
  ].filter(Boolean).join(', ')
  const { output } = await structured({
    name: 'branding_concepto',
    schema: ConceptoOut,
    system: BRANDING_SYSTEM_PROMPT,
    content: [
      { type: 'file', data: board.data, mediaType: board.mediaType },
      {
        type: 'text',
        text: [
          `La imagen es el board de identidad de la marca "${b.nombre}" para este producto: ${producto}.`,
          caracter ? `Carácter pedido: ${caracter}.` : '',
          'concepto: el concepto de la marca en DOS frases cortas, en español del Perú.',
          'La primera, de dos a cuatro palabras, nombra la idea central. La segunda dice cómo se siente la marca',
          'para quien la compra. Sin el nombre de la marca, sin el nombre del producto, sin promesas médicas y',
          `sin comillas. Máximo ${MAX_CONCEPTO} caracteres en total.`,
        ].filter(Boolean).join('\n'),
      },
    ],
    validate: (o) => verificarConcepto(o.concepto, producto),
    intentos: 3,
  })
  const falla = verificarConcepto(output.concepto, producto)
  if (falla) throw new Error(`concepto inválido tras los reintentos: ${falla}`)
  return output.concepto.trim()
}
