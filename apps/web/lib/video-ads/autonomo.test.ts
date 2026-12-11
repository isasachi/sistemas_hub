import { describe, expect, it } from 'vitest'
import { correccionDeFugas, fugasDeEncuadre, fugasDeEscenario, fugasDeFuente, fugasDeGrafico, fugasDeTiempo } from './autonomo'

describe('fugasDeFuente', () => {
  it.each([
    'con el vestuario del video original',
    'la misma luz que la referencia',
    'igual que en el video',
    'como lo hace la creadora',
  ])('caza: %s', (t) => expect(fugasDeFuente(t)).not.toEqual([]))

  it.each([
    'Fotografía vertical de una joven latina frente a una pared blanca',
    'Video UGC vertical grabado con teléfono', // "video" como formato no es una fuente
    'un tubo morado con flores lilas',
  ])('deja pasar: %s', (t) => expect(fugasDeFuente(t)).toEqual([]))
})

describe('fugasDeTiempo', () => {
  it.each(['Toma 1 (00:00 - 00:03)', 'Durante 3 segundos, la mano…', 'en 2,5 s', 'Toma 4'])('caza: %s', (t) =>
    expect(fugasDeTiempo(t)).not.toEqual([]),
  )
  it('deja pasar lenguaje natural', () => {
    expect(fugasDeTiempo('La joven sonríe y señala hacia adelante mientras habla')).toEqual([])
  })
})

describe('correccionDeFugas', () => {
  it('nombra el campo y lo encontrado; null si está limpio', () => {
    expect(correccionDeFugas({ promptCreacion: 'pared crema' })).toBeNull()
    const c = correccionDeFugas({ promptCreacion: 'la luz del video original' })!
    expect(c).toContain('promptCreacion')
    expect(c).toContain('original')
  })
  it('el tiempo solo se juzga cuando se pide', () => {
    expect(correccionDeFugas({ x: 'Toma 2 (4 s)' })).toBeNull()
    expect(correccionDeFugas({ x: 'Toma 2 (4 s)' }, { tiempo: true })).toContain('lleva un tiempo')
  })
})

describe('fugasDeGrafico', () => {
  it.each([
    'En el centro del encuadre hay una imagen comparativa superpuesta.',
    'con subtítulos amarillos',
    'un cuadro de antes y después',
  ])('caza: %s', (t) => expect(fugasDeGrafico(t)).not.toEqual([]))
  it('deja pasar la escena filmada', () => {
    expect(fugasDeGrafico('Una mujer de espaldas frente a una pared blanca, con leggings marrones')).toEqual([])
  })
})

describe('fugasDeEncuadre', () => {
  it.each([
    'La mujer pasa a tomar el bote de creatina en primer plano',
    'hace zoom sobre la etiqueta',
    'cambia de plano y muestra la cocina',
  ])('caza: %s', (t) => expect(fugasDeEncuadre(t)).not.toEqual([]))
  it('deja pasar un movimiento dentro del plano', () => {
    expect(fugasDeEncuadre('Levanta el tarro del lavabo con la mano derecha y lo gira para mostrar la etiqueta')).toEqual([])
  })
})

describe('fugasDeEscenario', () => {
  it.each([
    'La mujer habla hacia la cámara reflejada en el espejo circular',
    'gira el tarro cilíndrico de plástico blanco',
    'apoya el codo sobre la encimera de mármol',
  ])('caza: %s', (t) => expect(fugasDeEscenario(t)).not.toEqual([]))
  it('deja pasar el objeto nombrado con una palabra', () => {
    expect(fugasDeEscenario('La mujer toma el tarro del lavabo y lo gira frente al espejo')).toEqual([])
  })
})
