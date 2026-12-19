import { describe, expect, it } from 'vitest'
import { recolorearSvg, sanitizarSvg } from './assets'
import { construirTerminosProhibidos } from './guardas'
import type { BlueprintAsset, BlueprintSeccion, SistemaVisual } from './schemas'
import { construirLiquidFallback, ensamblarLiquidDesdePartes, validarSeccionLiquid } from './shopify-liquid'

const SV: SistemaVisual = {
  fondo: '#FFFFFF',
  superficie: '#F6F2EB',
  texto: '#141414',
  textoSuave: '#5E5E66',
  acento: '#BD1347',
  ctaFondo: '#BD1347',
  ctaTexto: '#FFFFFF',
  fuenteTitulos: 'Poppins',
  fuenteCuerpo: 'Lato',
  radioControles: '10px',
  radioTarjetas: '14px',
  esOscuro: false,
}

const SECCION_HERO: BlueprintSeccion = {
  id: 'sec-01',
  orden: 1,
  tipo: 'hero_buybox',
  nombre: 'Hero y compra',
  handleLiquid: 'clon-01-hero',
  layout: '2 columnas desktop',
  visibilidad: 'ambos',
  capturaSeccionIndices: [1],
  titulo: 'Sérum C Luminoso',
  subtitulo: 'Piel radiante en tu rutina diaria',
  bloques: [{ titulo: 'Absorción rápida', texto: 'Textura ligera', detalle: '' }],
  ctaTexto: 'Agregar al carrito',
  assetsIds: ['img-01'],
  activa: true,
}

const ASSET_IMG: BlueprintAsset = {
  id: 'img-01',
  archivo: 'clon-asset-01.webp',
  seccionId: 'sec-01',
  tipo: 'imagen',
  usaProducto: true,
  assetOrigenId: null,
  aspectRatio: '4:5',
  rol: 'hero',
  descripcion: 'Frasco principal',
  prompt: 'Serum bottle on clean marble',
  activo: true,
}

describe('sanitizarSvg y recolorearSvg', () => {
  it('acepta SVG vectorial limpio, agrega xmlns si falta y recolorea al acento', () => {
    const out = sanitizarSvg('<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" stroke="#222222" fill="none"/></svg>')
    expect(out).toContain('xmlns="http://www.w3.org/2000/svg"')
    const recol = recolorearSvg(out!, '#BD1347')
    expect(recol).toContain('stroke="#BD1347"')
    expect(recol).toContain('fill="none"')
  })

  it('rechaza script, handlers inline y URLs externas', () => {
    expect(sanitizarSvg('<svg><script>alert(1)</script></svg>')).toBeNull()
    expect(sanitizarSvg('<svg onload="alert(1)"><circle/></svg>')).toBeNull()
    expect(sanitizarSvg('<svg><image href="https://evil.com/x.png"/></svg>')).toBeNull()
  })
})

