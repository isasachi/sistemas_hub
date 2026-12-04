// El catálogo del panel de branding (vibra, estilo, límites y costos). Lo usan el adaptador simulado,
// el real y el servidor: vive acá y no en un adaptador. Sin imports de servidor (lo lee el cliente).
import type { BrandingCatalogo, EtapaMarca } from '@/lib/client/ports/branding'
import { BRAND_NAME_MAX, BRAND_NAME_MIN, FEEL_CHIPS, FEEL_MAX } from './brief'

/**
 * El estilo gráfico del panel → palabras del prompt. No tenía catálogo en el flujo viejo (allí iban
 * nombres de color y una "inspiración"): entra al board como parte del carácter de la marca.
 */
export const ESTILOS = [
  { value: 'minimalista', label: 'Minimalista', prompt: 'minimal' },
  { value: 'organico', label: 'Orgánico', prompt: 'organic' },
  { value: 'geometrico', label: 'Geométrico', prompt: 'geometric' },
] as const

export const COSTOS: Record<EtapaMarca, number> = { direccion: 1, logos: 4, piezas: 2 }

/** Un rebranding son tres imágenes (logo, etiqueta y mockup): un crédito cada una. */
export const COSTO_REBRANDING = 3

/** Logos por tanda y el máximo por marca (3 tandas, decisión del dueño 2026-10-19). */
export const LOGOS_POR_TANDA = 4
export const MAX_LOGOS = 12

export const CATALOGO_MARCA: BrandingCatalogo = {
  // "Minimalista" vive en Estilo, no en Vibra.
  vibras: FEEL_CHIPS.filter((c) => c.label !== 'Minimalista').map((c) => ({ value: c.label, label: c.label })),
  vibraMax: FEEL_MAX,
  estilos: ESTILOS.map(({ value, label }) => ({ value, label })),
  estiloMax: 2,
  nombreMin: BRAND_NAME_MIN,
  nombreMax: BRAND_NAME_MAX,
  costos: COSTOS,
  costoRebranding: COSTO_REBRANDING,
}
