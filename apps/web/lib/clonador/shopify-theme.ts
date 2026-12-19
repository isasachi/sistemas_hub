// Ensamblador PURO de tema Shopify OS 2.0 completo, paquete modular y Preview HTML determinista
// (2026-12-19, V2.1: motor Shopify Liquid real con `liquidjs`, normalización de `{% style %}`,
// soporte de header/footer clonados y wrapper `#shopify-section-<id>` fiel a Shopify).
import { Liquid } from 'liquidjs'
import type { AssetGenerado, SeccionCodigo, SistemaVisual } from './schemas'

export interface EntradaEnsamblado {
  productoNombre: string
  productoPrecio?: number
  slugProducto: string
  sistemaVisual: SistemaVisual
  secciones: SeccionCodigo[]
  incluirStickyBar?: boolean
}

const escaparHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function googleFontsHref(sv: SistemaVisual): string {
  const familias = [...new Set([sv.fuenteTitulos.trim(), sv.fuenteCuerpo.trim()].filter(Boolean))]
    .map((f) => `family=${encodeURIComponent(f).replace(/%20/g, '+')}:wght@400;500;600;700;800`)
    .join('&')
  return familias ? `https://fonts.googleapis.com/css2?${familias}&display=swap` : ''
}

function buildBaseCss(sv: SistemaVisual): string {
  return `:root {
  --clon-fondo: ${sv.fondo};
  --clon-superficie: ${sv.superficie};
  --clon-texto: ${sv.texto};
  --clon-texto-suave: ${sv.textoSuave};
  --clon-acento: ${sv.acento};
  --clon-cta-fondo: ${sv.ctaFondo};
  --clon-cta-texto: ${sv.ctaTexto};
  --clon-fuente-titulos: '${sv.fuenteTitulos}', system-ui, -apple-system, sans-serif;
  --clon-fuente-cuerpo: '${sv.fuenteCuerpo}', system-ui, -apple-system, sans-serif;
  --clon-radio-controles: ${sv.radioControles};
  --clon-radio-tarjetas: ${sv.radioTarjetas};
}
*, *::before, *::after { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--clon-fondo);
  color: var(--clon-texto);
  font-family: var(--clon-fuente-cuerpo);
  -webkit-font-smoothing: antialiased;
}
img { max-width: 100%; }
`
}

function placeholderSvgDataUri(sv: SistemaVisual, etiqueta = 'Generando imagen…'): string {
  const bg = /^#[0-9a-fA-F]{6}$/.test(sv.superficie) ? sv.superficie : '#F3F4F6'
  const fg = /^#[0-9a-fA-F]{6}$/.test(sv.textoSuave) ? sv.textoSuave : '#6B7280'
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 400" width="600" height="400"><rect width="600" height="400" fill="${bg}"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="${fg}" font-family="sans-serif" font-size="18">${escaparHtml(etiqueta)}</text></svg>`
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf-8').toString('base64')}`
}

/**
 * Repara errores frecuentes de Liquid generados por LLM antes de renderizar/empaquetar:
 *   - Cierre de `{% style %}` con otro `{% style %}` en lugar de `{% endstyle %}`.
 *   - Uso de `{% default %}` dentro de `{% case %}` en lugar de `{% else %}`.
 */
export function normalizarStyleTagsLiquid(liquid: string): string {
  let out = liquid.replace(/\{%-?\s*default\s*-?%\}/gi, '{% else %}')
  const aperturas = out.match(/\{%-?\s*style\s*-?%\}/gi) ?? []
  const cierres = out.match(/\{%-?\s*endstyle\s*-?%\}/gi) ?? []
  if (cierres.length > 0 || aperturas.length === 0 || aperturas.length % 2 !== 0) {
    return out
  }
  let idx = 0
  out = out.replace(/\{%-?\s*style\s*-?%\}/gi, (m) => {
    idx++
    return idx % 2 === 0 ? '{% endstyle %}' : m
  })
  return out
}

