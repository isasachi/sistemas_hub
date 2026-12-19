import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  buildStoryboardInstruction, contradiccionesDeVoz, necesitaAvatar, normalizarStoryboard,
  StoryboardOut, StoryboardSchema, verificarStoryboard, type Storyboard,
} from './storyboard'

const CORTES = [
  { n: 1, tiempo: '00:00 - 00:03', dialogo: '¿Y odias depilarte?' },
  { n: 2, tiempo: '00:04 - 00:05', dialogo: '' },
  { n: 3, tiempo: '00:06 - 00:10', dialogo: 'Aplicas el producto' },
]
// El corte 2 de CORTES no tiene diálogo: su quienHabla coherente es "nadie".
const corte = (n: number, over: Partial<Storyboard['cortes'][number]> = {}): Storyboard['cortes'][number] => ({
  n, quienHabla: n === 2 ? 'nadie' : 'persona_en_cuadro', evidenciaVoz: 'se le ve la boca', vozEnOff: false,
  espacio: 1, persona: 'rostro', producto: false, primerCuadro: 'una joven', movimiento: 'sonríe', ...over,
})

describe('StoryboardOut', () => {
  it('todo campo va en required con io:input (incluidos estilo en la raíz y espacio en cada corte)', () => {
    const j = z.toJSONSchema(StoryboardOut, { io: 'input' }) as unknown as {
      required: string[]
      properties: {
        estilo: { enum: string[] }
        cortes: { items: { properties: object; required: string[] } }
      }
    }
    expect(j.required).toEqual(expect.arrayContaining(['estilo', 'cortes']))
    expect(j.properties.estilo.enum).toEqual(['foto', 'animacion_3d', 'motion_graphics'])
    const item = j.properties.cortes.items
    expect(Object.keys(item.properties).sort()).toEqual([...item.required].sort())
    expect(item.required).toContain('espacio')
  })
})

describe('buildStoryboardInstruction', () => {
  it('lista cada corte con su ventana y lo que se oye', () => {
    const p = buildStoryboardInstruction(CORTES)
    expect(p).toContain('corte 1 · 00:00 - 00:03 · se oye: "¿Y odias depilarte?"')
    expect(p).toContain('corte 2 · 00:04 - 00:05 · se oye: (nada)')
  })
  it('quién habla va de TITULAR, mirando la boca, antes de los demás campos', () => {
    const p = buildStoryboardInstruction(CORTES)
    expect(p.indexOf('QUIÉN DICE LAS PALABRAS')).toBeLessThan(p.indexOf('`primerCuadro`'))
    expect(p).toMatch(/Mira la boca, no el audio/)
  })

  it('pide no describir la cara (la hace otra persona) y nada que no se vea', () => {
    const p = buildStoryboardInstruction(CORTES)
    expect(p).toMatch(/NO describas la cara/)
    expect(p).toMatch(/Solo acciones\s+que se ven/)
  })

  it('explica los estilos visuales y personaje_animado', () => {
    const p = buildStoryboardInstruction(CORTES)
    expect(p).toContain('"animacion_3d"')
    expect(p).toContain('"motion_graphics"')
    expect(p).toContain('"personaje_animado"')
    expect(p.indexOf('`estilo`')).toBeLessThan(p.indexOf('`primerCuadro`'))
  })
})

describe('verificarStoryboard', () => {
  it('pide los cortes que faltan', () => {
    const c = verificarStoryboard({ cortes: [corte(1), corte(3)] }, CORTES)!
    expect(c).toContain('faltan los cortes 2')
  })
  it('rechaza tiempos en el texto', () => {
    const c = verificarStoryboard({ cortes: [corte(1, { movimiento: 'Durante 3 segundos sonríe' }), corte(2), corte(3)] }, CORTES)!
    expect(c).toContain('corte 1')
  })
  it('null si está completo y limpio', () => {
    expect(verificarStoryboard({ cortes: [corte(1), corte(2), corte(3)] }, CORTES)).toBeNull()
  })
})