describe('construirLiquidFallback y validarSeccionLiquid', () => {
  it('el fallback determinista siempre pasa validarSeccionLiquid para hero_buybox, header, footer y solo_movil', () => {
    for (const sec of [
      SECCION_HERO,
      { ...SECCION_HERO, id: 'sec-00', tipo: 'header' as const, handleLiquid: 'clon-00-header', assetsIds: [] },
      { ...SECCION_HERO, id: 'sec-99', tipo: 'footer' as const, handleLiquid: 'clon-99-footer', assetsIds: [] },
      { ...SECCION_HERO, id: 'sec-sticky', tipo: 'announcement_bar' as const, visibilidad: 'solo_movil' as const, assetsIds: [] },
    ]) {
      const assetsSec = sec.assetsIds.length ? [ASSET_IMG] : []
      const fb = construirLiquidFallback({
        seccion: sec,
        assetsSeccion: assetsSec,
        sistemaVisual: SV,
        ficha: { nombre: 'Sérum C', precio: 129 },
      })
      expect(
        validarSeccionLiquid(fb.liquid, { seccion: sec, assetsSeccion: assetsSec, sourceDomain: 'competidor.pe' }),
      ).toBeNull()
    }
  })

  it('detecta schema inválido, CSS sin encapsular, falta de form product, fuga de dominio y falta de reglas responsive', () => {
    const err = validarSeccionLiquid(
      '<style>.btn{color:red}</style><a href="https://competidor.pe">x</a>{% schema %}{bad}{% endschema %}',
      { seccion: SECCION_HERO, assetsSeccion: [ASSET_IMG], sourceDomain: 'competidor.pe' },
    )!
    expect(err).toMatch(/JSON inválido/)
    expect(err).toMatch(/#shopify-section-/)
    expect(err).toMatch(/min-width/)
    expect(err).toMatch(/form 'product'/)
    expect(err).toMatch(/competidor\.pe/)
    expect(err).toMatch(/clon-asset-01\.webp/)

    const soloMovilSec: BlueprintSeccion = { ...SECCION_HERO, tipo: 'custom', visibilidad: 'solo_movil', assetsIds: [] }
    const errMovil = validarSeccionLiquid(
      '<style>#shopify-section-{{ section.id }} .bar { display: flex; }</style><div id="shopify-section-{{ section.id }}" class="bar">ok</div>{% schema %}{"name":"Sticky","presets":[{"name":"Sticky"}]}{% endschema %}',
      { seccion: soloMovilSec, assetsSeccion: [], sourceDomain: 'competidor.pe' },
    )!
    expect(errMovil).toMatch(/solo_movil/)

    const errStyle = validarSeccionLiquid(
      '{% style %}#shopify-section-{{ section.id }} .x { color: red; } @media (min-width: 768px) { #shopify-section-{{ section.id }} .x { color: blue; } }{% style %}<div class="x">ok</div>{% schema %}{"name":"X","presets":[{"name":"X"}]}{% endschema %}',
      { seccion: { ...SECCION_HERO, tipo: 'custom', assetsIds: [] }, assetsSeccion: [], sourceDomain: 'competidor.pe' },
    )!
    expect(errStyle).toMatch(/endstyle/)
  })

  it('rechaza fuga de marca/producto, colores de referencia en modo marca y archivos asset_url inventados', () => {
    const prohibidos = construirTerminosProhibidos(
      {
        dominio: 'apolocosmetics.com',
        producto: {
          titulo: 'Bálsamo barba y bigote',
          descripcion: 'Minoxidil 20%',
          precioTexto: '$1,199',
          moneda: 'MXN',
          esShopify: true,
          layoutDesktopColumnas: 2,
        },
      },
      {
        nombre: 'Crema facial',
        precio: 129,
        problema: 'Manchas',
        beneficios: ['Hidrata'],
        publico: 'General',
        confianza: { pagos: [], entrega: '', envio: 'Envío', garantia: '' },
      },
    )

    const assembled = ensamblarLiquidDesdePartes({
      css: '#shopify-section-{{ section.id }} .box { color: #00E5BE; } @media (min-width: 768px) { #shopify-section-{{ section.id }} .box { max-width: 900px; } }',
      markup: `<div class="box">apolo barba <img src="{{ 'clon-14-how-to-use.jpg' | asset_url }}"></div>`,
      schemaJson: '{"name":"Test","presets":[{"name":"Test"}]}',
    })
    expect(assembled).toContain('<style>')
    expect(assembled).toContain('{% schema %}')

    const err = validarSeccionLiquid(assembled, {
      seccion: { ...SECCION_HERO, tipo: 'custom', assetsIds: [] },
      assetsSeccion: [],
      sourceDomain: 'apolocosmetics.com',
      terminosProhibidos: prohibidos,
      estiloPaleta: 'marca',
      capturaTokens: { acento: '#00EDD4', ctaFondo: '#00EDD4' },
      sistemaVisual: { ...SV, acento: '#D97706', ctaFondo: '#D97706' },
    })!
    expect(err).toMatch(/apolo/)
    expect(err).toMatch(/barba/)
    expect(err).toMatch(/#00E5BE/)
    expect(err).toMatch(/clon-14-how-to-use\.jpg/)
  })
})