function extraerSchemaDefaults(liquid: string): {
  settingsObj: Record<string, unknown>
  presetBlocks: { id: string; type: string; settings: Record<string, unknown>; shopify_attributes: string }[]
} {
  const settingsObj: Record<string, unknown> = {}
  const blockDefs = new Map<string, Record<string, unknown>>()
  const blockImgIds = new Map<string, Set<string>>()
  const presetBlocks: { id: string; type: string; settings: Record<string, unknown>; shopify_attributes: string }[] = []

  const m = liquid.match(/\{%-?\s*schema\s*-?%\}([\s\S]*?)\{%-?\s*endschema\s*-?%\}/i)
  if (!m) return { settingsObj, presetBlocks }

  try {
    const schema = JSON.parse(m[1].trim()) as {
      settings?: { id?: string; type?: string; default?: unknown }[]
      blocks?: { type?: string; settings?: { id?: string; type?: string; default?: unknown }[] }[]
      presets?: { blocks?: { type?: string; settings?: Record<string, unknown> }[] }[]
    }
    if (Array.isArray(schema.settings)) {
      for (const s of schema.settings) {
        if (!s || typeof s !== 'object' || !s.id) continue
        if (s.type === 'image_picker' || s.type === 'link_list') {
          settingsObj[s.id] = ''
        } else if (s.default !== undefined) {
          settingsObj[s.id] = s.default
        }
      }
    }
    if (Array.isArray(schema.blocks)) {
      for (const b of schema.blocks) {
        if (!b?.type) continue
        const defs: Record<string, unknown> = {}
        const imgIds = new Set<string>()
        if (Array.isArray(b.settings)) {
          for (const bs of b.settings) {
            if (!bs?.id) continue
            if (bs.type === 'image_picker' || bs.type === 'link_list') {
              defs[bs.id] = ''
              imgIds.add(bs.id)
            } else if (bs.default !== undefined) {
              defs[bs.id] = bs.default
            }
          }
        }
        blockDefs.set(b.type, defs)
        blockImgIds.set(b.type, imgIds)
      }
    }
    const pBlocks = schema.presets?.[0]?.blocks
    if (Array.isArray(pBlocks)) {
      pBlocks.forEach((pb, i) => {
        if (!pb?.type) return
        const merged: Record<string, unknown> = { ...(blockDefs.get(pb.type) ?? {}), ...(pb.settings ?? {}) }
        const imgIds = blockImgIds.get(pb.type)
        if (imgIds) {
          for (const id of imgIds) merged[id] = ''
        }
        presetBlocks.push({
          id: `blk-${i + 1}`,
          type: pb.type,
          settings: merged,
          shopify_attributes: '',
        })
      })
    }
  } catch {
    /* schema inválido — continuar con defaults vacíos */
  }
  return { settingsObj, presetBlocks }
}

