import { describe, expect, it } from 'vitest'
import { claveDelUnido, duracionMontaje, hayRecortes, montajePorDefecto, MontajeSchema, validarMontaje } from './montaje'

const DUR = [3, 9, 1]

describe('montaje', () => {
  it('por defecto: todos los clips en orden y enteros', () => {
    expect(montajePorDefecto(DUR)).toEqual([
      { clip: 1, desde: 0, hasta: 3 }, { clip: 2, desde: 0, hasta: 9 }, { clip: 3, desde: 0, hasta: 1 },
    ])
    expect(duracionMontaje(montajePorDefecto(DUR))).toBe(13)
  })

  it('valida contra los clips reales, con el motivo en español', () => {
    expect(validarMontaje(montajePorDefecto(DUR), DUR)).toBeNull()
    expect(validarMontaje([], DUR)).toMatch(/vacío/)
    expect(validarMontaje([{ clip: 4, desde: 0, hasta: 1 }], DUR)).toMatch(/clip 4 no existe/)
    expect(validarMontaje([{ clip: 1, desde: 0, hasta: 3.5 }], DUR)).toMatch(/termina después del final/)
    expect(validarMontaje([{ clip: 1, desde: 1, hasta: 1.1 }], DUR)).toMatch(/demasiado corto/)
    // el mp4 dura un fotograma más que lo pedido: no es un error
    expect(validarMontaje([{ clip: 1, desde: 0, hasta: 3.04 }], DUR)).toBeNull()
  })

  it('reordenar o repetir clips enteros NO es recortar (se pega sin recodificar)', () => {
    expect(hayRecortes([{ clip: 2, desde: 0, hasta: 9 }, { clip: 1, desde: 0, hasta: 3 }], DUR)).toBe(false)
    expect(hayRecortes([{ clip: 2, desde: 0.5, hasta: 9 }], DUR)).toBe(true)
    expect(hayRecortes([{ clip: 2, desde: 0, hasta: 8 }], DUR)).toBe(true)
  })

  it('la clave del unido sin montaje es la de siempre (los ya guardados se reusan)', () => {
    expect(claveDelUnido(['a', 'b'], null)).toBe('a|b')
    expect(claveDelUnido(['a', 'b'], [{ clip: 2, desde: 0, hasta: 1 }])).toBe('a|b#2:0.00-1.00')
  })

  it('el schema acota el tamaño', () => {
    expect(MontajeSchema.safeParse([]).success).toBe(false)
    expect(MontajeSchema.safeParse(Array.from({ length: 61 }, () => ({ clip: 1, desde: 0, hasta: 1 }))).success).toBe(false)
  })
})
