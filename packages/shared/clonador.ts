// Contrato compartido y 100 % PURO del Clonador de Product Page (2026-12-19).
//
// ⚠️ SOLO `zod` — PROHIBIDO importar `node:*`, Next, React o Playwright acá:
// `apps/web` consume `@ph/shared` también desde componentes cliente.
// La comprobación DNS real anti-SSRF vive en el worker (`apps/worker/lib/clonador/capturar.ts`)
// y en `@ph/shared/tienda`.
import { z } from 'zod'

export const CAPTURA_ESTADOS = ['pendiente', 'capturando', 'lista', 'error'] as const
export type CapturaEstado = (typeof CAPTURA_ESTADOS)[number]

export const ASSET_ROLES = [
  'hero',
  'galeria_producto',
  'banner',
  'beneficio',
  'comparativa',
  'antes_despues',
  'testimonio',
  'icono',
  'badge',
  'fondo',
  'general',
] as const
export type AssetRol = (typeof ASSET_ROLES)[number]

export const CapturaScreenshotSchema = z.object({
  vista: z.enum(['mobile', 'desktop']),
  indice: z.number().int().nonnegative(),
  url: z.string(),
  ancho: z.number().int().positive(),
  alto: z.number().int().positive(),
  scrollY: z.number().int().nonnegative(),
})
export type CapturaScreenshot = z.infer<typeof CapturaScreenshotSchema>

export const CapturaDesignTokensSchema = z.object({
  fondo: z.string(),
  superficie: z.string(),
  texto: z.string(),
  textoSuave: z.string(),
  acento: z.string(),
  ctaFondo: z.string(),
  ctaTexto: z.string(),
  fuenteTitulos: z.string(),
  fuenteCuerpo: z.string(),
  radioControles: z.string(),
  radioTarjetas: z.string(),
  esOscuro: z.boolean(),
})
export type CapturaDesignTokens = z.infer<typeof CapturaDesignTokensSchema>

export const CapturaSeccionPistasSchema = z.object({
  tienePrecio: z.boolean(),
  tieneAgregarCarrito: z.boolean(),
  tieneVariantes: z.boolean(),
  tieneAcordeon: z.boolean(),
  tieneTestimonios: z.boolean(),
  tieneTablaComparativa: z.boolean(),
  esBarraFija: z.boolean(),
  cantidadImagenes: z.number().int().nonnegative(),
})
export type CapturaSeccionPistas = z.infer<typeof CapturaSeccionPistasSchema>

export const CapturaSeccionEstilosSchema = z.object({
  fondo: z.string().nullable(),
  texto: z.string().nullable(),
  padding: z.string(),
  maxWidth: z.string(),
  display: z.string(),
  columnas: z.number().int().min(1).max(6),
  alineacion: z.string(),
  position: z.string(),
  ancho: z.number().int().nonnegative(),
  alto: z.number().int().nonnegative(),
})
export type CapturaSeccionEstilos = z.infer<typeof CapturaSeccionEstilosSchema>

export const CapturaSeccionDomSchema = z.object({
  indice: z.number().int().nonnegative(),
  idDom: z.string(),
  tag: z.string(),
  y: z.number(),
  alto: z.number(),
  titulo: z.string(),
  textos: z.array(z.string()),
  ctas: z.array(z.string()),
  pistas: CapturaSeccionPistasSchema,
  zona: z.enum(['header', 'main', 'footer']).optional(),
  visibleMovil: z.boolean().optional(),
  visibleDesktop: z.boolean().optional(),
  screenshotMovilUrl: z.string().nullable().optional(),
  screenshotDesktopUrl: z.string().nullable().optional(),
  htmlEsqueleto: z.string().optional(),
  estilosMovil: CapturaSeccionEstilosSchema.optional(),
  estilosDesktop: CapturaSeccionEstilosSchema.optional(),
})
export type CapturaSeccionDom = z.infer<typeof CapturaSeccionDomSchema>

export const CapturaAssetSchema = z.object({
  id: z.string(),
  urlOrigen: z.string(),
  urlCopia: z.string().nullable(),
  tipo: z.enum(['imagen', 'svg']),
  svgCodigo: z.string().nullable(),
  alt: z.string(),
  seccionIndice: z.number().int().nullable(),
  ancho: z.number().int().nonnegative(),
  alto: z.number().int().nonnegative(),
  ratio: z.string(),
  rol: z.enum(ASSET_ROLES),
})
export type CapturaAsset = z.infer<typeof CapturaAssetSchema>

