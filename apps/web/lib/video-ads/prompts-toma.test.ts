import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { VOZ_ESTANDAR } from './character'
import {
  armarPromptVideo, buildPromptsTomaInstruction, lineaDeVoz, perfilDe, PromptsTomaOut, tomasVistas, verificarPromptsToma, type TomaVista,
} from './prompts-toma'
import type { AdaptedScript } from './adapt'

const VOZ = { ...VOZ_ESTANDAR['mujer-joven'], acento: 'español peruano de Lima' }
const corte = (over: Partial<TomaVista['corte']> = {}): TomaVista['corte'] => ({
  n: 1, quienHabla: 'persona_en_cuadro', evidenciaVoz: '', vozEnOff: false, espacio: 1, persona: 'rostro', producto: false, primerCuadro: 'una joven frente a una pared blanca', movimiento: 'sonríe y señala', ...over,
})
const toma = (n: number, over: Partial<TomaVista> = {}): TomaVista => ({ n, locucion: 'Hola', duracionSeg: 3, corte: corte({ n }), ...over })

describe('PromptsTomaOut', () => {
  it('todo campo va en required con io:input', () => {
    const j = z.toJSONSchema(PromptsTomaOut, { io: 'input' }) as unknown as { properties: { tomas: { items: { properties: object; required: string[] } } } }
    expect(Object.keys(j.properties.tomas.items.properties).sort()).toEqual([...j.properties.tomas.items.required].sort())
  })
})

describe('tomasVistas', () => {
  it('empareja cada toma con su corte por la ventana del forense', () => {
    const adapted = { tomas: [{ n: 1, tiempoOriginal: '00:00 - 00:03', duracionSeg: 3, locucion: ' Hola ', accionVisual: '', personaje: '', producto: '' }] } as AdaptedScript
    const v = tomasVistas(adapted, [{ n: 5, tiempo: '00:00 - 00:03' }], { cortes: [corte({ n: 5, espacio: 2 })] })
    expect(v[0]).toMatchObject({ n: 1, locucion: 'Hola', corte: { n: 5, espacio: 2 } })
  })
  it('una toma sin corte en el storyboard es un error, no un ancla inventada', () => {
    const adapted = { tomas: [{ n: 1, tiempoOriginal: '00:09 - 00:10' }] } as AdaptedScript
    expect(() => tomasVistas(adapted, [{ n: 1, tiempo: '00:00 - 00:03' }], { cortes: [corte()] })).toThrow(/no tiene corte/)
  })
})

describe('buildPromptsTomaInstruction', () => {
  const p = buildPromptsTomaInstruction({
    tomas: [toma(1), toma(2, { corte: corte({ n: 2, espacio: 1, persona: 'sin_rostro', producto: true }) })],
    producto: { nombre: 'Crema Veet', descripcion: 'tubo morado con tapa blanca' },
    personaje: 'Mujer de 27 años, cabello castaño ondulado, camiseta oscura',
  })
  it('lleva el producto y la persona del usuario, y lo que se ve por toma', () => {
    expect(p).toContain('Crema Veet: tubo morado con tapa blanca')
    expect(p).toContain('Mujer de 27 años')
    expect(p).toContain('toma 2 · lugar 1 · se ve el producto · se ve parte de la persona, sin su cara')
  })
  it('pide el mismo sitio con las mismas palabras y deja la voz al sistema', () => {
    expect(p).toMatch(/MISMO sitio/)
    expect(p).toMatch(/la voz la agrega el sistema/)
  })
})

