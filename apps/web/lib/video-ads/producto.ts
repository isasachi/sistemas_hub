// El escaneo del PRODUCTO para el video: qué objeto es y qué dice su etiqueta, leído de la foto.
// Una sola copia del texto: la usan la ruta de siempre (`analyze-product`, foto por FormData) y la
// vista nueva (la foto propia de la ficha, `sesiones.ts`). La sonda `scripts/probe-scan-etiqueta.ts`
// también lo importa, para no desincronizarse.
import type { Part } from '@google/genai'
import { callVideoAds } from './llm'
import { ProductScanOut } from './schemas-out'
import { ProductScanSchema } from './types'

export function instruccionProductScan(p: { productName: string; whatItDoes: string; targetAudience: string }): string {
  return [
    `Product name: ${p.productName}`,
    `What it does: ${p.whatItDoes}`,
    `Target audience: ${p.targetAudience}`,
    'Analyze the product image for a UGC video ad. The two description fields answer',
    'DIFFERENT questions and must not be merged:',
    '',
    'productDescription — the physical OBJECT: shape, size in the hand, material,',
    'closure, colors. Describe the object, never the photograph: no surface it rests',
    'on, no shadow, no light direction, no camera angle, no background, and never',
    'whether it floats. In the video someone holds it in a room.',
    '',
    'brandingDescription — a LETTER-BY-LETTER TRANSCRIPTION of the text printed on',
    'the package: brand, product name, claims, ingredient list, dose, volume. Copy',
    'what is written, in the language of the package; do NOT translate it and do NOT',
    'describe the graphic style. "Minimalist, clinical, high-end dermatological look"',
    'is a style description and is worthless here.',
    'This field is the ONLY source the ad script has for what the product contains:',
    'if an ingredient is not transcribed here, the script cannot name it, and a model',
    'asked for one anyway will supply it from memory and get it wrong.',
    '',
    'Return ProductScan JSON.',
  ].join('\n')
}

/** El escaneo: la foto como part de imagen ANTES del texto. */
export function escanearProducto(img: { mimeType: string; data: string }, p: Parameters<typeof instruccionProductScan>[0]) {
  const parts: Part[] = [{ inlineData: img }, { text: instruccionProductScan(p) }]
  return callVideoAds('product_scan', ProductScanOut, ProductScanSchema, parts)
}
