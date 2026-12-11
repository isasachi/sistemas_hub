import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { DireccionSchema, varianteElegida, verificarDireccion, type DireccionAnuncio } from './director'

const base = (over: Partial<DireccionAnuncio> = {}): DireccionAnuncio => ({
  paleta: [{ hex: '#F2EDE4', rol: 'fondo' }, { hex: '#33433B', rol: 'texto' }, { hex: '#728375', rol: 'acento' }, { hex: '#1F2421', rol: 'apoyo' }],
  tipografia: { titulares: 'Lora, bold', texto: 'Montserrat, regular' },
  mundo: 'A calm bedroom', luz: 'soft morning light', objetos: ['linen', 'oak', 'plant'], personas: 'adults 30-50', recursos: 'thin rules',
  escenas: [{ concepto: 'antes-despues-foto', variante: 'antes-despues-foto-2', porque: 'calza', escena: 'bedroom' }],
  ...over,
})

describe('director de diseño', () => {
  it('todo campo va en required (el AI SDK convierte con io:input)', () => {
    const json = JSON.stringify(z.toJSONSchema(DireccionSchema, { io: 'input' }))
    expect(json).not.toMatch(/minItems|maxItems/)
  })
  it('acepta una dirección válida y elige su variante', () => {
    expect(verificarDireccion(base(), ['antes-despues-foto'])).toBeNull()
    expect(varianteElegida('antes-despues-foto', base())).toBe('antes-despues-foto-2')
  })
  it('rechaza una variante de otro concepto o inexistente, y cae a la miniatura al leer', () => {
    const mala = base({ escenas: [{ concepto: 'antes-despues-foto', variante: 'meme-1', porque: '', escena: '' }] })
    expect(verificarDireccion(mala, ['antes-despues-foto'])).toMatch(/no es una variante/)
    expect(varianteElegida('antes-despues-foto', mala)).toBe('antes-despues-foto-1')
    expect(varianteElegida('antes-despues-foto', null)).toBe('antes-despues-foto-1')
  })
  it('exige un solo fondo, hex válidos y la escena de cada concepto', () => {
    expect(verificarDireccion(base({ paleta: [{ hex: 'verde', rol: 'fondo' }, { hex: '#000000', rol: 'fondo' }, { hex: '#111111', rol: 'texto' }, { hex: '#222222', rol: 'acento' }] }), ['antes-despues-foto']))
      .toMatch(/#RRGGBB[\s\S]*un color de rol "fondo"/)
    expect(verificarDireccion(base(), ['antes-despues-foto', 'meme'])).toMatch(/Falta la escena de: meme/)
  })
})
