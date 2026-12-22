// Selección y análisis de las referencias visuales de la ficha activa para Branding (Marca nueva).
//
// No gasta créditos: usa el par de visión (`structured()` → gemini-3.6-flash / respaldo gpt-5.4-nano).
// El resultado se cachea en `branding_sessions.image_analysis` (columna jsonb que antes solo usaba
// rebranding) junto con `urlsAnalizadas`, así si el usuario cambia las fotos de la ficha se re-analiza.
import { z } from 'zod'
import type { FotoFicha } from '@ph/shared'
import { structured } from '@/lib/ai-sdk'
import { BRANDING_SYSTEM_PROMPT } from '@/lib/gemini'

export type BrandingEnProducto = 'ninguno' | 'solo_logo' | 'etiqueta_completa'

export interface ReferenciaVisual {
  version: 1
  /** URLs de la ficha analizadas, en orden (sirve para invalidar si la ficha cambia de fotos). */
  urlsAnalizadas: string[]
  /** La foto más limpia que muestra la marca, el logo o el packaging de referencia. */
  fotoMarcaUrl: string
  /** La foto más limpia que muestra el objeto físico principal. */
  fotoProductoUrl: string
  /** Nombre de la marca referencial visible (para prohibir copiarlo). */
  marcaReferencia: string | null
  /** Descripción corta en inglés del objeto físico real (evita inventar otro producto). */
  productoFisico: string
  tieneLogoReferencia: boolean
  logoReferencia: string | null
  tienePackagingReferencia: boolean
  packagingReferencia: string | null
  /** Cuánto branding lleva físicamente el objeto principal (sin contar la caja exterior). */
  brandingEnProducto: BrandingEnProducto
  superficieProducto: string | null
  /** Nombres de color SIN hex (3–5). */
  paletaReferencia: string[]
  /** 3–6 palabras describiendo el carácter visual de la referencia. */
  esteticaReferencia: string | null
}

// Todo en `required` (contrato del AI SDK: sin `.optional()`, `.nullish()`, `.catch()` ni `.default()`).
export const ReferenciaOut = z.object({
  fotoMarcaIndex: z.number().int(),
  fotoProductoIndex: z.number().int(),
  marcaReferencia: z.string().nullable(),
  productoFisico: z.string(),
  tieneLogoReferencia: z.boolean(),
  logoReferencia: z.string().nullable(),
  tienePackagingReferencia: z.boolean(),
  packagingReferencia: z.string().nullable(),
  brandingEnProducto: z.enum(['ninguno', 'solo_logo', 'etiqueta_completa']),
  superficieProducto: z.string().nullable(),
  paletaReferencia: z.array(z.string()),
  esteticaReferencia: z.string().nullable(),
})

const MAX_COLORES = 5
const BRANDING_VALORES: readonly BrandingEnProducto[] = ['ninguno', 'solo_logo', 'etiqueta_completa']

/**
 * Fotos utilizables como referencia de la ficha: excluye el mockup generado por Branding
 * (`origen === 'branding'`) y prioriza `'subida'` sobre `'tienda'`.
 */
export function fotosReferenciaDeFicha(fotos: readonly FotoFicha[], max = 4): FotoFicha[] {
  const sinBranding = fotos.filter((f) => f.origen !== 'branding' && !!f.url.trim())
  const subidas = sinBranding.filter((f) => f.origen === 'subida')
  const tienda = sinBranding.filter((f) => f.origen === 'tienda')
  return [...subidas, ...tienda].slice(0, Math.max(0, max))
}

export function esReferenciaVisual(v: unknown): v is ReferenciaVisual {
  if (!v || typeof v !== 'object') return false
  const r = v as Partial<ReferenciaVisual>
  return (
    r.version === 1
    && typeof r.fotoMarcaUrl === 'string'
    && typeof r.fotoProductoUrl === 'string'
    && Array.isArray(r.urlsAnalizadas)
    && r.urlsAnalizadas.every((u) => typeof u === 'string')
    && typeof r.brandingEnProducto === 'string'
    && BRANDING_VALORES.includes(r.brandingEnProducto as BrandingEnProducto)
  )
}

/** Devuelve la referencia cacheada solo si coincide exactamente con las fotos actuales de la ficha. */
export function referenciaVigente(v: unknown, fotos: readonly FotoFicha[]): ReferenciaVisual | null {
  if (!esReferenciaVisual(v)) return null
  const actuales = fotosReferenciaDeFicha(fotos).map((f) => f.url)
  if (actuales.length !== v.urlsAnalizadas.length) return null
  for (let i = 0; i < actuales.length; i++) {
    if (actuales[i] !== v.urlsAnalizadas[i]) return null
  }
  return v
}

const limpiarTexto = (s: string | null | undefined, max = 180): string | null => {
  if (!s) return null
  const t = s.replace(/\s+/g, ' ').trim()
  return t ? t.slice(0, max) : null
}

