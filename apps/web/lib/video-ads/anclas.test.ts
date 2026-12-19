import { describe, expect, it, vi } from 'vitest'
import { generarAnclas, planAnclas, textoDeAncla, type DepsAnclas, type TomaVisual } from './anclas'
import { fugasDeFuente } from './autonomo'

const t = (n: number, over: Partial<TomaVisual> = {}): TomaVisual => ({
  n, espacio: 1, persona: 'rostro', producto: false, vozEnOff: false, hablante: '',
  promptImagen: `escena ${n}`, promptMovimiento: 'se mueve', adaptacion: '', ancla: null, anclaModelo: null, ...over,
})

// La forma del anuncio de la prueba del dueño: persona en un cuarto (1, 10), producto en el baño
// (2 y 8, con el MISMO texto), pierna sobre una superficie (3, 5).
const TOMAS = [
  t(1, { espacio: 1 }),
  t(2, { espacio: 2, persona: 'sin_rostro', producto: true, promptImagen: 'tubo en el baño' }),
  t(3, { espacio: 3, persona: 'sin_rostro', producto: true }),
  t(5, { espacio: 3, persona: 'sin_rostro' }),
  t(8, { espacio: 2, persona: 'sin_rostro', producto: true, promptImagen: 'Tubo en el  baño' }),
  t(10, { espacio: 1, producto: true }),
]

describe('planAnclas', () => {
  const plan = planAnclas(TOMAS)

  it('ola 1 = la primera toma de cada espacio, sin referencia de lugar', () => {
    expect(plan.filter((p) => p.ola === 1).map((p) => p.tomas)).toEqual([[1], [2, 8], [3]])
    expect(plan.filter((p) => p.ola === 1).every((p) => !p.referencias.includes('lugar'))).toBe(true)
  })

  it('ola 2 lleva el ancla de la primera de su espacio como lugar', () => {
    const cinco = plan.find((p) => p.tomas.includes(5))!
    expect(cinco).toMatchObject({ ola: 2, lugarDe: 3, referencias: ['persona', 'lugar'] })
  })

  it('el mismo texto en el mismo espacio con las mismas referencias es UNA imagen (la 8 repite la 2)', () => {
    const dos = plan.find((p) => p.tomas.includes(2))!
    expect(dos.tomas).toEqual([2, 8])
    expect(dos.ola).toBe(1)
    // mismo texto en OTRO espacio no se comparte
    expect(planAnclas([t(1, { promptImagen: 'x' }), t(2, { espacio: 2, promptImagen: 'x' })])).toHaveLength(2)
  })

  it('referencias por lo que hay en cuadro: persona si se ve alguien, producto si se ve', () => {
    expect(planAnclas([t(1, { persona: 'ninguna', producto: true })])[0].referencias).toEqual(['producto'])
    expect(planAnclas([t(1, { persona: 'sin_rostro' })])[0].referencias).toEqual(['persona'])
  })

  it('salta las tomas que ya tienen ancla (un reintento solo genera lo que falta)', () => {
    const p = planAnclas(TOMAS.map((x) => (x.n === 1 ? { ...x, ancla: 'u1' } : x)))
    expect(p.flatMap((x) => x.tomas)).not.toContain(1)
    // la 10 sigue siendo ola 2 con el lugar de la 1, que ya existe
    expect(p.find((x) => x.tomas.includes(10))).toMatchObject({ ola: 2, lugarDe: 1 })
  })

  it('sin avatar (conPersona: false), omite persona en sin_rostro y ninguna pero la exige en rostro', () => {
    const p = planAnclas(
      [
        t(1, { espacio: 1, persona: 'sin_rostro', producto: true }),
        t(2, { espacio: 2, persona: 'ninguna', producto: true }),
        t(3, { espacio: 3, persona: 'rostro', producto: false }),
      ],
      { conPersona: false },
    )
    expect(p[0].referencias).toEqual(['producto'])
    expect(p[1].referencias).toEqual(['producto'])
    expect(p[2].referencias).toEqual(['persona'])
  })
})

