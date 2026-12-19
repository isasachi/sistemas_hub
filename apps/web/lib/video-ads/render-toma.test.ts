import { describe, expect, it } from 'vitest'
import { VOZ_ESTANDAR } from './character'
import { huellaPorToma, insumosPorToma, partirTomaLarga, promptDeToma } from './render-toma'
import { buildTaskBody } from './kie'
import { fugasDeFuente, fugasDeTiempo } from './autonomo'
import type { AdaptedScript, TomaFinal } from './adapt'
import type { TomasVisuales, TomaVisual } from './anclas'

const VOZ = { ...VOZ_ESTANDAR['mujer-joven'], acento: 'español peruano de Lima' }
const toma = (n: number, over: Partial<TomaFinal> = {}): TomaFinal => ({
  n, tiempoOriginal: `00:0${n} - 00:0${n + 1}`, duracionSeg: 3, accionVisual: '', personaje: '', producto: '', locucion: 'Hola, te cuento.', ...over,
})
const visual = (n: number, over: Partial<TomaVisual> = {}): TomaVisual => ({
  n, espacio: 1, persona: 'rostro', producto: false, vozEnOff: false, hablante: '',
  promptImagen: 'una joven', promptMovimiento: 'La joven sonríe y señala hacia adelante.', adaptacion: '', ancla: `https://b/ancla-${n}.png`, anclaModelo: 'm', ...over,
})
const adapted = (tomas: TomaFinal[]) => ({ tomas } as AdaptedScript)
const tv = (tomas: TomaVisual[]): TomasVisuales => ({ version: 1, huella: 'h', huellaGuion: 'g', storyboard: { estilo: 'foto', cortes: [] as never }, tomas })

describe('insumosPorToma', () => {
  it('un clip por toma, cada uno con SU ancla', () => {
    const ins = insumosPorToma(adapted([toma(1), toma(2)]), tv([visual(1), visual(2, { vozEnOff: true })]), VOZ)
    expect(ins.lotes.map((l) => [l.n, l.tomas[0].n])).toEqual([[1, 1], [2, 2]])
    expect(ins.visuales.map((v) => v.ancla)).toEqual(['https://b/ancla-1.png', 'https://b/ancla-2.png'])
  })

  it('una toma sin ancla no se renderiza a ciegas', () => {
    expect(() => insumosPorToma(adapted([toma(1)]), tv([visual(1, { ancla: null })]), VOZ)).toThrow(/no tiene su escena/)
  })
})

describe('promptDeToma', () => {
  const ins = insumosPorToma(adapted([toma(1, { locucion: '¿Y odias depilarte? Quédate.' }), toma(2, { locucion: '' })]), tv([visual(1), visual(2, { vozEnOff: true })]), VOZ)

  it('UNA imagen (el ancla), y el prompt es movimiento + voz en lenguaje natural', () => {
    const p = promptDeToma(0, ins)
    expect(p.images).toEqual([{ url: 'https://b/ancla-1.png', role: 'el primer cuadro' }])
    expect(p.prompt).toContain('La joven sonríe y señala hacia adelante.')
    expect(p.prompt).toMatch(/La joven sonríe y señala hacia adelante\. Mientras tanto la joven mueve los labios y dice en voz alta, .*: "¿Y odias depilarte\? Quédate\."/)
  })

  it('sin tiempos, sin numeración de tomas y sin nombrar ninguna fuente', () => {
    for (const i of [0, 1]) {
      const { prompt } = promptDeToma(i, ins)
      expect(fugasDeTiempo(prompt)).toEqual([])
      expect(fugasDeFuente(prompt)).toEqual([])
      expect(prompt).not.toMatch(/Image\d|MOVIMIENTO:|CÁMARA:|NEGATIVO/)
    }
  })

  it('con un hablante animado lo incluye en el prompt', () => {
    const iAnim = insumosPorToma(
      adapted([toma(1, { locucion: '¡Hola!' })]),
      tv([visual(1, { persona: 'ninguna', hablante: 'la gomita naranja', promptMovimiento: 'La gomita salta.' })]),
      VOZ,
    )
    expect(promptDeToma(0, iAnim).prompt).toContain('La gomita salta. La gomita naranja mueve la boca')
  })

  it('la duración va en el parámetro, con el piso de habla', () => {
    const largo = 'a'.repeat(100) // 100 car / 20 car/s = 5 s
    const i2 = insumosPorToma(adapted([toma(1, { duracionSeg: 2, locucion: largo })]), tv([visual(1)]), VOZ)
    expect(promptDeToma(0, i2).durationSec).toBe(5)
  })
})

describe('partirTomaLarga', () => {
  it('una toma que entra no se toca', () => {
    expect(partirTomaLarga(toma(1, { duracionSeg: 11, locucion: 'x'.repeat(230) }))).toHaveLength(1)
  })
  it('una toma de más de 15 s se parte por frases, repartiendo la duración', () => {
    const partes = partirTomaLarga(toma(1, { duracionSeg: 24, locucion: 'Primera frase larga aquí. Segunda frase larga aquí. Tercera frase.' }))
    expect(partes.length).toBe(2)
    expect(partes.every((p) => p.duracionSeg <= 15)).toBe(true)
    expect(partes.map((p) => p.locucion).join(' ')).toBe('Primera frase larga aquí. Segunda frase larga aquí. Tercera frase.')
  })
  it('y si los fragmentos caen en otro lote, comparten el ancla de su toma', () => {
    const ins = insumosPorToma(adapted([toma(1, { duracionSeg: 24, locucion: 'Una frase. Otra frase. Y otra.' })]), tv([visual(1)]), VOZ)
    expect(ins.lotes).toHaveLength(2)
    expect(ins.visuales.map((v) => v.ancla)).toEqual(['https://b/ancla-1.png', 'https://b/ancla-1.png'])
  })
})

describe('huellaPorToma', () => {
  const base = insumosPorToma(adapted([toma(1)]), tv([visual(1)]), VOZ)
  it('cambia si cambia el ancla, el movimiento, la voz en off o el hablante; no por el estado del lote', () => {
    const h = huellaPorToma(base.lotes, base.visuales, VOZ)
    expect(huellaPorToma(base.lotes, [visual(1, { ancla: 'otra' })], VOZ)).not.toBe(h)
    expect(huellaPorToma(base.lotes, [visual(1, { promptMovimiento: 'otro' })], VOZ)).not.toBe(h)
    expect(huellaPorToma(base.lotes, [visual(1, { vozEnOff: true })], VOZ)).not.toBe(h)
    expect(huellaPorToma(base.lotes, [visual(1, { hablante: 'la gomita' })], VOZ)).not.toBe(h)
    expect(huellaPorToma(base.lotes.map((l) => ({ ...l, taskId: 't', status: 'success' as const })), base.visuales, VOZ)).toBe(h)
  })
})

describe('buildTaskBody con UNA imagen', () => {
  it('no manda aspect_ratio (KIE lo declara inválido con una sola imagen)', () => {
    const b = buildTaskBody({ images: [{ url: 'https://b/a.png', role: 'el primer cuadro' }], prompt: 'p', durationSec: 3 })
    expect(b.input).not.toHaveProperty('aspect_ratio')
    expect(b.input.image_urls).toEqual(['https://b/a.png'])
  })
  it('con dos o más sigue forzando 9:16 (el camino de siempre)', () => {
    const b = buildTaskBody({ images: [{ url: 'a', role: 'x' }, { url: 'b', role: 'y' }], prompt: 'p', durationSec: 3 })
    expect(b.input).toHaveProperty('aspect_ratio', '9:16')
  })
})
