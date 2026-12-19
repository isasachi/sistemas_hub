import { describe, expect, it } from 'vitest'
import { PLANTILLA_VIDEO_IDS, PLANTILLAS_VIDEO, plantillaIdDeUrl } from './plantillas'
import { GUIONES } from '../../scripts/plantillas-video/guiones'
import { fugasDeEncuadre, fugasDeEscenario, fugasDeGrafico, fugasDeTiempo } from './autonomo'
import { LOTE_MAX_CHARS } from './lotes'
import { MAX_DURATION } from './kie'

describe('catálogo de plantillas de video', () => {
  it('cada plantilla tiene su guion, y al revés', () => {
    expect(PLANTILLAS_VIDEO.map((p) => p.id)).toEqual([...PLANTILLA_VIDEO_IDS])
    expect(GUIONES.map((g) => g.id).sort()).toEqual([...PLANTILLA_VIDEO_IDS].sort())
  })

  it('cada plantilla declara un blueprint de formato válido', () => {
    for (const p of PLANTILLAS_VIDEO) {
      const bp = p.blueprint
      expect(bp.tomasMin).toBeGreaterThanOrEqual(1)
      expect(bp.tomasMax).toBeGreaterThanOrEqual(bp.tomasMin)
      expect(bp.arcoNarrativo.length).toBeGreaterThanOrEqual(3)
      expect(bp.lenguajeVisual.trim().length).toBeGreaterThan(0)
      expect(bp.ejesDeVariacion.trim().length).toBeGreaterThan(0)
    }
  })

  it('plantillaIdDeUrl reconoce solo URLs de plantillas válidas del catálogo', () => {
    expect(plantillaIdDeUrl('https://x.supabase.co/storage/v1/object/public/ad-uploads/video-plantillas/ugc.mp4?v=2026-12-19')).toBe('ugc')
    expect(plantillaIdDeUrl('https://x.supabase.co/storage/v1/object/public/ad-uploads/video-plantillas/esqueleto-timeline.mp4')).toBe('esqueleto-timeline')
    expect(plantillaIdDeUrl('https://x.supabase.co/storage/v1/object/public/ad-uploads/video-plantillas/inexistente.mp4')).toBeNull()
    expect(plantillaIdDeUrl('https://x.supabase.co/storage/v1/object/public/ad-uploads/s1/reference-video.mp4')).toBeNull()
    expect(plantillaIdDeUrl(null)).toBeNull()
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