export const CapturaProductoDetectadoSchema = z.object({
  titulo: z.string(),
  descripcion: z.string(),
  precioTexto: z.string(),
  moneda: z.string(),
  esShopify: z.boolean(),
  layoutDesktopColumnas: z.number().int().min(1).max(3),
})
export type CapturaProductoDetectado = z.infer<typeof CapturaProductoDetectadoSchema>

export const CapturaPaginaSchema = z.object({
  version: z.literal(1),
  urlFinal: z.string(),
  dominio: z.string(),
  capturadaEn: z.string(),
  altoMovil: z.number().int().nonnegative(),
  producto: CapturaProductoDetectadoSchema,
  tokens: CapturaDesignTokensSchema,
  screenshots: z.array(CapturaScreenshotSchema),
  secciones: z.array(CapturaSeccionDomSchema),
  assets: z.array(CapturaAssetSchema),
})
export type CapturaPagina = z.infer<typeof CapturaPaginaSchema>

/** Fila completa de `public.clonador_sessions`. */
export interface ClonadorSesionRow {
  id: string
  user_id: string
  ficha_id: string
  source_url: string
  source_domain: string
  titulo: string
  opciones: Record<string, unknown>

  captura_estado: CapturaEstado
  captura_intentos: number
  captura_desde: string | null
  captura_error: string | null
  captura: CapturaPagina | null

  analisis_estado: 'analizando' | 'listo' | 'error' | null
  analisis_desde: string | null
  analisis_error: string | null
  blueprint: unknown

  generacion_estado: 'generando' | 'listo' | 'parcial' | 'error' | null
  generacion_desde: string | null
  generacion_error: string | null
  assets: unknown
  secciones_codigo: unknown
  preview_html: string | null

  creada_en: string
  actualizada_en: string
}

/** Comprueba si una IP literal IPv4 o IPv6 pertenece a un rango privado o reservado (sin `node:net`). */
function esIpLiteralPrivada(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase()
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h)
  if (ipv4) {
    const octetos = ipv4.slice(1).map(Number)
    if (octetos.some((n) => n < 0 || n > 255)) return true
    const [a, b] = octetos
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    )
  }
  if (h.includes(':')) {
    return (
      h === '::' ||
      h === '::1' ||
      h.startsWith('fc') ||
      h.startsWith('fd') ||
      h.startsWith('fe80') ||
      h.startsWith('::ffff:')
    )
  }
  return false
}

/**
 * Valida una URL de landing pegada por el usuario sin tocar red ni DNS (seguro en navegador y edge).
 * La resolución DNS anti-SSRF se valida adicionalmente en el worker antes de navegar con Playwright.
 */
export function validarUrlPublicaBasica(
  raw: string,
): { ok: true; url: string; domain: string } | { ok: false; error: string } {
  const limpio = raw.trim()
  if (!limpio) {
    return { ok: false, error: 'Pega el enlace de la landing de producto que quieres clonar.' }
  }
  let u: URL
  try {
    u = new URL(limpio)
  } catch {
    return { ok: false, error: 'Ese enlace no es válido. Pega la dirección completa empezando por https://.' }
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    return { ok: false, error: 'Solo aceptamos enlaces web (http:// o https://).' }
  }
  if (u.port && u.port !== '80' && u.port !== '443') {
    return { ok: false, error: 'Ese enlace usa un puerto no permitido. Pega una página pública de tienda.' }
  }
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return { ok: false, error: 'Ese enlace apunta a una dirección interna. Pega una página pública de producto.' }
  }
  if (esIpLiteralPrivada(host)) {
    return { ok: false, error: 'Ese enlace apunta a una IP privada o reservada. Pega una página pública de producto.' }
  }
  const dominio = host.replace(/^www\./, '')
  if (/(^|\.)(whatsapp\.com|wa\.me|wa\.link)$/.test(dominio)) {
    return { ok: false, error: 'Ese enlace es de WhatsApp. Pega el de la landing donde se vende el producto.' }
  }
  if (/(^|\.)(facebook\.com|fb\.com|fb\.me|m\.me|instagram\.com|tiktok\.com|messenger\.com)$/.test(dominio)) {
    return { ok: false, error: 'Ese enlace es de una red social. Pega el de la página de producto.' }
  }
  if (/(^|\.)(apps\.apple\.com|itunes\.apple\.com|play\.google\.com)$/.test(dominio)) {
    return { ok: false, error: 'Ese enlace es de una tienda de apps. Pega el de una landing de producto.' }
  }
  return { ok: true, url: u.toString(), domain: dominio }
}
