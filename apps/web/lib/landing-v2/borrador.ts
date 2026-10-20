// Datos de partida de una landing v2 a partir de la ficha, y qué falta para analizar. Puro (sin I/O):
// lo usan el servidor y el adaptador simulado. La regla de "ningún dato del producto se pide dos
// veces": nombre, precio, condiciones, nicho y foto salen de la ficha; la investigación, de la
// última landing de esa ficha.
import { fotoPropia, type CategoryId, type FotoFicha } from '@ph/shared'
import { SECTION_IDS } from './catalog'
import type { LandingBorrador, LandingDatos, LandingNicho } from '@/lib/client/ports/landing'

/** Lo que el borrador lee de la ficha. */
export interface FichaParaLanding {
  nombre: string
  precio: number
  nicho: CategoryId | null
  fotos: FotoFicha[]
  testimonios: string[]
  confianza: { pagos: string[]; entrega: string; envio: string; garantia: string }
}

const NICHO: Partial<Record<CategoryId, LandingNicho>> = {
  salud: 'health', ortopedia: 'health', suplementos: 'health', descanso: 'health',
  belleza: 'beauty', fitness: 'fitness', hogar: 'home', cocina: 'home',
}

const NICHO_OTRO: Partial<Record<CategoryId, string>> = {
  mascotas: 'Mascotas', bebes: 'Bebés y niños', tecnologia: 'Tecnología', auto: 'Auto', moda: 'Moda',
}

/** "Pago contra entrega · Yape, Plin · Entrega en 24/48 horas · Envío gratis · Garantía de 30 días" */
export function condicionesDe(c: FichaParaLanding['confianza']): string {
  const contra = c.pagos.some((p) => /contra ?entrega/i.test(p))
  const otros = c.pagos.filter((p) => !/contra ?entrega/i.test(p)).join(', ')
  return [
    contra && 'Pago contra entrega',
    otros,
    c.entrega && `Entrega en ${c.entrega}`,
    c.envio,
    c.garantia,
  ].filter(Boolean).join(' · ')
}

/** Los testimonios de la ficha, en un bloque que la investigación puede citar literal. */
function bloqueTestimonios(t: string[]): string {
  return t.length ? `\n\nTestimonios reales de clientes:\n${t.map((x) => `"${x}"`).join('\n')}` : ''
}

export function borradorDe(f: FichaParaLanding, previa: LandingDatos | null): LandingBorrador {
  const nicho = f.nicho ? NICHO[f.nicho] ?? 'other' : 'other'
  const investigacion = previa?.investigacion.trim()
    ? previa.investigacion
    : bloqueTestimonios(f.testimonios).trim()
  return {
    fotoProducto: fotoPropia(f.fotos)?.url ?? null,
    datos: {
      nombreEnvase: previa?.nombreEnvase || f.nombre,
      nicho: previa?.nicho ?? nicho,
      nichoOtro: previa?.nichoOtro ?? (nicho === 'other' && f.nicho ? NICHO_OTRO[f.nicho] ?? null : null),
      investigacion,
      investigacionArchivo: previa?.investigacion.trim() ? previa.investigacionArchivo : null,
      packs: previa?.packs.length
        ? previa.packs
        : f.precio > 0 ? [{ nombre: '1 unidad', cantidad: 1, precio: f.precio, antes: null, etiqueta: null }] : [],
      condiciones: previa?.condiciones ?? condicionesDe(f.confianza),
      fotosPrueba: previa?.fotosPrueba ?? [],
      secciones: previa?.secciones.length ? previa.secciones : [...SECTION_IDS],
    },
  }
}

/** Lo que falta para analizar, en el orden del panel. Vacío = se puede analizar. */
export function faltanParaAnalizar(d: LandingDatos, fotoProducto: string | null): string[] {
  const out: string[] = []
  if (!fotoProducto) out.push('la foto de tu producto')
  if (!d.nombreEnvase.trim()) out.push('el nombre en el envase')
  if (d.nicho === 'other' && !d.nichoOtro?.trim()) out.push('cuál es tu nicho')
  if (!d.investigacion.trim()) out.push('tu investigación de mercado')
  if (!d.packs.some((p) => p.nombre.trim() && p.cantidad >= 1 && p.precio > 0)) out.push('al menos un pack con precio')
  if (!d.secciones.length) out.push('al menos una sección')
  return out
}
