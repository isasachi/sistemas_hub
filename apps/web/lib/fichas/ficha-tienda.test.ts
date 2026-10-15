import { describe, expect, it } from 'vitest'
import {
  completarDesdeTienda,
  conFotoDeMarca,
  fotoPropia,
  fotoReferencia,
  leerFotos,
  sugeridosTrasEditar,
  type FichaCompletable,
  type TiendaLeida,
} from '@ph/shared'

// La regla que comparten la ruta que crea la ficha y el worker que lee la tienda.

const desdeBuscador: FichaCompletable = {
  nombre: 'Pot Más',
  problema: '',
  beneficios: [],
  publico: '',
  fotos: [],
  sugeridos: ['nombre'],
}

const tienda: TiendaLeida = {
  nombre: 'Cápsulas para la potencia masculina',
  problema: 'Falta de energía en la intimidad',
  beneficios: ['Más energía', 'Ingredientes naturales', 'Resultados en semanas'],
  publico: 'Hombres de 35 a 60',
  fotos: ['https://s/1.jpg', 'https://s/2.jpg'],
}

describe('completarDesdeTienda', () => {
  it('reemplaza el nombre del anuncio y llena lo vacío, todo como sugerido', () => {
    const p = completarDesdeTienda(desdeBuscador, tienda)!
    expect(p.nombre).toBe('Cápsulas para la potencia masculina')
    expect(p.problema).toBe('Falta de energía en la intimidad')
    expect(p.sugeridos).toEqual(['nombre', 'problema', 'beneficios', 'publico'])
    expect(p.fotos).toEqual([
      { url: 'https://s/1.jpg', origen: 'tienda' },
      { url: 'https://s/2.jpg', origen: 'tienda' },
    ])
  })

  it('NO pisa lo que el usuario escribió', () => {
    const editada = { ...desdeBuscador, nombre: 'Vigor Plus', problema: 'Mi texto', sugeridos: [] }
    const p = completarDesdeTienda(editada, tienda)!
    expect(p.nombre).toBeUndefined()
    expect(p.problema).toBeUndefined()
    expect(p.beneficios).toEqual(tienda.beneficios)
    expect(p.sugeridos).toEqual(['beneficios', 'publico'])
  })

  it('las fotos de la tienda van después de las del usuario y sin repetir', () => {
    const conFoto = { ...desdeBuscador, fotos: [{ url: 'https://s/mia.jpg', origen: 'subida' as const }, { url: 'https://s/1.jpg', origen: 'tienda' as const }] }
    expect(completarDesdeTienda(conFoto, tienda)!.fotos).toEqual([
      { url: 'https://s/mia.jpg', origen: 'subida' },
      { url: 'https://s/1.jpg', origen: 'tienda' },
      { url: 'https://s/2.jpg', origen: 'tienda' },
    ])
  })

  it('sin nada nuevo devuelve null (no hay update)', () => {
    const ya = completarDesdeTienda(desdeBuscador, tienda)!
    expect(completarDesdeTienda({ ...desdeBuscador, ...ya } as FichaCompletable, tienda)).toBeNull()
  })

  it('una tienda sin redacción solo trae nombre y fotos', () => {
    const p = completarDesdeTienda(desdeBuscador, { nombre: 'Mopa 360', problema: null, beneficios: [], publico: null, fotos: [] })!
    expect(p).toEqual({ nombre: 'Mopa 360', sugeridos: ['nombre'] })
  })
})

describe('sugeridos al guardar el editor', () => {
  const antes = { nombre: 'A', problema: 'P', beneficios: ['b'], publico: 'X', sugeridos: ['nombre', 'problema', 'publico'] as const }

  it('sale lo que cambió y lo que se confirmó; lo demás sigue sugerido', () => {
    expect(sugeridosTrasEditar({ ...antes, sugeridos: [...antes.sugeridos] }, { nombre: 'B', problema: 'P', publico: 'X' }, ['publico'])).toEqual(['problema'])
  })

  it('guardar sin tocar nada no confirma', () => {
    expect(sugeridosTrasEditar({ ...antes, sugeridos: [...antes.sugeridos] }, { nombre: 'A', problema: 'P', publico: 'X' })).toEqual(['nombre', 'problema', 'publico'])
  })
})

describe('fotos', () => {
  const tiendaFoto = { url: 't', origen: 'tienda' as const }
  const subida = { url: 's', origen: 'subida' as const }

  it('la foto propia es la de marca o la subida, nunca la de la tienda', () => {
    expect(fotoPropia([tiendaFoto])).toBeNull()
    expect(fotoPropia([tiendaFoto, subida])).toEqual(subida)
    expect(fotoPropia([subida, { url: 'm', origen: 'branding' }])).toEqual({ url: 'm', origen: 'branding' })
  })

  it('la referencia de forma es la subida o, si no, la de la tienda', () => {
    expect(fotoReferencia([tiendaFoto, subida])).toEqual(subida)
    expect(fotoReferencia([tiendaFoto])).toEqual(tiendaFoto)
    expect(fotoReferencia([{ url: 'm', origen: 'branding' }])).toBeNull()
  })

  it('el mockup de marca queda primero y reemplaza al anterior', () => {
    const fotos = [{ url: 'm1', origen: 'branding' as const }, subida, tiendaFoto]
    expect(conFotoDeMarca(fotos, 'm2')).toEqual([{ url: 'm2', origen: 'branding' }, subida, tiendaFoto])
  })

  it('lee la columna vieja (`text[]`) como fotos subidas', () => {
    expect(leerFotos(['a', ''])).toEqual([{ url: 'a', origen: 'subida' }])
    expect(leerFotos([{ url: 'b', origen: 'tienda' }, { url: 'c', origen: 'raro' }])).toEqual([
      { url: 'b', origen: 'tienda' },
      { url: 'c', origen: 'subida' },
    ])
    expect(leerFotos(null)).toEqual([])
  })
})
