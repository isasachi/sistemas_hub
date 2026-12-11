// Lo que comparten las plantillas del catálogo (`plantillas.ts`) y los conceptos creativos
// (`conceptos.ts`): el contexto de un lote y los datos que pone el CÓDIGO (oferta, precio, sellos).
// Módulo hoja: así `conceptos.ts` no importa `plantillas.ts`, que lo importa a él.
import { z } from 'zod'
import type { Ficha } from '@/lib/client/types'
import type { Relacion } from '@/lib/client/ports/anuncios'
import type { PlantillaId } from './catalogo'
import type { MarketResearch } from './schemas'
import type { DireccionAnuncio } from './director'

export type Formato = PlantillaId | 'libre'

// ─── El contexto que comparten todas las piezas de un lote ───────────────────

export interface Oferta {
  /** "40 % de descuento + 2 regalos". null = no hay oferta: esa parte no se dibuja. */
  texto: string | null
  /** El descuento como número, si lo es ("40" o "40 %"): sirve para el precio tachado. */
  pct: number | null
  /** Hay regalos: la línea de tiempo dibuja la caja de regalo junto al producto. */
  regalos: boolean
}

export interface ScanProducto {
  productDescription: string
  brandingDescription: string | null
  brandColors: string[] | null
}

export interface Contexto {
  ficha: Pick<Ficha, 'nombre' | 'problema' | 'beneficios' | 'publico' | 'precio' | 'testimonios' | 'confianza'>
  oferta: Oferta
  /** Tráfico frío: no te conoce todavía — sin oferta, sin precio, CTA de conocer. */
  frio: boolean
  angulo: { titulo: string; descripcion: string; gancho: string } | null
  research: MarketResearch | null
  scan: ScanProducto | null
  /** El sistema de diseño del director (en prueba). Sin él, el aspecto sale de la base. */
  direccion?: DireccionAnuncio | null
  /** El lienzo del lote. Sin él, 4:5. */
  relacion?: Relacion
}

const NOMBRE_LIENZO: Record<Relacion, string> = { '4:5': '4:5 portrait', '1:1': '1:1 square', '9:16': '9:16 full-screen vertical (stories and reels)' }

/** En 9:16 la interfaz de stories/reels tapa arriba y abajo. */
export const ZONA_STORIES = 'Keep all text and the product out of the top 14% and the bottom 20% of the canvas (the stories interface covers them); the background extends there.'

/** La primera línea de toda instrucción de imagen: el lienzo pedido. */
export const lienzo = (ctx: Pick<Contexto, 'relacion'>) => `Create a finished static social-media ad, ${NOMBRE_LIENZO[ctx.relacion ?? '4:5']}`

/**
 * Las plantillas están dibujadas en 4:5: en otro lienzo se RECOMPONEN, no se recortan ni se rellenan.
 * En 9:16 además se respeta la zona que tapa la interfaz de stories/reels.
 */
export function reglaLienzo(ctx: Pick<Contexto, 'relacion'>): string | null {
  const r = ctx.relacion ?? '4:5'
  if (r === '4:5') return null
  return [
    `CANVAS: the template is 4:5 but this ad is ${r}. Recompose it for the ${r} canvas: keep every element, the hierarchy and the art style, and redistribute the spacing to fill the frame — never crop an element, letterbox, or add empty bands.`,
    r === '9:16' ? ZONA_STORIES : '',
  ].filter(Boolean).join(' ')
}

/** "40" → 40; "40 %", "40%" → 40; cualquier otra cosa → null. */
export function pctDe(descuento: string): number | null {
  const m = descuento.trim().match(/^(\d{1,2}(?:[.,]\d+)?)\s*%?$/)
  if (!m) return null
  const n = Number(m[1].replace(',', '.'))
  return n > 0 && n < 100 ? n : null
}

/** La oferta tal como la escribió el usuario, lista para imprimirse. Vacío = no hay oferta. */
export function ofertaDe(o: { descuento: string; regalos: string }): Oferta {
  const pct = pctDe(o.descuento)
  const d = pct !== null ? `${pct} % de descuento` : o.descuento.trim()
  const r = o.regalos.trim()
  const regalo = /^\d+$/.test(r) ? `${r} ${r === '1' ? 'regalo' : 'regalos'}` : r ? `${r} de regalo` : ''
  const partes = [d, regalo].filter(Boolean)
  return { texto: partes.length ? partes.join(' + ') : null, pct, regalos: !!r }
}

/** "S/ 89" · "S/ 89.90". */
export const soles = (n: number) => `S/ ${Number.isInteger(n) ? n : n.toFixed(2)}`

/** El precio de antes, derivado del descuento. Solo si los dos son números de verdad. */
export function precioAntes(precio: number, pct: number | null): number | null {
  if (!pct || !(precio > 0)) return null
  return Math.round(precio / (1 - pct / 100))
}

/** Hasta tres sellos de confianza reales, de la ficha. Vacío = la franja se borra. */
export function sellosDe(c: Ficha['confianza']): string[] {
  return [c.envio, c.entrega, c.pagos.length ? c.pagos.slice(0, 2).join(' o ') : '', c.garantia]
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 3)
}

/** Qué casilla de la plantilla reemplaza (el texto que se ve en la imagen 1) y con qué. */
export interface Linea {
  reemplaza: string
  texto: string
}

export const s = (d: string) => z.string().describe(d)

export const SIN_INVENTAR = 'Nunca inventes cifras, plazos, porcentajes, reseñas, premios, garantías ni ingredientes: solo lo que dice la ficha.'
