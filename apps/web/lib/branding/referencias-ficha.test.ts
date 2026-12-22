import { describe, expect, it } from 'vitest'
import type { FotoFicha } from '@ph/shared'
import {
  esReferenciaVisual,
  fotosReferenciaDeFicha,
  normalizarReferenciaVisual,
  referenciaVigente,
  type ReferenciaVisual,
} from './referencias-ficha'

const refBase: ReferenciaVisual = {
  version: 1,
  urlsAnalizadas: ['https://cdn/subida.jpg', 'https://cdn/tienda-1.jpg'],
  fotoMarcaUrl: 'https://cdn/tienda-1.jpg',
  fotoProductoUrl: 'https://cdn/subida.jpg',
  marcaReferencia: 'ISYRA.',
  productoFisico: 'handheld red-light scalp massager device with 4 metal prongs',
  tieneLogoReferencia: true,
  logoReferencia: 'clean wide sans-serif uppercase wordmark with trailing period',
  tienePackagingReferencia: true,
  packagingReferencia: 'minimal two-tone rectangular retail box with blush top band',
  brandingEnProducto: 'ninguno',
  superficieProducto: 'smooth matte cream body with numeric scale 1-6',
  paletaReferencia: ['warm cream', 'blush beige', 'amber'],
  esteticaReferencia: 'soft minimal clinical',
}

describe('referencias-ficha', () => {
  it('fotosReferenciaDeFicha excluye branding, prioriza subida sobre tienda y respeta max', () => {
    const fotos: FotoFicha[] = [
      { url: 'https://cdn/mockup-branding.png', origen: 'branding' },
      { url: 'https://cdn/tienda-1.jpg', origen: 'tienda' },
      { url: 'https://cdn/subida-1.jpg', origen: 'subida' },
      { url: 'https://cdn/tienda-2.jpg', origen: 'tienda' },
      { url: 'https://cdn/subida-2.jpg', origen: 'subida' },
      { url: '   ', origen: 'tienda' },
    ]
    expect(fotosReferenciaDeFicha(fotos, 3)).toEqual([
      { url: 'https://cdn/subida-1.jpg', origen: 'subida' },
      { url: 'https://cdn/subida-2.jpg', origen: 'subida' },
      { url: 'https://cdn/tienda-1.jpg', origen: 'tienda' },
    ])
  })

  it('esReferenciaVisual valida estructura y rechaza payloads de rebranding', () => {
    expect(esReferenciaVisual(refBase)).toBe(true)
    expect(esReferenciaVisual(null)).toBe(false)
    expect(esReferenciaVisual({ marcaActual: 'ISYRA', composicion: null })).toBe(false)
    expect(esReferenciaVisual({ ...refBase, version: 2 })).toBe(false)
    expect(esReferenciaVisual({ ...refBase, brandingEnProducto: 'otro' })).toBe(false)
  })

  it('referenciaVigente devuelve la caché solo si coinciden las fotos actuales de la ficha', () => {
    const iguales: FotoFicha[] = [
      { url: 'https://cdn/mockup.png', origen: 'branding' },
      { url: 'https://cdn/tienda-1.jpg', origen: 'tienda' },
      { url: 'https://cdn/subida.jpg', origen: 'subida' },
    ]
    expect(referenciaVigente(refBase, iguales)).toEqual(refBase)

    const cambiadas: FotoFicha[] = [
      { url: 'https://cdn/tienda-2.jpg', origen: 'tienda' },
      { url: 'https://cdn/subida.jpg', origen: 'subida' },
    ]
    expect(referenciaVigente(refBase, cambiadas)).toBeNull()
  })

  it('normalizarReferenciaVisual recorta índices fuera de rango y elimina códigos hex de la paleta', () => {
    const out = normalizarReferenciaVisual(
      {
        fotoMarcaIndex: 99,
        fotoProductoIndex: -3,
        marcaReferencia: '  ISYRA.  ',
        productoFisico: '   ',
        tieneLogoReferencia: true,
        logoReferencia: '  minimal wordmark  ',
        tienePackagingReferencia: false,
        packagingReferencia: 'debería ignorarse',
        brandingEnProducto: 'ninguno',
        superficieProducto: '   ',
        paletaReferencia: ['warm cream (#F6F2EB)', '#BD1347', 'blush beige', 'WARM CREAM', 'amber', 'stone', 'ivory', 'sand'],
        esteticaReferencia: '  soft minimal  ',
      },
      ['https://cdn/0.jpg', 'https://cdn/1.jpg', 'https://cdn/2.jpg'],
    )

    expect(out.fotoMarcaUrl).toBe('https://cdn/2.jpg')
    expect(out.fotoProductoUrl).toBe('https://cdn/0.jpg')
    expect(out.marcaReferencia).toBe('ISYRA.')
    expect(out.productoFisico).toBe('the physical product shown in the reference photos')
    expect(out.logoReferencia).toBe('minimal wordmark')
    expect(out.packagingReferencia).toBeNull()
    expect(out.superficieProducto).toBeNull()
    expect(out.paletaReferencia).toEqual(['warm cream', 'blush beige', 'amber', 'stone', 'ivory'])
    expect(out.paletaReferencia.join(' ')).not.toMatch(/#[0-9a-f]{3,8}/i)
    expect(out.esteticaReferencia).toBe('soft minimal')
  })
})