describe('contradiccionesDeVoz (el código verifica con lo que ya sabe)', () => {
  it('"nadie" con palabras que el forense oyó', () => {
    expect(contradiccionesDeVoz(corte(1, { quienHabla: 'nadie' }), 'hola')[0]).toMatch(/se oye "hola"/)
  })
  it('alguien habla en un corte donde no se oye nada', () => {
    expect(contradiccionesDeVoz(corte(2, { quienHabla: 'voz_en_off' }), '')[0]).toMatch(/no se oye ninguna palabra/)
    expect(contradiccionesDeVoz(corte(2, { quienHabla: 'voz_en_off' }), 'No aparece')[0]).toMatch(/no se oye/)
  })
  it('"persona_en_cuadro" sin rostro a la vista no puede ser (no se le ve la boca)', () => {
    expect(contradiccionesDeVoz(corte(1, { persona: 'sin_rostro' }), 'hola')[0]).toMatch(/no se le ve la boca/)
  })
  it('coherente → nada', () => {
    expect(contradiccionesDeVoz(corte(1), 'hola')).toEqual([])
    expect(contradiccionesDeVoz(corte(1, { quienHabla: 'voz_en_off', persona: 'ninguna' }), 'hola')).toEqual([])
    expect(contradiccionesDeVoz(corte(1, { quienHabla: 'personaje_animado', persona: 'ninguna' }), 'hola')).toEqual([])
  })
  it('personaje_animado sin diálogo es contradicción', () => {
    expect(contradiccionesDeVoz(corte(2, { quienHabla: 'personaje_animado', persona: 'ninguna' }), '')[0]).toMatch(/no se oye ninguna palabra/)
  })
  it('verificarStoryboard las devuelve como corrección', () => {
    expect(verificarStoryboard({ cortes: [corte(1, { quienHabla: 'nadie' }), corte(2), corte(3)] }, CORTES)).toMatch(/corte 1: dice "nadie"/)
  })
})

describe('normalizarStoryboard', () => {
  it('vozEnOff se DERIVA de quienHabla', () => {
    const s = normalizarStoryboard({ cortes: [corte(1, { quienHabla: 'voz_en_off', vozEnOff: false }), corte(2), corte(3)] }, CORTES)
    expect(s.cortes.map((c) => c.vozEnOff)).toEqual([true, false, false])
  })

  it('ordena como el forense, descarta n inventados, renumera espacios y preserva estilo', () => {
    const s = normalizarStoryboard(
      { estilo: 'motion_graphics', cortes: [corte(3, { espacio: 7 }), corte(9), corte(1, { espacio: 4 }), corte(2, { espacio: 7 })] },
      CORTES,
    )
    expect(s.estilo).toBe('motion_graphics')
    expect(s.cortes.map((c) => c.n)).toEqual([1, 2, 3])
    expect(s.cortes.map((c) => c.espacio)).toEqual([1, 2, 2])
    expect(normalizarStoryboard({ cortes: [corte(1)] }, [CORTES[0]]).estilo).toBe('foto')
  })
})

describe('StoryboardSchema', () => {
  it('un jsonb viejo sin los campos nuevos no revienta y cae a estilo foto', () => {
    const s = StoryboardSchema.parse({ cortes: [{ n: 1, primerCuadro: 'x', movimiento: 'y' }] })
    expect(s.estilo).toBe('foto')
    expect(s.cortes[0]).toMatchObject({ quienHabla: 'persona_en_cuadro', vozEnOff: false, espacio: 1, persona: 'rostro', producto: false })
  })
})

describe('necesitaAvatar', () => {
  it('solo true si algún corte muestra el rostro de una persona real', () => {
    expect(necesitaAvatar([{ persona: 'ninguna' }, { persona: 'sin_rostro' }])).toBe(false)
    expect(necesitaAvatar([{ persona: 'ninguna' }, { persona: 'rostro' }])).toBe(true)
  })
})