describe('textoDeAncla', () => {
  it('la leyenda nombra cada imagen en orden y la escena va después; nada nombra una fuente', () => {
    const x = textoDeAncla('Una joven frente a una pared blanca', ['persona', 'producto', 'lugar'])
    expect(x).toMatch(/^Imagen 1: la persona[\s\S]*Imagen 2: el producto[\s\S]*Imagen 3: el lugar/)
    expect(x).toContain('Una joven frente a una pared blanca')
    expect(fugasDeFuente(x)).toEqual([])
    // la taza inventada del A/B sobre bb530417: lo que no está descrito no va
    expect(x).toMatch(/no agregues personas, objetos/)
  })

  it('respeta el estilo visual: 3D y motion graphics no piden foto de teléfono', () => {
    const foto = textoDeAncla('Escena', ['producto'], 'foto')
    expect(foto).toContain('Fotografía real, vertical, tomada con un teléfono')
    const tresD = textoDeAncla('Escena', ['producto'], 'animacion_3d')
    expect(tresD).toContain('animación 3D estilo película animada')
    expect(tresD).not.toContain('Fotografía real, vertical, tomada con un teléfono')
    const mg = textoDeAncla('Escena', ['producto'], 'motion_graphics')
    expect(mg).toContain('motion graphics 3D')
    expect(mg).not.toContain('Fotografía real, vertical, tomada con un teléfono')
  })
})

describe('generarAnclas', () => {
  const img = (s: string) => ({ data: Buffer.from(s), mediaType: 'image/png' })
  const deps = (over: Partial<DepsAnclas> = {}): DepsAnclas => ({
    generar: vi.fn(async (texto: string) => ({ ...img(texto), model: 'gemini-3.1-flash-image' })),
    subir: vi.fn(async (_i, nombre: string) => `https://b/${nombre}.png`),
    bajar: vi.fn(async (url: string) => img(url)),
    ...over,
  })

  it('genera por olas, reparte la URL a las tomas que comparten imagen y marca el modelo', async () => {
    const d = deps()
    const r = await generarAnclas(
      [t(1), t(2, { promptImagen: 'x' }), t(3, { promptImagen: 'x' })],
      { persona: img('avatar'), producto: null },
      d,
    )
    expect(r.fallidas).toEqual([])
    expect(r.generadas).toBe(2)
    expect(r.tomas.map((x) => x.ancla)).toEqual(['https://b/ancla-1.png', 'https://b/ancla-2.png', 'https://b/ancla-2.png'])
    expect(r.tomas[0].anclaModelo).toBe('gemini-3.1-flash-image')
    // la ola 2 recibió el ancla de la 1 como lugar, después del avatar
    expect(vi.mocked(d.bajar)).toHaveBeenCalledWith('https://b/ancla-1.png')
    const refs = vi.mocked(d.generar).mock.calls[1][1]
    expect(refs.map((x) => x.data.toString())).toEqual(['avatar', 'https://b/ancla-1.png'])
  })

  it('si falla un ancla, sus tomas quedan en null y las demás siguen', async () => {
    const d = deps({ generar: vi.fn(async (texto: string) => { if (texto.includes('escena 3')) throw new Error('moderación'); return { ...img(texto), model: 'm' } }) })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const r = await generarAnclas([t(1, { espacio: 1 }), t(3, { espacio: 2 })], { persona: img('a'), producto: null }, d)
    expect(r.fallidas).toEqual([3])
    expect(r.tomas.find((x) => x.n === 1)?.ancla).toBeTruthy()
    expect(r.tomas.find((x) => x.n === 3)?.ancla).toBeNull()
  })

  it('si la primera de un espacio falla, la ola 2 de ese espacio también (no hay lugar que copiar)', async () => {
    const d = deps({ generar: vi.fn(async (texto: string) => { if (texto.includes('escena 1')) throw new Error('x'); return { ...img(texto), model: 'm' } }) })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const r = await generarAnclas([t(1), t(2)], { persona: img('a'), producto: null }, d)
    expect(r.fallidas).toEqual([1, 2])
  })

  it('sin persona y con estilo 3D o motion graphics genera anclas con solo el producto', async () => {
    const d = deps()
    const r = await generarAnclas(
      [t(1, { persona: 'sin_rostro', producto: true }), t(2, { espacio: 2, persona: 'ninguna', producto: true })],
      { persona: null, producto: img('prod') },
      d,
      'motion_graphics',
    )
    expect(r.fallidas).toEqual([])
    expect(r.generadas).toBe(2)
    expect(vi.mocked(d.generar).mock.calls[0][0]).toContain('motion graphics 3D')
    expect(vi.mocked(d.generar).mock.calls[0][1].map((x) => x.data.toString())).toEqual(['prod'])
  })
})
