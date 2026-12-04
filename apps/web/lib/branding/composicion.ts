// La COMPOSICIÓN del rebranding (2026-11-13): lo que la etiqueta dice que lleva el producto —
// ingredientes, fórmula, componentes o materiales—, como lista de filas `componente · cantidad`.
// Puro: lo usan la vista (para saber si el usuario la cambió) y el servidor (para validarla).
//
// ⚠️ EL TOPE ES DE LA IMAGEN, NO DEL FORMULARIO: los modelos de imagen deforman el texto chico y
// cuanto más largo el bloque, más letras salen mal. 8 filas de 40 caracteres es la apuesta inicial,
// SIN MEDIR: antes de subirlo, generar etiquetas con 8, 12 y 16 filas y leerlas.
import type { ComponenteRebranding } from '@/lib/client/ports/branding'

export const COMPOSICION_MAX = 8
export const COMPONENTE_MAX = 40
export const CANTIDAD_MAX = 16

/** Una línea, sin comillas que corten la frase del prompt: lo escribe el usuario (o lo leyó el modelo). */
const linea = (s: string) => s.replace(/["“”«»\n\r\t]/g, ' ').replace(/\s+/g, ' ').trim()

/** Las filas limpias y sin las vacías. NO recorta: pasarse de los topes es un error que se le dice al usuario. */
export function normalizarComposicion(lista: readonly ComponenteRebranding[]): ComponenteRebranding[] {
  return lista.map((c) => ({ nombre: linea(c.nombre), cantidad: linea(c.cantidad) })).filter((c) => c.nombre)
}

/** El primer problema de la lista, en palabras del usuario. null = se puede usar. */
export function errorComposicion(lista: readonly ComponenteRebranding[]): string | null {
  const l = normalizarComposicion(lista)
  if (l.length > COMPOSICION_MAX) return `La composición puede tener hasta ${COMPOSICION_MAX} componentes. Deja los principales.`
  if (l.some((c) => c.nombre.length > COMPONENTE_MAX)) return `Cada componente puede tener hasta ${COMPONENTE_MAX} caracteres. Acorta el nombre.`
  if (l.some((c) => c.cantidad.length > CANTIDAD_MAX)) return `Cada cantidad puede tener hasta ${CANTIDAD_MAX} caracteres.`
  return null
}

export function mismaComposicion(a: readonly ComponenteRebranding[] | null, b: readonly ComponenteRebranding[] | null): boolean {
  const x = normalizarComposicion(a ?? [])
  const y = normalizarComposicion(b ?? [])
  return x.length === y.length && x.every((c, i) => c.nombre === y[i].nombre && c.cantidad === y[i].cantidad)
}

/** Como se escribe en la etiqueta: `Colágeno hidrolizado — 10 g`, o solo el nombre. */
export function filaComposicion(c: ComponenteRebranding): string {
  return c.cantidad ? `${c.nombre} — ${c.cantidad}` : c.nombre
}