const limpiarColor = (s: string): string | null => {
  const sinHex = s.replace(/#[0-9a-fA-F]{3,8}\b/g, '').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim()
  return sinHex ? sinHex.slice(0, 40) : null
}

const clampIndex = (i: number, len: number): number => {
  if (len <= 0 || !Number.isFinite(i)) return 0
  return Math.max(0, Math.min(len - 1, Math.trunc(i)))
}

export function normalizarReferenciaVisual(out: z.infer<typeof ReferenciaOut>, urls: readonly string[]): ReferenciaVisual {
  const marcaIdx = clampIndex(out.fotoMarcaIndex, urls.length)
  const productoIdx = clampIndex(out.fotoProductoIndex, urls.length)
  const paleta = out.paletaReferencia
    .map(limpiarColor)
    .filter((c): c is string => !!c)
    .filter((c, i, arr) => arr.findIndex((x) => x.toLowerCase() === c.toLowerCase()) === i)
    .slice(0, MAX_COLORES)

  return {
    version: 1,
    urlsAnalizadas: [...urls],
    fotoMarcaUrl: urls[marcaIdx] ?? '',
    fotoProductoUrl: urls[productoIdx] ?? '',
    marcaReferencia: limpiarTexto(out.marcaReferencia, 60),
    productoFisico: limpiarTexto(out.productoFisico, 160) ?? 'the physical product shown in the reference photos',
    tieneLogoReferencia: out.tieneLogoReferencia,
    logoReferencia: out.tieneLogoReferencia ? limpiarTexto(out.logoReferencia, 180) : null,
    tienePackagingReferencia: out.tienePackagingReferencia,
    packagingReferencia: out.tienePackagingReferencia ? limpiarTexto(out.packagingReferencia, 220) : null,
    brandingEnProducto: out.brandingEnProducto,
    superficieProducto: limpiarTexto(out.superficieProducto, 160),
    paletaReferencia: paleta,
    esteticaReferencia: limpiarTexto(out.esteticaReferencia, 80),
  }
}

export async function analizarReferenciasFicha(
  fotos: readonly { url: string; data: Buffer; mediaType: string }[],
  nombreFicha: string,
): Promise<ReferenciaVisual> {
  if (!fotos.length) throw new Error('analizarReferenciasFicha: no hay fotos para analizar')

  const prompt = [
    `You are inspecting ${fotos.length} reference photo(s) for the product "${nombreFicha}".`,
    'Analyze the reference brand and the main physical product carefully. Return JSON matching the schema.',
    '',
    'Rules:',
    '- fotoMarcaIndex: 0-based index of the CLEANEST image showing the main reference brand, logo and/or outer packaging.',
    '  Prefer clean studio photos WITHOUT promotional banners, discount badges (e.g. "+80%", "REGALO"), collages, or unrelated gift bundles.',
    '- fotoProductoIndex: 0-based index of the CLEANEST image showing the main physical product clearly.',
    '  Prefer clean studio photos WITHOUT promotional banners, discount overlays, hands, collages, or secondary gift items.',
    '- marcaReferencia: exact brand name printed on the main product or its box (null if no brand name is visible).',
    '  Ignore secondary gift brands inside a bundle.',
    '- productoFisico: concise English description (max 18 words) of what the MAIN physical object actually is',
    '  (form factor, parts, material). Describe the real item, never invent a bottle of capsules or unrelated container.',
    '- tieneLogoReferencia / logoReferencia: true if a brand logo or wordmark is visible on the packaging or product.',
    '  If true, briefly describe its structure, typographic style and layout in English (without copying the brand text).',
    '- tienePackagingReferencia / packagingReferencia: true if a retail box, label, bottle wrap, pouch or printed packaging is visible.',
    '  If true, briefly describe its visual layout, hierarchy and graphic blocks in English.',
    '- brandingEnProducto (CRITICAL — inspect ONLY the main physical product itself, NOT its outer cardboard box, banners or gifts):',
    '  * "ninguno": the physical product body has NO logo, NO brand name, NO printed label and NO marketing icons on it.',
    '    Functional markings (measurement scales like 1-6, ml ticks, buttons, LEDs, power symbols) do NOT count as branding.',
    '  * "solo_logo": the physical product has only a minimal logo/wordmark printed or engraved directly on its body, without a full label or icon rows.',
    '  * "etiqueta_completa": the physical product is a bottle, jar, tube, pouch or vessel wrapped in a full printed label or marketing graphics.',
    '- superficieProducto: brief description of the physical product surface and any functional markings (null if unremarkable).',
    '- paletaReferencia: 3 to 5 descriptive COLOR NAMES (e.g. "warm cream", "blush beige", "muted terracotta"). NEVER output hex codes (#...).',
    '- esteticaReferencia: 3 to 6 English words describing the visual feel of the reference brand (e.g. "soft minimal warm clinical").',
  ].join('\n')

  const content = [
    ...fotos.flatMap((f, i) => [
      { type: 'text' as const, text: `Image ${i}:` },
      { type: 'file' as const, data: f.data, mediaType: f.mediaType },
    ]),
    { type: 'text' as const, text: prompt },
  ]

  const { output } = await structured({
    name: 'branding_referencias_ficha',
    schema: ReferenciaOut,
    system: BRANDING_SYSTEM_PROMPT,
    content,
    intentos: 2,
    maxRetries: 0,
    timeoutMs: 45_000,
  })

  return normalizarReferenciaVisual(output, fotos.map((f) => f.url))
}
