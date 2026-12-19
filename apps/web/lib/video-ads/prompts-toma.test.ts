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

describe('la adaptación visual (2026-12-11)', () => {
  const base = {
    tomas: [toma(1, { locucion: 'Tómala después de entrenar.' })],
    producto: { nombre: 'Creatina', descripcion: 'tarro blanco', queHace: 'ayuda a ganar fuerza' },
    personaje: 'Mujer de 27',
    angulo: 'Resultados en el gym',
  }

  it('por defecto: decide PRIMERO si la escena encaja, conservando la estructura, y ve la línea nueva', () => {
    const p = buildPromptsTomaInstruction(base)
    expect(p.indexOf('DECIDE SI LA ESCENA SIRVE')).toBeLessThan(p.indexOf('`promptImagen`'))
    expect(p).toMatch(/conserva SIEMPRE su estructura/)
    expect(p).toContain('en el anuncio nuevo se dice: "Tómala después de entrenar."')
    expect(p).toContain('Para qué sirve: ayuda a ganar fuerza')
    expect(p).toContain('Ángulo del anuncio: Resultados en el gym')
  })

  it('el brazo de control (sin adaptar) es la instrucción de antes: sin la línea nueva ni la decisión', () => {
    const p = buildPromptsTomaInstruction({ ...base, adaptarVisual: false })
    expect(p).not.toMatch(/DECIDE SI LA ESCENA SIRVE|en el anuncio nuevo se dice|Para qué sirve/)
  })

  it('el schema de salida decide antes de escribir: encaja → adaptacion → muestraProducto → textos → hablante', () => {
    const j = z.toJSONSchema(PromptsTomaOut, { io: 'input' }) as unknown as { properties: { tomas: { items: { properties: object } } } }
    expect(Object.keys(j.properties.tomas.items.properties)).toEqual(['n', 'encaja', 'adaptacion', 'cambiaLugar', 'muestraProducto', 'promptImagen', 'promptMovimiento', 'hablante'])
  })

  it('una toma que "no encaja" tiene que decir qué cambió', () => {
    const t = { n: 1, promptImagen: 'Una joven en un gimnasio', promptMovimiento: 'La joven levanta una pesa' }
    expect(verificarPromptsToma({ tomas: [{ ...t, encaja: false, adaptacion: '' }] }, [{ n: 1 }])).toMatch(/no encaja pero `adaptacion` está vacío/)
    expect(verificarPromptsToma({ tomas: [{ ...t, encaja: false, adaptacion: 'gimnasio en vez de baño' }] }, [{ n: 1 }])).toBeNull()
    expect(verificarPromptsToma({ tomas: [{ ...t, encaja: true, adaptacion: '' }] }, [{ n: 1 }])).toBeNull()
  })
})

describe('el lugar se conserva si encaja (A/B sobre bb530417)', () => {
  const t = (n: number, over: Record<string, unknown> = {}) => ({ n, promptImagen: 'Una joven junto a una puerta de madera', promptMovimiento: 'La joven sonríe', ...over })
  const tomas = [{ n: 1, corte: { espacio: 1 } }, { n: 2, corte: { espacio: 1 } }]

  it('una toma que "encaja" no puede cambiar el lugar', () => {
    expect(verificarPromptsToma({ tomas: [t(1, { encaja: true, cambiaLugar: true }), t(2)] }, tomas)).toMatch(/toma 1: dice que la escena encaja pero cambia el lugar/)
  })
  it('el lugar es uno por espacio: dos tomas del mismo lugar no pueden discrepar', () => {
    expect(
      verificarPromptsToma({ tomas: [t(1, { encaja: false, adaptacion: 'x', cambiaLugar: true }), t(2, { encaja: false, adaptacion: 'y', cambiaLugar: false })] }, tomas),
    ).toMatch(/no coinciden en `cambiaLugar`/)
  })
  it('coherente → null', () => {
    expect(verificarPromptsToma({ tomas: [t(1, { encaja: false, adaptacion: 'x', cambiaLugar: false }), t(2, { encaja: true, cambiaLugar: false })] }, tomas)).toBeNull()
  })
})

describe('estilos 3D, motion graphics y personaje animado que habla', () => {
  it('buildPromptsTomaInstruction omite LA PERSONA si está vacío y adapta según el estilo', () => {
    const base = {
      tomas: [toma(1, { corte: corte({ n: 1, persona: 'ninguna', producto: true, quienHabla: 'personaje_animado' }) })],
      producto: { nombre: 'Frutix', descripcion: 'frasco naranja' },
      personaje: '',
    }
    const p3d = buildPromptsTomaInstruction({ ...base, estilo: 'animacion_3d' })
    expect(p3d).not.toContain('LA PERSONA del anuncio')
    expect(p3d).toContain('animación 3D estilo película animada')
    expect(p3d).toContain('habla un objeto o personaje animado en cuadro')

    const pmg = buildPromptsTomaInstruction({ ...base, estilo: 'motion_graphics' })
    expect(pmg).toContain('motion graphics 3D limpia y publicitaria')
  })

  it('verificarPromptsToma exige hablante en personaje_animado y caza fugas en hablante', () => {
    const base = { n: 1, promptImagen: 'Escena 3D de una gomita', promptMovimiento: 'La gomita salta' }
    const animado = [{ n: 1, corte: { espacio: 1, quienHabla: 'personaje_animado' as const } }]
    expect(verificarPromptsToma({ tomas: [{ ...base, hablante: '' }] }, animado)).toMatch(/`hablante` está vacío/)
    expect(verificarPromptsToma({ tomas: [{ ...base, hablante: 'la gomita naranja' }] }, animado)).toBeNull()
    expect(verificarPromptsToma({ tomas: [{ ...base, hablante: 'la gomita del video original' }] }, animado)).toMatch(/toma 1 hablante/)
  })

  it('lineaDeVoz y armarPromptVideo ponen al hablante animado a hablar en el mismo párrafo', () => {
    const l = lineaDeVoz({ locucion: '¡Hola!', vozEnOff: false, hablante: 'la gomita naranja' }, VOZ)
    expect(l).toBe('La gomita naranja mueve la boca y dice en voz alta, en español, con voz medio-agudo, animada y expresiva, con acento peruano de Lima: "¡Hola!"')
    const p = armarPromptVideo({ locucion: '¡Hola!', vozEnOff: false, hablante: 'la gomita naranja' }, 'La gomita salta.', VOZ)
    expect(p.split('\n\n')).toEqual([
      `La gomita salta. ${l}`,
      'Sin texto ni subtítulos en pantalla.',
    ])
  })
})
