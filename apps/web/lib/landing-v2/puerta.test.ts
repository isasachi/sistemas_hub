import { describe, expect, it } from 'vitest'
import { correccionDe, distancia, palabras, revisar } from './puerta'

const ETIQUETA = ['VITELLA', '6 en 1 potencia clínica', 'complejo linfático', 'SIN SOYA · SIN GLUTEN · SIN OGM', 'SUPLEMENTO DIETÉTICO']
const PERMITIDOS = ['¿Piernas pesadas e hinchadas al final del día?', 'Pack 2 bolsas', 'S/ 139.90', 'Antes S/ 159.80']

describe('puerta de calidad: la comparación', () => {
  it('palabras sin tildes ni mayúsculas, y cifras aparte', () => {
    expect(palabras('Día S/ 139.90')).toEqual(['dia', 's', '139', '90'])
    expect(distancia('glutem', 'gluten')).toBe(1)
  })
  it('una imagen fiel pasa, aunque la visión no vea las tildes', () => {
    expect(revisar({ seccion: ['¿Piernas pesadas e hinchadas al final del dia?', 'S/ 139.90'], envase: ['complejo linfatico', 'SIN GLUTEN'] }, PERMITIDOS, ETIQUETA)).toEqual([])
  })
  it('una falta en el envase se nombra con la palabra correcta (medido: "SIN GLUTEM")', () => {
    expect(revisar({ seccion: [], envase: ['SIN SOYA · SIN GLUTEM · SIN OGM'] }, PERMITIDOS, ETIQUETA))
      .toEqual([{ tipo: 'falta', donde: 'envase', leido: 'glutem', esperado: 'gluten' }])
  })
  it('una palabra o cifra que no está permitida es un sobrante', () => {
    const p = revisar({ seccion: ['Envío gratis', 'S/ 129.90'], envase: [] }, PERMITIDOS, ETIQUETA)
    expect(p.map((x) => x.leido)).toEqual(['envio', 'gratis', '129'])
    expect(p.every((x) => x.tipo === 'sobrante')).toBe(true)
  })
  it('el nombre del producto fuera del envase no es un sobrante', () => {
    expect(revisar({ seccion: ['Complejo Linfático Vitella'], envase: [] }, PERMITIDOS, ETIQUETA)).toEqual([])
  })
  it('una palabra del envase cortada por otro objeto no es un error', () => {
    expect(revisar({ seccion: [], envase: ['com', 'linfá'] }, PERMITIDOS, ETIQUETA)).toEqual([])
  })
  it('sin etiqueta leída, el envase no se juzga', () => {
    expect(revisar({ seccion: [], envase: ['cualquier cosa'] }, PERMITIDOS, [])).toEqual([])
  })
  it('la corrección nombra cada error', () => {
    const c = correccionDe([
      { tipo: 'falta', donde: 'envase', leido: 'glutem', esperado: 'gluten' },
      { tipo: 'sobrante', donde: 'seccion', leido: 'gratis', esperado: null },
    ])
    expect(c).toContain('"glutem" is misspelled: it must read "gluten"')
    expect(c).toContain('"gratis"')
  })
})