describe('verificarPromptsToma', () => {
  const limpio = { n: 1, promptImagen: 'Fotografía vertical de una joven frente a una pared blanca', promptMovimiento: 'La joven sonríe y señala hacia adelante' }
  it('null si está completo y limpio', () => {
    expect(verificarPromptsToma({ tomas: [limpio] }, [{ n: 1 }])).toBeNull()
  })
  it('pide las tomas que faltan', () => {
    expect(verificarPromptsToma({ tomas: [limpio] }, [{ n: 1 }, { n: 2 }])).toContain('faltan las tomas 2')
  })
  it('caza fuentes y tiempos en cualquiera de los dos textos', () => {
    const c = verificarPromptsToma({ tomas: [{ ...limpio, promptImagen: 'igual que en el video original', promptMovimiento: 'Durante 3 segundos sonríe' }] }, [{ n: 1 }])!
    expect(c).toContain('toma 1 promptImagen')
    expect(c).toContain('toma 1 promptMovimiento')
  })
  it('rechaza un gráfico de edición en la imagen (el BEFORE/AFTER de la sonda P10)', () => {
    const c = verificarPromptsToma({ tomas: [{ ...limpio, promptImagen: 'Mujer de espaldas. En el centro hay una imagen comparativa superpuesta.' }] }, [{ n: 1 }])!
    expect(c).toContain('gráfico de edición')
  })

  it('rechaza un movimiento que cambia el encuadre del ancla (la toma 7 de la sonda P10)', () => {
    const c = verificarPromptsToma({ tomas: [{ ...limpio, promptMovimiento: 'La mujer pasa a tomar el bote en primer plano y lo gira a la cámara' }] }, [{ n: 1 }])!
    expect(c).toMatch(/cambia el encuadre/)
  })

  // El texto del clip que el dueño juzgó PERFECTO (toma 7, ronda 2), sin su descripción del objeto:
  // "la mano" sin dueño tiene que pasar.
  it('deja pasar "La mano toma…" (el clip perfecto de la ronda 2)', () => {
    expect(verificarPromptsToma({ tomas: [{ ...limpio, promptMovimiento: 'La mano toma con firmeza el tarro sobre el lavabo y lo gira suavemente' }] }, [{ n: 1 }])).toBeNull()
  })

  it('rechaza describir el lugar en el movimiento (el espejo circular de la ronda 2)', () => {
    expect(verificarPromptsToma({ tomas: [{ ...limpio, promptMovimiento: 'La mujer habla reflejada en el espejo circular' }] }, [{ n: 1 }])).toMatch(/describe cómo es el lugar/)
  })

  it('rechaza la locución citada dentro del movimiento', () => {
    expect(verificarPromptsToma({ tomas: [{ ...limpio, promptMovimiento: 'Sonríe y dice "hola"' }] }, [{ n: 1 }])).toContain('no cites')
  })
})

describe('la línea de voz (la arma el código)', () => {
  it('en cámara: el sujeto sale del perfil vocal, con la locución literal', () => {
    // La boca como hecho visible (sonda P10: con "está diciendo" en un rótulo, 2/4 clips salieron en off).
    expect(lineaDeVoz({ locucion: '¿Y odias depilarte?', vozEnOff: false }, VOZ)).toBe(
      'Mientras tanto la joven mueve los labios y dice en voz alta, en español y con acento peruano de Lima, voz medio-agudo: "¿Y odias depilarte?"',
    )
  })
  it('voz en off', () => {
    expect(lineaDeVoz({ locucion: 'Hola', vozEnOff: true }, VOZ)).toMatch(/^La voz en off dice: "Hola"/)
  })
  it('sin locución: nadie habla', () => {
    expect(lineaDeVoz({ locucion: '', vozEnOff: false }, VOZ)).toBe('Nadie habla.')
  })
  it('el perfil se reconoce desde el VoiceProfile guardado', () => {
    expect(perfilDe({ ...VOZ_ESTANDAR['varon-mayor'], acento: 'x' })).toBe('varon-mayor')
    expect(lineaDeVoz({ locucion: 'Hola', vozEnOff: false }, { ...VOZ_ESTANDAR['varon-joven'], acento: '' })).toMatch(/^Mientras tanto el joven mueve los labios/)
  })
})

describe('armarPromptVideo', () => {
  it('en cámara: la voz va EN el párrafo del movimiento; y sin tiempos', () => {
    const p = armarPromptVideo({ locucion: 'Hola', vozEnOff: false }, 'La joven sonríe y señala hacia adelante', VOZ)
    expect(p.split('\n\n')).toEqual([
      expect.stringMatching(/^La joven sonríe y señala hacia adelante\. Mientras tanto la joven mueve los labios y dice en voz alta, .*: "Hola"$/),
      'Sin texto ni subtítulos en pantalla.',
    ])
    expect(p).not.toMatch(/\d+\s*s\b|\d:\d\d|toma \d/i)
  })

  it('en off: la voz va APARTE (es lo que se oye, no lo que hace la persona)', () => {
    const p = armarPromptVideo({ locucion: 'Hola', vozEnOff: true }, 'Una mano gira el tarro.', VOZ)
    expect(p.split('\n\n')).toEqual(['Una mano gira el tarro.', expect.stringMatching(/^La voz en off dice: "Hola"/), 'Sin texto ni subtítulos en pantalla.'])
  })
})
