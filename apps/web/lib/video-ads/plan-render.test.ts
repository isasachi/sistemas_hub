import { describe, expect, it } from 'vitest'
import { VOZ_ESTANDAR } from './character'
import { lotesDelPlan, planDeRender } from './plan-render'
import { huellaVisual } from './visuales'
import { insumosDeRender } from './render-lotes'
import type { AdaptedScript } from './adapt'

const VOZ = { ...VOZ_ESTANDAR['mujer-joven'], acento: 'español peruano' }
const CORTES = [
  { n: 1, tiempo: '00:00 - 00:03', duracionSeg: 3, dialogo: 'Hola', accion: 'habla', camara: '', hechos: [], textoOverlay: '', transicion: '' },
  { n: 2, tiempo: '00:03 - 00:06', duracionSeg: 3, dialogo: 'Chau', accion: 'saluda', camara: '', hechos: [], textoOverlay: '', transicion: '' },
]
const adapted = {
  guionFinal: 'Hola Chau', caracteresAdaptado: 9, diferenciaCaracteres: 0, variablesPendientes: [],
  tomas: CORTES.map((c) => ({ n: c.n, tiempoOriginal: c.tiempo, duracionSeg: 3, accionVisual: c.accion, personaje: '', producto: '', locucion: c.dialogo })),
} as AdaptedScript
const base = {
  avatar_url: 'https://b/avatar.png', character_url: 'https://b/foto.png', product_url: 'https://b/prod.png',
  product_scan: { productDescription: 'Un tubo.' }, forensic_analysis: { cortes: CORTES, duracionTotalSeg: 6, guionOriginal: 'Hola Chau' },
} as never as Parameters<typeof planDeRender>[0]
const visual = (n: number, ancla: string | null) => ({
  n, espacio: 1, persona: 'rostro', producto: false, vozEnOff: false, promptImagen: 'x', promptMovimiento: 'La joven sonríe.', ancla, anclaModelo: 'm',
})
const conVisuales = (anclas: (string | null)[], huella = huellaVisual(base)) => ({
  ...base,
  tomas_visuales: { version: 1, huella, storyboard: { cortes: [{ n: 1, primerCuadro: 'a', movimiento: 'b' }] }, tomas: anclas.map((a, i) => visual(i + 1, a)) },
})

describe('planDeRender', () => {
  it('SIN tomas_visuales: el camino de siempre, con la MISMA huella v14 que insumosDeRender', () => {
    const p = planDeRender({ ...base, tomas_visuales: null }, adapted, VOZ)
    expect(p.camino).toBe('lotes')
    expect(p.huella).toBe(insumosDeRender(base, adapted, VOZ).huella)
    expect(p.armar(0).images.map((i) => i.role)).toEqual(['la persona', 'el producto'])
  })

  it('CON tomas_visuales y anclas listas: un clip por toma, una imagen (su ancla)', () => {
    const p = planDeRender(conVisuales(['https://b/a1.png', 'https://b/a2.png']), adapted, VOZ)
    expect(p.camino).toBe('toma')
    expect(p.lotes).toHaveLength(2)
    expect(p.armar(1).images).toEqual([{ url: 'https://b/a2.png', role: 'el primer cuadro' }])
  })

  it('con anclas a medias no renderiza (no cae al camino viejo en silencio)', () => {
    expect(() => planDeRender(conVisuales(['https://b/a1.png', null]), adapted, VOZ)).toThrow(/Faltan escenas/)
  })

  it('con escenas de OTRO avatar o producto (huella vieja) no renderiza', () => {
    expect(() => planDeRender(conVisuales(['a', 'b'], 'otra'), adapted, VOZ)).toThrow(/otro personaje u otro producto/)
  })
})

describe('lotesDelPlan', () => {
  it('el plan muestra el mismo reparto que se va a renderizar', () => {
    const tomas = adapted.tomas
    expect(lotesDelPlan({ tomas_visuales: { algo: 1 } }, tomas, CORTES as never)).toHaveLength(2)
    expect(lotesDelPlan({ tomas_visuales: null }, tomas, CORTES as never).length).toBeGreaterThan(0)
  })
})
