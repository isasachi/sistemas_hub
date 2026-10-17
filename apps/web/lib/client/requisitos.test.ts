import { describe, expect, it } from 'vitest'
import { motivoPorFicha, requisitosDe } from './requisitos'
import type { Ficha } from './types'

const ficha = (fotos: Ficha['fotos'], tienda: Ficha['tienda'] = null): Ficha => ({
  id: 'f1', nombre: 'Faja', precio: 0, costo: 0, margen: null, problema: '', beneficios: [], publico: '',
  nicho: null, fotos, testimonios: [], confianza: { pagos: [], entrega: '', envio: '', garantia: '' },
  sugeridos: [], tienda, creadaEn: '',
})

describe('qué le falta a la ficha', () => {
  it('anuncios y video piden la foto del producto del usuario', () => {
    for (const tool of ['generador-anuncios', 'generador-video-ads'] as const) {
      expect(requisitosDe(tool, ficha([]))[0]).toMatchObject({ id: 'foto', bloquea: true, acciones: ['branding', 'subir-foto'] })
    }
    expect(motivoPorFicha('generador-anuncios', ficha([]))).toBe('Falta la foto de tu producto')
  })

  it('video no se arregla con la foto de la tienda del competidor, y dice por qué', () => {
    const r = requisitosDe('generador-video-ads', ficha([{ url: 't', origen: 'tienda' }]))
    expect(r).toHaveLength(1)
    expect(r[0].detalle).toMatch(/del competidor/)
  })

  it('anuncios SÍ usa la foto de la tienda: avisa sin bloquear', () => {
    const r = requisitosDe('generador-anuncios', ficha([{ url: 't', origen: 'tienda' }]))
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ bloquea: false })
    expect(r[0].detalle).toMatch(/anunciante/)
    expect(motivoPorFicha('generador-anuncios', ficha([{ url: 't', origen: 'tienda' }]))).toBeNull()
  })

  it('con el mockup de marca o una foto subida, no falta nada', () => {
    expect(requisitosDe('generador-anuncios', ficha([{ url: 'm', origen: 'branding' }]))).toEqual([])
    expect(requisitosDe('generador-video-ads', ficha([{ url: 's', origen: 'subida' }]))).toEqual([])
  })

  it('branding no pide foto: es la que la produce', () => {
    expect(requisitosDe('generador-branding', ficha([]))).toEqual([])
    expect(requisitosDe('generador-anuncios', null)).toEqual([])
  })
})
