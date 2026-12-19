import { describe, expect, it } from 'vitest'
import { CapturaPaginaSchema, validarUrlPublicaBasica, type CapturaSeccionDom } from '@ph/shared'
import {
  BROWSER_SCRIPTS,
  dividirFranjasVerticales,
  emparejarSeccionesDesktop,
  esColorOscuro,
  filtrarYClasificarAssets,
  normalizarTokensDom,
  ratioAproximado,
  rgbAHex,
  type RawSeccionDesktop,
} from '../../lib/clonador/capturar'

const seccionBase = (indice: number, pistas: Partial<CapturaSeccionDom['pistas']> = {}): CapturaSeccionDom => ({
  indice,
  idDom: `shopify-section-${indice}`,
  tag: 'section',
  y: indice * 800,
  alto: 700,
  titulo: `Sección ${indice}`,
  textos: ['Texto'],
  ctas: ['Comprar ahora'],
  pistas: {
    tienePrecio: false,
    tieneAgregarCarrito: false,
    tieneVariantes: false,
    tieneAcordeon: false,
    tieneTestimonios: false,
    tieneTablaComparativa: false,
    esBarraFija: false,
    cantidadImagenes: 1,
    ...pistas,
  },
})

describe('validarUrlPublicaBasica', () => {
  it('acepta URLs públicas de producto y normaliza dominio', () => {
    expect(validarUrlPublicaBasica('https://www.mitienda.pe/products/serum-c')).toEqual({
      ok: true,
      url: 'https://www.mitienda.pe/products/serum-c',
      domain: 'mitienda.pe',
    })
  })

  it('rechaza localhost, IPs privadas, CGNAT/Tailscale, puertos raros, redes y file://', () => {
    const malas = [
      '',
      'no-es-url',
      'file:///etc/passwd',
      'http://localhost/admin',
      'http://127.0.0.1/products/x',
      'http://10.0.0.1/products/x',
      'http://169.254.169.254/latest/meta-data/',
      'http://172.16.5.4/products/x',
      'http://192.168.1.10/products/x',
      'http://100.64.0.1/products/x',
      'http://[::1]/products/x',
      'https://mitienda.pe:8443/products/x',
      'https://wa.me/51999999999',
      'https://www.instagram.com/mitienda',
      'https://play.google.com/store/apps/details?id=com.foo',
    ]
    for (const u of malas) {
      expect(validarUrlPublicaBasica(u).ok, u).toBe(false)
    }
  })
})

describe('helpers puros de captura', () => {
  it('convierte colores CSS a hex y detecta oscuros', () => {
    expect(rgbAHex('rgb(189, 19, 71)')).toBe('#BD1347')
    expect(rgbAHex('rgba(255, 255, 255, 0.9)')).toBe('#FFFFFF')
    expect(rgbAHex('rgba(0, 0, 0, 0)')).toBeNull()
    expect(rgbAHex('transparent')).toBeNull()
    expect(rgbAHex('#abc')).toBe('#AABBCC')
    expect(esColorOscuro('#1E0811')).toBe(true)
    expect(esColorOscuro('#F6F2EB')).toBe(false)
  })

  it('calcula ratios aproximados y franjas verticales sin pasarse del máximo', () => {
    expect(ratioAproximado(1080, 1080)).toBe('1:1')
    expect(ratioAproximado(1080, 1350)).toBe('4:5')
    expect(ratioAproximado(1080, 1920)).toBe('9:16')
    expect(ratioAproximado(1920, 1080)).toBe('16:9')

    expect(dividirFranjasVerticales(700, 844, 6)).toEqual([0])
    const franjas = dividirFranjasVerticales(4200, 844, 5)
    expect(franjas).toHaveLength(5)
    expect(franjas[0]).toBe(0)
    expect(franjas[franjas.length - 1]).toBe(4200 - 844)
  })

  it('normaliza tokens DOM con defaults limpios', () => {
    const t = normalizarTokensDom({
      fondo: 'rgb(20, 20, 24)',
      ctaFondo: '#BD1347',
      fuenteTitulos: '"Poppins", sans-serif',
      fuenteCuerpo: 'Lato, Arial',
      radioControles: '12px',
      radioTarjetas: 'auto',
    })
    expect(t).toMatchObject({
      fondo: '#141418',
      ctaFondo: '#BD1347',
      ctaTexto: '#FFFFFF',
      fuenteTitulos: 'Poppins',
      fuenteCuerpo: 'Lato',
      radioControles: '12px',
      radioTarjetas: '12px',
      esOscuro: true,
    })
  })
})

