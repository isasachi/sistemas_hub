import { describe, expect, it } from 'vitest'
import { PLANTILLA_VIDEO_IDS, PLANTILLAS_VIDEO } from './plantillas'
import { GUIONES } from '../../scripts/plantillas-video/guiones'
import { fugasDeEncuadre, fugasDeEscenario, fugasDeGrafico, fugasDeTiempo } from './autonomo'
import { LOTE_MAX_CHARS } from './lotes'
import { MAX_DURATION } from './kie'

describe('catálogo de plantillas de video', () => {
  it('cada plantilla tiene su guion, y al revés', () => {
    expect(PLANTILLAS_VIDEO.map((p) => p.id)).toEqual([...PLANTILLA_VIDEO_IDS])
    expect(GUIONES.map((g) => g.id).sort()).toEqual([...PLANTILLA_VIDEO_IDS].sort())
  })
})

// Los guiones van al MISMO render por toma de producción: cumplen sus reglas medidas.
describe.each(GUIONES)('guion $id', (g) => {
  it('cada toma entra en un clip (≤ 15 s y ≤ el tope de habla medido)', () => {
    for (const t of g.tomas) {
      expect(t.duracionSeg).toBeLessThanOrEqual(MAX_DURATION)
      expect(t.locucion.length).toBeLessThanOrEqual(LOTE_MAX_CHARS)
    }
  })
  it('el movimiento ocurre dentro del plano del ancla y no nombra el lugar', () => {
    for (const t of g.tomas) {
      expect(fugasDeEncuadre(t.movimiento), t.movimiento).toEqual([])
      expect(fugasDeEscenario(t.movimiento), t.movimiento).toEqual([])
      expect(fugasDeTiempo(t.movimiento), t.movimiento).toEqual([])
    }
  })
  it('la escena es lo filmado: sin gráficos de edición', () => {
    for (const t of g.tomas) expect(fugasDeGrafico(t.imagen), t.imagen).toEqual([])
  })
  it('una toma con persona tiene retrato, y quien habla en el producto que habla está nombrado', () => {
    if (g.tomas.some((t) => t.persona !== 'ninguna' && t.persona !== 'sin_rostro')) expect(g.persona).toBeTruthy()
    if (g.id === 'producto-habla') for (const t of g.tomas) expect(t.hablante).toBeTruthy()
  })
})