function crearMotorLiquid(
  sv: SistemaVisual,
  assetByArchivo: Map<string, string>,
): Liquid {
  const engine = new Liquid({
    strictVariables: false,
    strictFilters: false,
    lenientIf: true,
    outputEscape: undefined,
  })

  // Tag `{% form 'product', product, class: '...', id: '...' %}...{% endform %}`
  engine.registerTag('form', {
    parse(tagToken, remainTokens) {
      this.templates = []
      const rawArgs = String(tagToken.args ?? '')
      let extraClass = ''
      let formId = ''
      const extras: string[] = []
      const attrRe = /\b([a-z][a-z0-9_-]*)\s*:\s*(['"])([\s\S]*?)\2/gi
      let m: RegExpExecArray | null
      while ((m = attrRe.exec(rawArgs)) !== null) {
        const k = m[1].toLowerCase()
        const v = m[3].trim()
        if (!v) continue
        if (k === 'class') extraClass = v
        else if (k === 'id') formId = v
        else if (k.startsWith('data-') || k.startsWith('aria-')) {
          extras.push(`${k}="${escaparHtml(v)}"`)
        }
      }
      if (/\bnovalidate\b/i.test(rawArgs)) extras.push('novalidate')
      this.openTag =
        `<form class="clon-preview-form${extraClass ? ` ${escaparHtml(extraClass)}` : ''}"` +
        `${formId ? ` id="${escaparHtml(formId)}"` : ''}` +
        `${extras.length ? ` ${extras.join(' ')}` : ''}` +
        ` onsubmit="return false">`

      this.liquid.parser
        .parseStream(remainTokens)
        .on('tag:endform', function () {
          this.stop()
        })
        .on('template', (tpl) => {
          this.templates.push(tpl)
        })
        .on('end', () => {
          throw new Error(`tag ${tagToken.getText()} not closed`)
        })
        .start()
    },
    *render(ctx, emitter) {
      emitter.write(this.openTag as string)
      yield this.liquid.renderer.renderTemplates(this.templates, ctx, emitter)
      emitter.write('</form>')
    },
  })

  // Tag `{% stylesheet %}...{% endstylesheet %}`
  engine.registerTag('stylesheet', {
    parse(tagToken, remainTokens) {
      this.templates = []
      this.liquid.parser
        .parseStream(remainTokens)
        .on('tag:endstylesheet', function () {
          this.stop()
        })
        .on('template', (tpl) => {
          this.templates.push(tpl)
        })
        .on('end', () => {
          throw new Error(`tag ${tagToken.getText()} not closed`)
        })
        .start()
    },
    *render(ctx, emitter) {
      emitter.write('<style>')
      yield this.liquid.renderer.renderTemplates(this.templates, ctx, emitter)
      emitter.write('</style>')
    },
  })

  // Tag `{% javascript %}...{% endjavascript %}` (omitido en iframe sandboxed)
  engine.registerTag('javascript', {
    parse(tagToken, remainTokens) {
      this.liquid.parser
        .parseStream(remainTokens)
        .on('tag:endjavascript', function () {
          this.stop()
        })
        .on('end', () => {
          throw new Error(`tag ${tagToken.getText()} not closed`)
        })
        .start()
    },
    render() {
      return ''
    },
  })

  // Filtros de Shopify
  engine.registerFilter('asset_url', (v: unknown) => {
    const key = String(v ?? '').trim()
    if (!key) return ''
    return assetByArchivo.get(key) ?? placeholderSvgDataUri(sv, key)
  })
  engine.registerFilter('image_url', (v: unknown) => {
    if (typeof v === 'string' && /^(https?:|data:)/i.test(v.trim())) return v.trim()
    return ''
  })
  engine.registerFilter('money', (v: unknown) => {
    if (typeof v === 'number' && Number.isFinite(v)) return `S/ ${(v / 100).toFixed(2)}`
    const s = String(v ?? '').trim()
    if (!s) return ''
    const n = Number(s)
    if (Number.isFinite(n) && /^\d+(?:\.\d+)?$/.test(s)) return `S/ ${(n / 100).toFixed(2)}`
    return s
  })
  engine.registerFilter('money_with_currency', (v: unknown) => {
    if (typeof v === 'number' && Number.isFinite(v)) return `S/ ${(v / 100).toFixed(2)} PEN`
    const s = String(v ?? '').trim()
    if (!s) return ''
    const n = Number(s)
    if (Number.isFinite(n) && /^\d+(?:\.\d+)?$/.test(s)) return `S/ ${(n / 100).toFixed(2)} PEN`
    return s
  })
  engine.registerFilter('money_without_currency', (v: unknown) => {
    if (typeof v === 'number' && Number.isFinite(v)) return (v / 100).toFixed(2)
    return String(v ?? '').trim()
  })
  engine.registerFilter('stylesheet_tag', (v: unknown) => {
    const href = String(v ?? '').trim()
    return href ? `<link rel="stylesheet" href="${escaparHtml(href)}">` : ''
  })
  engine.registerFilter('img_tag', (v: unknown, alt?: unknown) => {
    const src = String(v ?? '').trim()
    return src ? `<img src="${escaparHtml(src)}" alt="${escaparHtml(String(alt ?? ''))}">` : ''
  })

  return engine
}

/**
 * Renderiza un archivo Shopify OS 2.0 `.liquid` a HTML previsualizable usando `liquidjs`.
 * Evalúa `{% style %}`, `{% if/elsif/else %}`, `{% assign %}`, `{% case %}`, `{% for %}`,
 * `{% form %}`, defaults de `{% schema %}` y filtros Shopify (`asset_url`, `money`, etc.).
 */
export function renderizarLiquidParaPreview(
  liquid: string,
  ctx: {
    seccionId: string
    productoNombre: string
    productoPrecio?: number
    sistemaVisual: SistemaVisual
    assets: AssetGenerado[]
  },
): string {
  const { seccionId, productoNombre, productoPrecio, sistemaVisual: sv, assets } = ctx
  const scopeId = `shopify-section-${seccionId}`

  const assetByArchivo = new Map<string, string>()
  for (const a of assets) {
    if (a.estado === 'listo' && a.tipo === 'imagen' && a.url) {
      assetByArchivo.set(a.archivo, a.url)
    } else if (a.estado === 'listo' && a.tipo === 'svg' && a.svgCodigo) {
      const b64 = Buffer.from(a.svgCodigo, 'utf-8').toString('base64')
      assetByArchivo.set(a.archivo, `data:image/svg+xml;base64,${b64}`)
    } else if (a.tipo === 'imagen') {
      assetByArchivo.set(a.archivo, placeholderSvgDataUri(sv))
    }
  }

  const normalizado = normalizarStyleTagsLiquid(liquid)
  const { settingsObj, presetBlocks } = extraerSchemaDefaults(normalizado)

  const preprocesado = normalizado
    .replace(/\{%-?\s*schema\s*-?%\}[\s\S]*?\{%-?\s*endschema\s*-?%\}/gi, '')
    .replace(/\{%-?\s*style\s*-?%\}/gi, '<style>')
    .replace(/\{%-?\s*endstyle\s*-?%\}/gi, '</style>')

  const priceCents =
    typeof productoPrecio === 'number' && Number.isFinite(productoPrecio) && productoPrecio > 0
      ? Math.round(productoPrecio * 100)
      : null
  const compareAtCents = priceCents !== null ? Math.round(priceCents * 1.3) : null

  const defaultVariant = { id: 1, title: 'Estándar', price: priceCents ?? 0, available: true }
  const scope = {
    section: {
      id: seccionId,
      settings: settingsObj,
      blocks: presetBlocks,
    },
    product: {
      title: productoNombre,
      price: priceCents,
      compare_at_price: compareAtCents,
      available: true,
      variants: [defaultVariant],
      selected_or_first_available_variant: defaultVariant,
    },
    shop: { name: productoNombre, currency: 'PEN' },
    cart: { item_count: 0 },
    routes: {
      root_url: '#',
      cart_url: '#',
      all_products_collection_url: '#',
    },
    linklists: {},
    request: { locale: { iso_code: 'es' } },
  }

  let html = ''
  try {
    const engine = crearMotorLiquid(sv, assetByArchivo)
    html = engine.parseAndRenderSync(preprocesado, scope)
  } catch (e) {
    console.warn(
      `[clonador/preview] error renderizando Liquid en ${seccionId}:`,
      e instanceof Error ? e.message : e,
    )
    // Fallback seguro: conservar <style> válido y limpiar tags Liquid para no mostrar CSS como texto
    html = preprocesado
      .replace(/\{%-?\s*comment\s*-?%\}[\s\S]*?\{%-?\s*endcomment\s*-?%\}/gi, '')
      .replace(/#shopify-section-\{\{\s*section\.id\s*\}\}/g, `#${scopeId}`)
      .replace(/\{\{\s*(['"])([^'"]+)\1\s*\|\s*asset_url(?:\s*\|[^}]*)?\s*\}\}/gi, (_, _q: string, f: string) =>
        assetByArchivo.get(f.trim()) ?? placeholderSvgDataUri(sv, f.trim()),
      )
      .replace(/\{%-?[\s\S]*?-?%\}/g, '')
      .replace(/\{\{(?!ASSET:)[^}]*\}\}/g, '')
  }

  // Quitar <script>...</script> (no corren en iframe sandboxed sin allow-scripts)
  html = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').trim()

  // Envolver con el ID exacto de Shopify si el markup no lo declara ya
  if (!new RegExp(`id\\s*=\\s*["']${scopeId}["']`, 'i').test(html)) {
    return `<div id="${scopeId}" class="shopify-section">\n${html}\n</div>`
  }

  return html
}

function buildProductTemplateJson(secciones: SeccionCodigo[]): string {
  const sections: Record<string, { type: string; settings: Record<string, unknown> }> = {}
  const order: string[] = []
  for (const s of secciones) {
    sections[s.handleLiquid] = { type: s.handleLiquid, settings: {} }
    order.push(s.handleLiquid)
  }
  return JSON.stringify({ sections, order }, null, 2)
}

/** Detecta el precio en soles desde secciones `hero_buybox` cuando no se pasó `productoPrecio` en memoria. */
export function detectarPrecioDesdeSecciones(secciones: SeccionCodigo[]): number | undefined {
  for (const s of secciones) {
    if (s.estado !== 'listo' || s.tipo !== 'hero_buybox') continue
    const m = s.liquid.match(/S\/\s*(\d+(?:[.,]\d{1,2})?)/i)
    if (m?.[1]) {
      const n = parseFloat(m[1].replace(',', '.'))
      if (Number.isFinite(n) && n > 0) return n
    }
  }
  return undefined
}

/** Comprueba si alguna sección lista ya incluye una barra fija inferior (`position: fixed` + `bottom: 0`). */
export function yaTieneBarraFija(secciones: SeccionCodigo[]): boolean {
  return secciones.some(
    (s) =>
      s.estado === 'listo' &&
      /position\s*:\s*fixed/i.test(s.liquid) &&
      /bottom\s*:\s*0(?:px)?\b/i.test(s.liquid),
  )
}

/**
 * Construye una sección Shopify OS 2.0 real (`clon-sticky-bar.liquid`) de barra fija de compra
 * SOLO MÓVIL, estilizada con `sistemaVisual` y conectada a `{% form 'product', product %}`.
 */
export function construirLiquidStickyMovil(args: {
  productoNombre: string
  productoPrecio?: number
  ctaTexto?: string
  sistemaVisual: SistemaVisual
}): string {
  const { productoNombre, productoPrecio, sistemaVisual: sv } = args
  const tituloLimpio = productoNombre.split(' · ')[0]?.trim() || productoNombre
  const ctaDefault = args.ctaTexto?.trim() || 'Agregar al carrito'
  const precioNum =
    typeof productoPrecio === 'number' && Number.isFinite(productoPrecio) && productoPrecio > 0
      ? productoPrecio
      : undefined
  const precioCents = precioNum !== undefined ? Math.round(precioNum * 100) : 0
  const precioExpr =
    precioNum !== undefined
      ? `{{ product.price | default: ${precioCents} | money }}`
      : `{{ product.price | money }}`

  const schema = {
    name: 'Barra fija móvil de compra',
    settings: [
      { type: 'text', id: 'titulo', label: 'Nombre corto del producto', default: tituloLimpio.slice(0, 60) },
      { type: 'text', id: 'cta_texto', label: 'Texto del botón', default: ctaDefault.slice(0, 32) },
      { type: 'color', id: 'fondo', label: 'Fondo', default: sv.superficie },
      { type: 'color', id: 'texto', label: 'Texto', default: sv.texto },
      { type: 'color', id: 'acento', label: 'Color de precio', default: sv.acento },
      { type: 'color', id: 'cta_fondo', label: 'Fondo del botón', default: sv.ctaFondo },
      { type: 'color', id: 'cta_texto_color', label: 'Texto del botón', default: sv.ctaTexto },
    ],
    presets: [{ name: 'Barra fija móvil de compra' }],
  }

  return `<style>
  #shopify-section-{{ section.id }} .clon-sticky-bar {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 999;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 14px calc(10px + env(safe-area-inset-bottom, 0px));
    background: {{ section.settings.fondo | default: '${sv.superficie}' }};
    color: {{ section.settings.texto | default: '${sv.texto}' }};
    border-top: 1px solid rgba(128, 128, 128, 0.22);
    box-shadow: 0 -6px 20px rgba(0, 0, 0, 0.1);
    font-family: '${sv.fuenteCuerpo}', system-ui, sans-serif;
  }
  #shopify-section-{{ section.id }} .clon-sticky-info {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  #shopify-section-{{ section.id }} .clon-sticky-title {
    font-family: '${sv.fuenteTitulos}', system-ui, sans-serif;
    font-size: 13px;
    font-weight: 700;
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  #shopify-section-{{ section.id }} .clon-sticky-price {
    font-size: 14px;
    font-weight: 800;
    color: {{ section.settings.acento | default: '${sv.acento}' }};
    line-height: 1.2;
  }
  #shopify-section-{{ section.id }} .clon-sticky-form {
    flex-shrink: 0;
    margin: 0;
  }
  #shopify-section-{{ section.id }} .clon-sticky-btn {
    border: 0;
    border-radius: ${sv.radioControles};
    background: {{ section.settings.cta_fondo | default: '${sv.ctaFondo}' }};
    color: {{ section.settings.cta_texto_color | default: '${sv.ctaTexto}' }};
    font-family: '${sv.fuenteTitulos}', system-ui, sans-serif;
    font-size: 13px;
    font-weight: 700;
    padding: 11px 16px;
    cursor: pointer;
    white-space: nowrap;
  }
  @media (max-width: 767px) {
    body { padding-bottom: 78px; }
  }
  @media (min-width: 768px) {
    #shopify-section-{{ section.id }} .clon-sticky-bar {
      display: none !important;
    }
  }
</style>
<div class="clon-sticky-bar" role="region" aria-label="Compra rápida">
  <div class="clon-sticky-info">
    <span class="clon-sticky-title">{{ section.settings.titulo }}</span>
    <span class="clon-sticky-price">${precioExpr}</span>
  </div>
  {% form 'product', product, class: 'clon-sticky-form' %}
    <input type="hidden" name="id" value="{{ product.selected_or_first_available_variant.id }}">
    <button type="submit" name="add" class="clon-sticky-btn">{{ section.settings.cta_texto | default: '${escaparHtml(ctaDefault)}' }}</button>
  {% endform %}
</div>

{% schema %}
${JSON.stringify(schema, null, 2)}
{% endschema %}
`
}

function buildThemeLiquid(
  productoNombre: string,
  sv: SistemaVisual,
  headerHandle: string,
  footerHandle: string,
  incluirStickySection = false,
): string {
  const fonts = googleFontsHref(sv)
  return `<!doctype html>
<html lang="{{ request.locale.iso_code | default: 'es' }}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>{{ page_title }} — {{ shop.name }}</title>
  {% if page_description %}<meta name="description" content="{{ page_description | escape }}">{% endif %}
  ${fonts ? `<link rel="preconnect" href="https://fonts.googleapis.com">\n  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n  <link href="${fonts}" rel="stylesheet">` : ''}
  {{ 'clon-base.css' | asset_url | stylesheet_tag }}
  {{ content_for_header }}
</head>
<body class="clon-body" data-product-title="${escaparHtml(productoNombre)}">
  {% section '${headerHandle}' %}
  <main id="MainContent" role="main">
    {{ content_for_layout }}
  </main>
  {% section '${footerHandle}' %}
  ${incluirStickySection ? "{% section 'clon-sticky-bar' %}" : ''}
</body>
</html>
`
}

const CLON_HEADER_LIQUID = `<header id="shopify-section-{{ section.id }}" style="padding:14px 20px;border-bottom:1px solid rgba(128,128,128,0.16);background:var(--clon-fondo,#fff);display:flex;align-items:center;justify-content:space-between;">
  <a href="{{ routes.root_url }}" style="font-weight:800;font-size:1.05rem;color:var(--clon-texto,#141414);text-decoration:none;font-family:var(--clon-fuente-titulos,sans-serif);">
    {% if section.settings.logo != blank %}
      <img src="{{ section.settings.logo | image_url: width: 220 }}" alt="{{ shop.name }}" style="height:32px;width:auto;display:block;">
    {% else %}
      {{ shop.name }}
    {% endif %}
  </a>
  <a href="{{ routes.cart_url }}" style="font-weight:700;font-size:0.9rem;color:var(--clon-texto,#141414);text-decoration:none;">
    Carrito ({{ cart.item_count }})
  </a>
</header>
{% schema %}
{
  "name": "Header minimalista",
  "settings": [
    { "type": "image_picker", "id": "logo", "label": "Logo de la tienda" }
  ]
}
{% endschema %}
`

const CLON_FOOTER_LIQUID = `<footer id="shopify-section-{{ section.id }}" style="padding:28px 20px;text-align:center;border-top:1px solid rgba(128,128,128,0.16);font-size:0.85rem;color:var(--clon-texto-suave,#5e5e66);background:var(--clon-fondo,#fff);">
  <p style="margin:0;">© {{ 'now' | date: '%Y' }} {{ shop.name }}. Todos los derechos reservados.</p>
</footer>
{% schema %}
{
  "name": "Footer minimalista",
  "settings": []
}
{% endschema %}
`

/** Devuelve todos los archivos de texto de un tema Shopify OS 2.0 listo para subir como ZIP. */
export function ensamblarTemaCompleto(args: EntradaEnsamblado): Record<string, string> {
  const { productoNombre, productoPrecio, slugProducto, sistemaVisual: sv, secciones, incluirStickyBar = false } = args
  const listos = secciones.filter((s) => s.estado === 'listo' && s.liquid.trim())
  const headerClonado = listos.find((s) => s.tipo === 'header') ?? null
  const footerClonado = listos.find((s) => s.tipo === 'footer') ?? null

  const headerHandle = headerClonado?.handleLiquid ?? 'clon-header'
  const footerHandle = footerClonado?.handleLiquid ?? 'clon-footer'
  const agregarSticky = Boolean(incluirStickyBar && !yaTieneBarraFija(listos))

  // Excluir header/footer clonados de `templates/product.*.json` para no duplicarlos en `layout/theme.liquid`
  const cuerpo = listos.filter((s) => s.id !== headerClonado?.id && s.id !== footerClonado?.id)
  const productJson = buildProductTemplateJson(cuerpo)

  const archivos: Record<string, string> = {
    'layout/theme.liquid': buildThemeLiquid(productoNombre, sv, headerHandle, footerHandle, agregarSticky),
    'config/settings_schema.json': JSON.stringify(
      [
        {
          name: 'theme_info',
          theme_name: `Clonador · ${productoNombre}`.slice(0, 48),
          theme_version: '1.0.0',
          theme_author: 'Legacy Brand Hub',
          theme_documentation_url: 'https://help.shopify.com/es/manual/online-store/themes',
          theme_support_url: 'https://help.shopify.com/es',
        },
        {
          name: 'Colores base',
          settings: [
            { type: 'color', id: 'clon_fondo', label: 'Fondo principal', default: sv.fondo },
            { type: 'color', id: 'clon_acento', label: 'Color de acento', default: sv.acento },
            { type: 'color', id: 'clon_cta', label: 'Color del botón CTA', default: sv.ctaFondo },
          ],
        },
      ],
      null,
      2,
    ),
    'config/settings_data.json': JSON.stringify({ current: { clon_fondo: sv.fondo, clon_acento: sv.acento, clon_cta: sv.ctaFondo } }, null, 2),
    'locales/es.default.json': JSON.stringify(
      {
        general: {
          accessibility: { skip_to_text: 'Ir al contenido' },
          cart: { title: 'Carrito' },
        },
        products: {
          product: { add_to_cart: 'Agregar al carrito', sold_out: 'Agotado' },
        },
      },
      null,
      2,
    ),
    'assets/clon-base.css': buildBaseCss(sv),
    [`templates/product.${slugProducto}.json`]: productJson,
    'templates/product.json': productJson,
    'templates/index.json': productJson,
    'LEEME-INSTALACION.txt': [
      `TEMA SHOPIFY OS 2.0 — ${productoNombre}`,
      '========================================',
      '',
      'INSTALACIÓN COMO TEMA COMPLETO:',
      '1. En tu admin de Shopify ve a Tienda online > Temas.',
      '2. Haz clic en "Agregar tema" > "Subir archivo ZIP".',
      '3. Selecciona este archivo ZIP y espera unos segundos.',
      '4. Haz clic en "Personalizar" para revisar los textos o reemplazar imágenes si lo deseas.',
      '5. Las imágenes ya están incluidas dentro de assets/ y se muestran automáticamente.',
      '',
      `Plantilla de producto dedicada: templates/product.${slugProducto}.json`,
      `Secciones incluidas: ${listos.length}`,
    ].join('\n'),
  }

  if (!headerClonado) archivos['sections/clon-header.liquid'] = CLON_HEADER_LIQUID
  if (!footerClonado) archivos['sections/clon-footer.liquid'] = CLON_FOOTER_LIQUID
  if (agregarSticky) {
    archivos['sections/clon-sticky-bar.liquid'] = construirLiquidStickyMovil({
      productoNombre,
      productoPrecio: productoPrecio ?? detectarPrecioDesdeSecciones(listos),
      sistemaVisual: sv,
    })
  }

  for (const s of listos) {
    archivos[`sections/${s.filename}`] = normalizarStyleTagsLiquid(s.liquid)
  }
  return archivos
}

/** Devuelve el paquete modular para instalar parte por parte en un tema existente (Dawn, Shrine, etc.). */
export function ensamblarPaqueteModular(args: EntradaEnsamblado): Record<string, string> {
  const { productoNombre, productoPrecio, slugProducto, sistemaVisual: sv, secciones, incluirStickyBar = false } = args
  const listos = secciones.filter((s) => s.estado === 'listo' && s.liquid.trim())
  const agregarSticky = Boolean(incluirStickyBar && !yaTieneBarraFija(listos))

  const seccionesTemplate: SeccionCodigo[] = agregarSticky
    ? [
        ...listos,
        {
          id: 'sticky-bar',
          handleLiquid: 'clon-sticky-bar',
          filename: 'clon-sticky-bar.liquid',
          nombre: 'Barra fija móvil de compra',
          tipo: 'custom',
          estado: 'listo',
          liquid: construirLiquidStickyMovil({
            productoNombre,
            productoPrecio: productoPrecio ?? detectarPrecioDesdeSecciones(listos),
            sistemaVisual: sv,
          }),
          previewHtml: '',
          schemaJson: null,
          advertencias: [],
          error: null,
        },
      ]
    : listos

  const archivos: Record<string, string> = {
    'assets/clon-base.css': buildBaseCss(sv),
    [`templates/product.${slugProducto}.json`]: buildProductTemplateJson(seccionesTemplate),
    'INSTRUCCIONES-TEMA-EXISTENTE.md': [
      `# Instalar secciones de "${productoNombre}" en tu tema actual`,
      '',
      'Todas las secciones tienen CSS encapsulado bajo `#shopify-section-{{ section.id }}` para no alterar el resto de tu tienda.',
      '',
      '## Pasos',
      '1. En Shopify Admin ve a **Tienda online > Temas > (…) > Editar código**.',
      '2. Sube todos los archivos de `assets/` (imágenes `.webp`, íconos `.svg` y `clon-base.css`) dentro de la carpeta **Assets** de tu tema.',
      '3. Crea cada archivo de `sections/` dentro de **Sections** con el mismo nombre y pega su contenido.',
      `4. (Opcional) Crea \`templates/product.${slugProducto}.json\` en **Templates** y asígnalo a tu producto en el admin.`,
      '5. Abre **Personalizar**, elige tu producto y agrega o ajusta cada sección visualmente.',
      '',
      '## Secciones incluidas',
      ...seccionesTemplate.map((s) => `- \`sections/${s.filename}\` — ${s.nombre}`),
    ].join('\n'),
  }

  for (const s of listos) {
    archivos[`sections/${s.filename}`] = normalizarStyleTagsLiquid(s.liquid)
  }
  if (agregarSticky) {
    archivos['sections/clon-sticky-bar.liquid'] = seccionesTemplate[seccionesTemplate.length - 1].liquid
  }
  return archivos
}

/**
 * Genera HTML5 completo para el iframe sandboxed renderizando cada `.liquid` de forma
 * determinista (paridad real con Shopify) y resolviendo `{{ASSET:<id>}}` en modo legacy.
 */
export function ensamblarPreviewHtml(args: {
  productoNombre: string
  productoPrecio?: number
  sistemaVisual: SistemaVisual
  secciones: SeccionCodigo[]
  assets: AssetGenerado[]
  incluirStickyBar?: boolean
}): string {
  const { productoNombre, productoPrecio, sistemaVisual: sv, secciones, assets, incluirStickyBar = false } = args
  const assetSrc = new Map<string, string>()
  for (const a of assets) {
    if (a.estado !== 'listo') continue
    if (a.tipo === 'imagen' && a.url) {
      assetSrc.set(a.id, a.url)
    } else if (a.tipo === 'svg' && a.svgCodigo) {
      const b64 = Buffer.from(a.svgCodigo, 'utf-8').toString('base64')
      assetSrc.set(a.id, `data:image/svg+xml;base64,${b64}`)
    }
  }

  const precioResuelto = productoPrecio ?? detectarPrecioDesdeSecciones(secciones)

  const cuerpo = secciones
    .filter((s) => s.estado === 'listo' && (s.liquid.trim() || s.previewHtml.trim()))
    .map((s) => {
      const base = s.liquid.trim()
        ? renderizarLiquidParaPreview(s.liquid, {
            seccionId: s.id,
            productoNombre,
            productoPrecio: precioResuelto,
            sistemaVisual: sv,
            assets,
          })
        : s.previewHtml
      return base.replace(/\{\{ASSET:([^}]+)\}\}/g, (_, id: string) => assetSrc.get(id.trim()) ?? '')
    })
    .join('\n')

  const stickyHtml =
    incluirStickyBar && !yaTieneBarraFija(secciones)
      ? renderizarLiquidParaPreview(
          construirLiquidStickyMovil({
            productoNombre,
            productoPrecio: precioResuelto,
            sistemaVisual: sv,
          }),
          {
            seccionId: 'clon-sticky-bar',
            productoNombre,
            productoPrecio: precioResuelto,
            sistemaVisual: sv,
            assets,
          },
        )
      : ''

  const fonts = googleFontsHref(sv)
  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Preview — ${escaparHtml(productoNombre)}</title>
  ${fonts ? `<link href="${fonts}" rel="stylesheet">` : ''}
  <style>${buildBaseCss(sv)}</style>
</head>
<body>
${cuerpo}
${stickyHtml}
</body>
</html>`
}
