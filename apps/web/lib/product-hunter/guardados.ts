import { isPais, type GuardadoRow } from '@ph/shared'
import type { Guardado } from '@/lib/client/ports'

/** Id de la fila guardada en el formato de `toEntry` (el que usa la UI). */
export const guardadoId = (r: Pick<GuardadoRow, 'niche' | 'page_id' | 'cluster_key'>) =>
  r.cluster_key ? `${r.niche}:${r.page_id}:${r.cluster_key}` : `${r.niche}:${r.page_id}`

/**
 * Fila → lo que pinta el panel "Guardados". El estado se decide en este orden:
 * ya es ficha → dejó de pautarse → cómo se movió el número.
 *
 * ⚠️ Sin re-medición todavía (`anuncios_actuales` null) el delta es 0 contra el
 * número al guardar, no "sin dato": la UI dice "igual que al guardarlo", que es
 * cierto hasta que el worker lo revise.
 */
export function toGuardado(r: GuardadoRow, fichaNombre: string | null): Guardado {
  const base = {
    productoId: guardadoId(r),
    nombre: r.nombre,
    anunciante: r.anunciante,
    pais: isPais(r.country) ? r.country : null,
    guardadoEn: r.guardado_en,
  }
  if (r.ficha_id && fichaNombre) {
    return { ...base, estado: { kind: 'ficha', fichaNombre, fichaId: r.ficha_id } }
  }
  if (!r.activo) return { ...base, estado: { kind: 'inactivo' } }
  const ahora = r.anuncios_actuales ?? r.anuncios_al_guardar
  const delta = ahora - r.anuncios_al_guardar
  return {
    ...base,
    estado: delta >= 0
      ? { kind: 'subio', anuncios: ahora, delta }
      : { kind: 'bajo', anuncios: ahora, delta: -delta },
  }
}
