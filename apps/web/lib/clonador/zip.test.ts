import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import type { AssetGenerado, SeccionCodigo, SistemaVisual } from './schemas'
import {
  ensamblarPaqueteModular,
  ensamblarPreviewHtml,
  ensamblarTemaCompleto,
  renderizarLiquidParaPreview,
} from './shopify-theme'
import { generarZipShopify } from './zip'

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

const SEC: SeccionCodigo = {
  id: 'sec-01',
  handleLiquid: 'clon-01-hero',
  filename: 'clon-01-hero.liquid',
  nombre: 'Hero y compra',
  tipo: 'hero_buybox',
  estado: 'listo',
  liquid: '<section id="shopify-section-{{ section.id }}"><img src="{{ \'clon-asset-01.webp\' | asset_url }}"></section>{% schema %}{"name":"Hero","presets":[{"name":"Hero"}]}{% endschema %}',
  previewHtml: '<div class="clon-wrap"><img src="{{ASSET:img-01}}"><img src="{{ASSET:svg-01}}"></div>',
  schemaJson: { name: 'Hero' },
  advertencias: [],
  error: null,
}

const SEC_HEADER: SeccionCodigo = {
  ...SEC,
  id: 'sec-00',
  handleLiquid: 'clon-00-header',
  filename: 'clon-00-header.liquid',
  nombre: 'Header',
  tipo: 'header',
  liquid: '<header id="shopify-section-{{ section.id }}">Mi Tienda</header>{% schema %}{"name":"Header","presets":[{"name":"Header"}]}{% endschema %}',
}

const SEC_FOOTER: SeccionCodigo = {
  ...SEC,
  id: 'sec-99',
  handleLiquid: 'clon-99-footer',
  filename: 'clon-99-footer.liquid',
  nombre: 'Footer',
  tipo: 'footer',
  liquid: '<footer id="shopify-section-{{ section.id }}">Pie</footer>{% schema %}{"name":"Footer","presets":[{"name":"Footer"}]}{% endschema %}',
}

const ASSETS: AssetGenerado[] = [
  {
    id: 'img-01',
    archivo: 'clon-asset-01.webp',
    seccionId: 'sec-01',
    tipo: 'imagen',
    estado: 'listo',
    url: 'https://storage.test/clon-asset-01.webp',
    svgCodigo: null,
    modelo: 'sunburst',
    error: null,
    actualizadoEn: null,
  },
  {
    id: 'svg-01',
    archivo: 'clon-icon-01.svg',
    seccionId: 'sec-01',
    tipo: 'svg',
    estado: 'listo',
    url: null,
    svgCodigo: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>',
    modelo: 'gemini',
    error: null,
    actualizadoEn: null,
  },
]