describe('filtrarYClasificarAssets y CapturaPaginaSchema', () => {
  it('deduplica por URL sin width/v, descarta tracking < 36px, preserva SVGs y clasifica roles', () => {
    const secciones = [
      seccionBase(0, { tieneAgregarCarrito: true }),
      seccionBase(1, { tieneTablaComparativa: true }),
    ]
    const assets = filtrarYClasificarAssets(
      [
        { url: 'https://cdn.tienda.com/prod.jpg?v=1&width=800', tipo: 'imagen', ancho: 800, alto: 800, seccionIndice: 0, y: 120, alt: 'Frasco principal' },
        { url: 'https://cdn.tienda.com/prod.jpg?v=2&width=1200', tipo: 'imagen', ancho: 1200, alto: 1200, seccionIndice: 0, y: 120, alt: 'Duplicado' },
        { url: 'https://www.facebook.com/tr?id=123', tipo: 'imagen', ancho: 100, alto: 100, seccionIndice: 0, y: 0 },
        { url: 'https://cdn.tienda.com/tiny.png', tipo: 'imagen', ancho: 16, alto: 16, seccionIndice: 0, y: 0 },
        { url: 'https://cdn.tienda.com/tabla.webp', tipo: 'imagen', ancho: 900, alto: 600, seccionIndice: 1, y: 900, alt: 'Comparativa' },
        { url: '', tipo: 'svg', svgCodigo: '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>', ancho: 24, alto: 24, seccionIndice: 0, y: 400, alt: 'Escudo garantía' },
      ],
      secciones,
    )

    expect(assets).toHaveLength(3)
    expect(assets[0]).toMatchObject({ id: 'img-01', rol: 'galeria_producto', ratio: '1:1' })
    expect(assets[1]).toMatchObject({ id: 'img-02', rol: 'comparativa', ratio: '3:2' })
    expect(assets[2]).toMatchObject({ id: 'svg-01', tipo: 'svg', rol: 'badge' })
  })

  it('valida una captura completa contra CapturaPaginaSchema', () => {
    const parsed = CapturaPaginaSchema.parse({
      version: 1,
      urlFinal: 'https://mitienda.pe/products/serum',
      dominio: 'mitienda.pe',
      capturadaEn: '2026-12-19T14:00:00.000Z',
      altoMovil: 3600,
      producto: {
        titulo: 'Sérum C',
        descripcion: 'Vitamina C estabilizada',
        precioTexto: 'S/ 129',
        moneda: 'PEN',
        esShopify: true,
        layoutDesktopColumnas: 2,
      },
      tokens: normalizarTokensDom({}),
      screenshots: [{ vista: 'mobile', indice: 0, url: 'https://storage.test/m0.jpg', ancho: 780, alto: 1688, scrollY: 0 }],
      secciones: [seccionBase(0, { tieneAgregarCarrito: true, tienePrecio: true })],
      assets: [],
    })
    expect(parsed.dominio).toBe('mitienda.pe')
  })

  it('todos los scripts de browser compilan como JS puro sin __name ni helpers del bundler', () => {
    expect(BROWSER_SCRIPTS).toHaveLength(6)
    for (const src of BROWSER_SCRIPTS) {
      expect(src).not.toContain('__name(')
      expect(() => new Function(src)).not.toThrow()
    }
  })

  it('emparejarSeccionesDesktop detecta barra sticky solo-móvil y adjunta estilos desktop', () => {
    const movil: CapturaSeccionDom[] = [
      { ...seccionBase(0), idDom: 'shopify-section-header', zona: 'header', titulo: 'Logo' },
      { ...seccionBase(1), idDom: 'shopify-section-hero', zona: 'main', titulo: 'Hero' },
      { ...seccionBase(2, { esBarraFija: true }), idDom: 'mobile-sticky-cta', zona: 'main', titulo: 'Comprar' },
      { ...seccionBase(3), idDom: 'shopify-section-footer', zona: 'footer', titulo: 'Pie' },
    ]
    const estilosBase = {
      fondo: 'rgb(255, 255, 255)',
      texto: 'rgb(20, 20, 20)',
      padding: '24px 16px 24px 16px',
      maxWidth: '1200px',
      display: 'grid',
      columnas: 2,
      alineacion: 'left',
      position: 'static',
      ancho: 1440,
      alto: 620,
    }
    const desktop: RawSeccionDesktop[] = [
      { dIdx: 0, idDom: 'shopify-section-header', zona: 'header', tag: 'div', titulo: 'Logo', y: 0, alto: 80, ancho: 1440, visibleDesktop: true, estilosDesktop: { ...estilosBase, alto: 80, columnas: 3 }, esBarraFija: false },
      { dIdx: 1, idDom: 'shopify-section-hero', zona: 'main', tag: 'div', titulo: 'Hero', y: 80, alto: 620, ancho: 1440, visibleDesktop: true, estilosDesktop: estilosBase, esBarraFija: false },
      { dIdx: 2, idDom: 'mobile-sticky-cta', zona: 'main', tag: 'div', titulo: 'Comprar', y: 0, alto: 0, ancho: 0, visibleDesktop: false, estilosDesktop: { ...estilosBase, alto: 0 }, esBarraFija: true },
      { dIdx: 3, idDom: 'shopify-section-footer', zona: 'footer', tag: 'footer', titulo: 'Pie', y: 900, alto: 280, ancho: 1440, visibleDesktop: true, estilosDesktop: { ...estilosBase, alto: 280, columnas: 4 }, esBarraFija: false },
    ]

    const { seccionesEmparejadas, mapaDesktopIdx } = emparejarSeccionesDesktop(movil, desktop)
    expect(seccionesEmparejadas[0]).toMatchObject({ visibleMovil: true, visibleDesktop: true, estilosDesktop: { columnas: 3 } })
    expect(seccionesEmparejadas[1]).toMatchObject({ visibleMovil: true, visibleDesktop: true, estilosDesktop: { maxWidth: '1200px', columnas: 2 } })
    expect(seccionesEmparejadas[2]).toMatchObject({ visibleMovil: true, visibleDesktop: false })
    expect(seccionesEmparejadas[3]).toMatchObject({ visibleMovil: true, visibleDesktop: true, estilosDesktop: { columnas: 4 } })
    expect(mapaDesktopIdx.get(0)).toBe(0)
    expect(mapaDesktopIdx.get(1)).toBe(1)
    expect(mapaDesktopIdx.has(2)).toBe(false)
    expect(mapaDesktopIdx.get(3)).toBe(3)
  })
})