describe('shopify-theme y zip dual', () => {
  it('renderizarLiquidParaPreview resuelve schema defaults, image_picker fallback, for blocks y placeholder', () => {
    const liquid = `
<style>#shopify-section-{{ section.id }} .title { color: red; }</style>
<div id="shopify-section-{{ section.id }}">
  <h2 class="title">{{ section.settings.titulo }}</h2>
  {% if section.settings.img_1 != blank %}
    <img src="{{ section.settings.img_1 | image_url }}">
  {% else %}
    <img src="{{ 'clon-asset-01.webp' | asset_url }}">
  {% endif %}
  <img src="{{ 'clon-icon-01.svg' | asset_url }}">
  <img src="{{ 'clon-pendiente.webp' | asset_url }}">
  <span>{{ product.price | money }}</span>
  {% for block in section.blocks %}
    <p>{{ block.settings.texto }}</p>
  {% endfor %}
</div>
{% schema %}
{
  "name": "Bloques",
  "settings": [
    { "type": "text", "id": "titulo", "label": "Título", "default": "Titular real" },
    { "type": "image_picker", "id": "img_1", "label": "Imagen" }
  ],
  "blocks": [
    { "type": "item", "name": "Item", "settings": [{ "type": "text", "id": "texto", "label": "Texto" }] }
  ],
  "presets": [
    { "name": "Bloques", "blocks": [{ "type": "item", "settings": { "texto": "Beneficio A" } }] }
  ]
}
{% endschema %}`

    const pendingAsset: AssetGenerado = {
      id: 'img-02',
      archivo: 'clon-pendiente.webp',
      seccionId: 'sec-01',
      tipo: 'imagen',
      estado: 'generando',
      url: null,
      svgCodigo: null,
      modelo: null,
      error: null,
      actualizadoEn: null,
    }

    const html = renderizarLiquidParaPreview(liquid, {
      seccionId: 'sec-01',
      productoNombre: 'Sérum C',
      productoPrecio: 129,
      sistemaVisual: SV,
      assets: [...ASSETS, pendingAsset],
    })
    expect(html).toContain('#shopify-section-sec-01 .title')
    expect(html).toContain('Titular real')
    expect(html).toContain('https://storage.test/clon-asset-01.webp')
    expect(html).toContain('data:image/svg+xml;base64,')
    expect(html).toContain('S/ 129.00')
    expect(html).toContain('Beneficio A')
    expect(html).not.toContain('{%')
    expect(html).not.toContain('{{')
  })

  it('renderizarLiquidParaPreview evalúa {% style %} (incluso sin endstyle), visibilidad elsif, assign y case', () => {
    const liquid = `
{% style %}
  #shopify-section-{{ section.id }} .clon-root { background: {{ section.settings.bg_color }}; }
  {% if section.settings.visibilidad == 'solo_movil' %}
    @media (min-width: 768px) { #shopify-section-{{ section.id }} .clon-root { display: none !important; } }
  {% elsif section.settings.visibilidad == 'solo_desktop' %}
    @media (max-width: 767px) { #shopify-section-{{ section.id }} .clon-root { display: none !important; } }
  {% endif %}
{% style %}
<div class="clon-root">
  {% assign img1 = section.settings.imagen_1 %}
  {% if img1 != blank %}
    <img src="{{ img1 | image_url: width: 800 }}">
  {% else %}
    <img src="{{ 'clon-asset-01.webp' | asset_url }}">
  {% endif %}
  {% case section.settings.icono %}
    {% when 'check' %}<span>OK-CHECK</span>
    {% else %}<span>OTRO</span>
  {% endcase %}
  <span>{{ product.price | default: 12900 | money }}</span>
</div>
{% schema %}
{
  "name": "Complejo",
  "settings": [
    { "type": "color", "id": "bg_color", "label": "Fondo", "default": "#FAF8F5" },
    { "type": "select", "id": "visibilidad", "label": "Vis", "default": "ambos" },
    { "type": "image_picker", "id": "imagen_1", "label": "Img" },
    { "type": "text", "id": "icono", "label": "Icono", "default": "check" }
  ],
  "presets": [{ "name": "Complejo" }]
}
{% endschema %}`

    const html = renderizarLiquidParaPreview(liquid, {
      seccionId: 'sec-03',
      productoNombre: 'Sérum C',
      sistemaVisual: SV,
      assets: ASSETS,
    })
    expect(html).toContain('<style>')
    expect(html).toContain('</style>')
    expect(html).toContain('background: #FAF8F5;')
    expect(html).not.toContain('display: none !important')
    expect(html).toContain('https://storage.test/clon-asset-01.webp')
    expect(html).toContain('OK-CHECK')
    expect(html).toContain('S/ 129.00')
    expect(html).toContain('id="shopify-section-sec-03"')
    expect(html).not.toContain('{%')
    expect(html).not.toContain('{{')
  })

  it('renderizarLiquidParaPreview preserva class, id y atributos data/aria en {% form %}', () => {
    const liquid = `
<style>#shopify-section-{{ section.id }} .ft-newsletter__form { position: relative; }</style>
<div class="clon-root">
  {% form 'customer', class: 'ft-newsletter__form', id: 'nl-form', data-test: 'ok', aria-label: 'Newsletter' %}
    <button type="submit">→</button>
  {% endform %}
</div>
{% schema %}{"name":"Footer","presets":[{"name":"Footer"}]}{% endschema %}`

    const html = renderizarLiquidParaPreview(liquid, {
      seccionId: 'sec-20',
      productoNombre: 'Sérum C',
      sistemaVisual: SV,
      assets: [],
    })
    expect(html).toContain('<form class="clon-preview-form ft-newsletter__form" id="nl-form" data-test="ok" aria-label="Newsletter" onsubmit="return false">')
  })

  it('incluye barra fija solo-móvil en preview y ambos ZIPs cuando incluirStickyBar es true', () => {
    const htmlCon = ensamblarPreviewHtml({
      productoNombre: 'Crema facial · tienda.com',
      productoPrecio: 129,
      sistemaVisual: SV,
      secciones: [SEC],
      assets: ASSETS,
      incluirStickyBar: true,
    })
    expect(htmlCon).toContain('clon-sticky-bar')
    expect(htmlCon).toContain('S/ 129.00')
    expect(htmlCon).toContain('<span class="clon-sticky-title">Crema facial</span>')
    expect(htmlCon).toContain('display: none !important')

    const htmlSin = ensamblarPreviewHtml({
      productoNombre: 'Crema facial',
      productoPrecio: 129,
      sistemaVisual: SV,
      secciones: [SEC],
      assets: ASSETS,
      incluirStickyBar: false,
    })
    expect(htmlSin).not.toContain('clon-sticky-bar')

    const tema = ensamblarTemaCompleto({
      productoNombre: 'Crema facial',
      productoPrecio: 129,
      slugProducto: 'crema-facial',
      sistemaVisual: SV,
      secciones: [SEC],
      incluirStickyBar: true,
    })
    expect(tema['sections/clon-sticky-bar.liquid']).toContain('display: none !important')
    expect(tema['layout/theme.liquid']).toContain("{% section 'clon-sticky-bar' %}")

    const modular = ensamblarPaqueteModular({
      productoNombre: 'Crema facial',
      productoPrecio: 129,
      slugProducto: 'crema-facial',
      sistemaVisual: SV,
      secciones: [SEC],
      incluirStickyBar: true,
    })
    expect(modular['sections/clon-sticky-bar.liquid']).toBeDefined()
    expect(modular['templates/product.crema-facial.json']).toContain('clon-sticky-bar')
  })

  it('ensamblarPreviewHtml renderiza desde liquid resolviendo assets reales', () => {
    const html = ensamblarPreviewHtml({
      productoNombre: 'Sérum C',
      productoPrecio: 129,
      sistemaVisual: SV,
      secciones: [SEC],
      assets: ASSETS,
    })
    expect(html).toContain('https://storage.test/clon-asset-01.webp')
    expect(html).not.toContain('{{ASSET:')
  })

  it('ensamblarTemaCompleto usa header y footer clonados en theme.liquid sin duplicarlos en product.json', () => {
    const archivos = ensamblarTemaCompleto({
      productoNombre: 'Sérum C',
      slugProducto: 'serum-c',
      sistemaVisual: SV,
      secciones: [SEC_HEADER, SEC, SEC_FOOTER],
    })
    expect(archivos['layout/theme.liquid']).toContain("{% section 'clon-00-header' %}")
    expect(archivos['layout/theme.liquid']).toContain("{% section 'clon-99-footer' %}")
    expect(archivos['sections/clon-header.liquid']).toBeUndefined()
    expect(archivos['sections/clon-footer.liquid']).toBeUndefined()
    const prodJson = JSON.parse(archivos['templates/product.serum-c.json']) as { order: string[] }
    expect(prodJson.order).toEqual(['clon-01-hero'])
  })

  it('generarZipShopify arma tanto tema completo OS 2.0 como paquete modular', async () => {
    const binarios = [
      { archivo: 'clon-asset-01.webp', data: Buffer.from('FAKE_WEBP') },
      { archivo: 'clon-icon-01.svg', data: Buffer.from('<svg></svg>') },
    ]

    const tema = await generarZipShopify({
      modo: 'tema',
      productoNombre: 'Sérum C',
      slugProducto: 'serum-c',
      sistemaVisual: SV,
      secciones: [SEC],
      assetsBinarios: binarios,
    })
    expect(tema.filename).toBe('serum-c-shopify-theme.zip')
    const zipTema = await JSZip.loadAsync(tema.buffer)
    expect(zipTema.file('layout/theme.liquid')).not.toBeNull()
    expect(zipTema.file('config/settings_schema.json')).not.toBeNull()
    expect(zipTema.file('templates/product.serum-c.json')).not.toBeNull()
    expect(zipTema.file('sections/clon-01-hero.liquid')).not.toBeNull()
    expect(zipTema.file('assets/clon-asset-01.webp')).not.toBeNull()
    expect(zipTema.file('assets/clon-icon-01.svg')).not.toBeNull()
    expect(zipTema.file('LEEME-INSTALACION.txt')).not.toBeNull()

    const modular = await generarZipShopify({
      modo: 'modular',
      productoNombre: 'Sérum C',
      slugProducto: 'serum-c',
      sistemaVisual: SV,
      secciones: [SEC],
      assetsBinarios: binarios,
    })
    expect(modular.filename).toBe('serum-c-shopify-secciones.zip')
    const zipMod = await JSZip.loadAsync(modular.buffer)
    expect(zipMod.file('layout/theme.liquid')).toBeNull()
    expect(zipMod.file('sections/clon-01-hero.liquid')).not.toBeNull()
    expect(zipMod.file('assets/clon-asset-01.webp')).not.toBeNull()
    expect(zipMod.file('INSTRUCCIONES-TEMA-EXISTENTE.md')).not.toBeNull()
  })
})
