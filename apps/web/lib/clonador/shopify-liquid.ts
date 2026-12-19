// Generación multimodal y validación estática de secciones Shopify OS 2.0 `.liquid`
// (2026-12-19, V2.2: salida dividida { css, markup, schemaJson } para eliminar truncamientos,
// esqueleto DOM sanitizado, guardas anti-fuga de marca/producto/precio, anti-mezcla de paleta
// y whitelist estricta de `asset_url`).
import { z } from 'zod'
import type { CapturaDesignTokens, CapturaSeccionDom } from '@ph/shared'
import { structured } from '@/lib/ai-sdk'
import type { Ficha } from '@/lib/client/types'
import { recordGenQuota } from '@/lib/gen-quota'
import { fetchAsBuffer } from '@/lib/storage'
import {
  detectarColoresDeReferencia,
  detectarFugasTexto,
  sanitizarEsqueletoParaPrompt,
  type TerminosProhibidos,
} from './guardas'
import type { BlueprintAsset, BlueprintSeccion, EstiloPaleta, SeccionCodigo, SistemaVisual } from './schemas'
import { renderizarLiquidParaPreview } from './shopify-theme'

export const SeccionLiquidOut = z.object({
  css: z.string().describe('CSS puro SIN etiquetas <style> ni {% style %}, con cada selector prefijado por #shopify-section-{{ section.id }}, incluyendo @media (min-width: 768px) para desktop y reglas de visibilidad. Máximo 3500 caracteres.'),
  markup: z.string().describe('HTML/Liquid del cuerpo de la sección SIN <style>, SIN <script> largos y SIN {% schema %}. Máximo 4500 caracteres.'),
  schemaJson: z.string().describe('Objeto JSON válido para {% schema %} con name, settings (máx 10), blocks (máx 6) y presets. Máximo 3000 caracteres.'),
})

const SHOPIFY_SETTING_TYPES = new Set([
  'text', 'textarea', 'richtext', 'inline_richtext', 'number', 'range', 'select', 'radio',
  'checkbox', 'color', 'color_background', 'color_scheme', 'color_scheme_group',
  'font_picker', 'image_picker', 'video', 'video_url', 'url', 'html', 'liquid',
  'product', 'collection', 'article', 'blog', 'page', 'link_list', 'header', 'paragraph',
])

const ALLOWED_EXTERNAL_URL_RE = /^https?:\/\/(?:fonts\.googleapis\.com|fonts\.gstatic\.com|www\.w3\.org\/2000\/svg)/i

const escaparHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const escaparRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Ensambla un archivo `.liquid` válido a partir de `{ css, markup, schemaJson }`,
 * garantizando `<style>...</style>` y `{% schema %}...{% endschema %}` bien formados.
 */
export function ensamblarLiquidDesdePartes(partes: {
  css: string
  markup: string
  schemaJson: string
}): string {
  const cssLimpio = partes.css
    .replace(/^\s*(?:<style\b[^>]*>|\{%-?\s*style\s*-?%\})\s*/i, '')
    .replace(/\s*(?:<\/style>|\{%-?\s*endstyle\s*-?%\})\s*$/i, '')
    .trim()

  const markupLimpio = partes.markup
    .replace(/\{%-?\s*schema\s*-?%\}[\s\S]*?\{%-?\s*endschema\s*-?%\}/gi, '')
    .trim()

  const rawSchema = partes.schemaJson
    .replace(/^\s*\{%-?\s*schema\s*-?%\}\s*/i, '')
    .replace(/\s*\{%-?\s*endschema\s*-?%\}\s*$/i, '')
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim()

  let schemaFormateado = rawSchema
  try {
    const parsed = JSON.parse(rawSchema)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      schemaFormateado = JSON.stringify(parsed, null, 2)
    }
  } catch {
    /* dejar rawSchema para que el validador reporte el error exacto */
  }

  return `<style>\n${cssLimpio}\n</style>\n${markupLimpio}\n\n{% schema %}\n${schemaFormateado}\n{% endschema %}\n`
}

/** Extrae y parsea el bloque `{% schema %} ... {% endschema %}` de un archivo Liquid. */
export function extraerSchemaShopify(
  liquid: string,
): { ok: true; schema: Record<string, unknown> } | { ok: false; error: string } {
  const m = liquid.match(/\{%\s*schema\s*%\}([\s\S]*?)\{%\s*endschema\s*%\}/i)
  if (!m) return { ok: false, error: 'falta el bloque {% schema %}...{% endschema %}' }
  try {
    const parsed = JSON.parse(m[1].trim())
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: '{% schema %} debe ser un objeto JSON' }
    }
    return { ok: true, schema: parsed as Record<string, unknown> }
  } catch (e) {
    return { ok: false, error: `JSON inválido en {% schema %}: ${e instanceof Error ? e.message : String(e)}` }
  }
}

function contarTag(liquid: string, apertura: RegExp, cierre: RegExp): number {
  const a = liquid.match(apertura)?.length ?? 0
  const c = liquid.match(cierre)?.length ?? 0
  return a - c
}

export interface ContextoValidacionLiquid {
  seccion: BlueprintSeccion
  assetsSeccion: BlueprintAsset[]
  sourceDomain: string
  terminosProhibidos?: TerminosProhibidos
  estiloPaleta?: EstiloPaleta
  capturaTokens?: Pick<CapturaDesignTokens, 'acento' | 'ctaFondo'>
  sistemaVisual?: SistemaVisual
}

/** Valida invariantes de Shopify OS 2.0, visibilidad responsive, anti-fuga, paleta y assets. */
export function validarSeccionLiquid(
  liquid: string,
  ctx: ContextoValidacionLiquid,
): string | null {
  const problemas: string[] = []

  const sch = extraerSchemaShopify(liquid)
  if (!sch.ok) {
    problemas.push(sch.error)
  } else {
    const schema = sch.schema
    if (typeof schema.name !== 'string' || !schema.name.trim()) {
      problemas.push('schema.name debe ser un string no vacío')
    }
    const presets = schema.presets
    if (!Array.isArray(presets) || presets.length === 0 || typeof (presets[0] as { name?: unknown })?.name !== 'string') {
      problemas.push('schema.presets debe ser un array no vacío con al menos un preset con name')
    }
    if (Array.isArray(schema.settings)) {
      const ids = new Set<string>()
      for (const s of schema.settings) {
        if (!s || typeof s !== 'object') continue
        const obj = s as { type?: unknown; id?: unknown }
        if (typeof obj.type !== 'string' || !SHOPIFY_SETTING_TYPES.has(obj.type)) {
          problemas.push(`schema.settings: type inválido "${String(obj.type)}"`)
          continue
        }
        if (obj.type === 'header' || obj.type === 'paragraph') continue
        if (typeof obj.id !== 'string' || !obj.id.trim()) {
          problemas.push(`schema.settings: setting tipo "${obj.type}" sin id`)
        } else if (ids.has(obj.id)) {
          problemas.push(`schema.settings: id duplicado "${obj.id}"`)
        } else {
          ids.add(obj.id)
        }
      }
    }
  }

  // Balance de bloques Liquid y style
  if (contarTag(liquid, /\{%-?\s*if\b/g, /\{%-?\s*endif\s*-?%\}/g) !== 0) {
    problemas.push('etiquetas {% if %} / {% endif %} desbalanceadas')
  }
  if (contarTag(liquid, /\{%-?\s*for\b/g, /\{%-?\s*endfor\s*-?%\}/g) !== 0) {
    problemas.push('etiquetas {% for %} / {% endfor %} desbalanceadas')
  }
  if (contarTag(liquid, /\{%-?\s*form\b/g, /\{%-?\s*endform\s*-?%\}/g) !== 0) {
    problemas.push('etiquetas {% form %} / {% endform %} desbalanceadas')
  }
  if (contarTag(liquid, /\{%-?\s*style\s*-?%\}/gi, /\{%-?\s*endstyle\s*-?%\}/gi) !== 0) {
    problemas.push('etiquetas {% style %} / {% endstyle %} desbalanceadas (devuelve CSS puro sin etiquetas)')
  }
  if (contarTag(liquid, /<style\b/gi, /<\/style>/gi) !== 0) {
    problemas.push('etiquetas <style> / </style> desbalanceadas')
  }
  if (contarTag(liquid, /\{%-?\s*case\b/gi, /\{%-?\s*endcase\s*-?%\}/gi) !== 0) {
    problemas.push('etiquetas {% case %} / {% endcase %} desbalanceadas')
  }
  if (/\{%-?\s*default\s*-?%\}/i.test(liquid)) {
    problemas.push('en Shopify Liquid se usa {% else %} dentro de {% case %}, no {% default %}')
  }
  if (contarTag(liquid, /\{%-?\s*unless\b/gi, /\{%-?\s*endunless\s*-?%\}/gi) !== 0) {
    problemas.push('etiquetas {% unless %} / {% endunless %} desbalanceadas')
  }

  if (!/#shopify-section-\{\{\s*section\.id\s*\}\}/.test(liquid)) {
    problemas.push('CSS no encapsulado: usa #shopify-section-{{ section.id }} en todos los selectores')
  }

  // Visibilidad por dispositivo + maquetación desktop real
  if (ctx.seccion.visibilidad === 'solo_movil') {
    if (!/@media[^{]*min-width[^{]*\{[\s\S]*?display\s*:\s*none/i.test(liquid)) {
      problemas.push('visibilidad "solo_movil": falta @media (min-width: 768px) { ... display: none; } para ocultar esta sección en desktop')
    }
  } else if (ctx.seccion.visibilidad === 'solo_desktop') {
    if (!/@media[^{]*max-width[^{]*\{[\s\S]*?display\s*:\s*none/i.test(liquid)) {
      problemas.push('visibilidad "solo_desktop": falta @media (max-width: 767px) { ... display: none; } para ocultar esta sección en móvil')
    }
  } else if (ctx.seccion.tipo !== 'announcement_bar') {
    if (!/@media[^{]*min-width/i.test(liquid)) {
      problemas.push('maquetación desktop faltante: incluye al menos una regla @media (min-width: 768px) o 1024px con max-width/columnas propias para desktop')
    }
  }

  if (ctx.seccion.tipo === 'hero_buybox') {
    if (!/\{%-?\s*form\s+['"]product['"]/.test(liquid)) {
      problemas.push("hero_buybox debe incluir {% form 'product', product %} para funcionar con el carrito real de Shopify")
    }
    if (!/type\s*=\s*["']submit["']/i.test(liquid)) {
      problemas.push('hero_buybox debe incluir un botón submit para Agregar al carrito')
    }
  }

  // Anti-fuga de dominio, marca, producto y precio de referencia
  if (ctx.terminosProhibidos) {
    const fugas = detectarFugasTexto(liquid, ctx.terminosProhibidos)
    if (fugas.length) {
      problemas.push(`fuga de marca/producto/precio de referencia (${fugas.slice(0, 6).join(', ')}): elimina esas palabras y adapta 100 % al producto del usuario`)
    }
  } else {
    const dom = ctx.sourceDomain.trim().toLowerCase().replace(/^www\./, '')
    if (dom && dom.includes('.')) {
      const domRe = new RegExp(escaparRegex(dom), 'i')
      if (domRe.test(liquid)) {
        problemas.push(`fuga de dominio fuente "${dom}": elimínalo del código`)
      }
    }
  }

  // Anti-mezcla de paleta cuando el usuario pidió adaptar a su marca
  if (ctx.estiloPaleta === 'marca' && ctx.sistemaVisual && ctx.capturaTokens) {
    const colRef = detectarColoresDeReferencia(liquid, {
      estiloPaleta: ctx.estiloPaleta,
      acentoRef: ctx.capturaTokens.acento,
      ctaRef: ctx.capturaTokens.ctaFondo,
      sistemaVisual: ctx.sistemaVisual,
    })
    if (colRef.length) {
      problemas.push(
        `colores filtrados de la página de referencia (${colRef.slice(0, 5).join(', ')}); usa EXCLUSIVAMENTE la paleta del usuario (acento ${ctx.sistemaVisual.acento}, CTA ${ctx.sistemaVisual.ctaFondo}, fondo ${ctx.sistemaVisual.fondo}, superficie ${ctx.sistemaVisual.superficie}, texto ${ctx.sistemaVisual.texto})`,
      )
    }
  }

  const urls = liquid.match(/https?:\/\/[^\s"'<>)]+/gi) ?? []
  const externas = urls.filter((u) => !ALLOWED_EXTERNAL_URL_RE.test(u))
  if (externas.length) {
    problemas.push(`URLs externas prohibidas detectadas (${externas.slice(0, 3).join(', ')}); usa assets locales`)
  }

  // Whitelist estricta de `asset_url`: prohibido inventar archivos inexistentes
  const archivosPermitidos = new Set(['clon-base.css', ...ctx.assetsSeccion.filter((a) => a.activo).map((a) => a.archivo)])
  const refsAsset = [...liquid.matchAll(/['"]([^'"]+)['"]\s*\|\s*asset_url/gi)].map((m) => m[1].trim())
  const inventados = [...new Set(refsAsset.filter((f) => !archivosPermitidos.has(f)))]
  if (inventados.length) {
    problemas.push(`archivos asset_url inexistentes (${inventados.join(', ')}); usa SOLO los archivos de assetsActivos (${[...archivosPermitidos].filter((x) => x !== 'clon-base.css').join(', ') || 'ninguno'})`)
  }

  // Referencia obligatoria de assets de imagen activos
  for (const a of ctx.assetsSeccion) {
    if (!a.activo || a.tipo !== 'imagen') continue
    if (!liquid.includes(a.archivo)) {
      problemas.push(`liquid no referencia el asset empaquetado "${a.archivo}" (usa '{{ '${a.archivo}' | asset_url }}')`)
    }
  }

  return problemas.length ? `Corrige el código Liquid:\n- ${problemas.join('\n- ')}` : null
}

/** Generador determinista 100 % válido para Shopify OS 2.0 (usado como fallback seguro). */
export function construirLiquidFallback(args: {
  seccion: BlueprintSeccion
  assetsSeccion: BlueprintAsset[]
  sistemaVisual: SistemaVisual
  ficha: Pick<Ficha, 'nombre' | 'precio'>
}): { liquid: string; previewHtml: string; schemaJson: Record<string, unknown> } {
  const { seccion, assetsSeccion, sistemaVisual: sv, ficha } = args
  const activos = assetsSeccion.filter((a) => a.activo)
  const imgs = activos.filter((a) => a.tipo === 'imagen')
  const svgs = activos.filter((a) => a.tipo === 'svg')
  const precioFmt = `S/ ${Number(ficha.precio || 0).toFixed(2)}`

  const imgSettings = imgs.map((a, i) => ({
    type: 'image_picker',
    id: `imagen_${i + 1}`,
    label: a.descripcion.slice(0, 48) || `Imagen ${i + 1}`,
  }))

  const schemaJson: Record<string, unknown> = {
    name: seccion.nombre.slice(0, 48),
    settings: [
      { type: 'text', id: 'titulo', label: 'Título', default: seccion.titulo || ficha.nombre },
      { type: 'textarea', id: 'subtitulo', label: 'Subtítulo', default: seccion.subtitulo },
      ...(seccion.ctaTexto ? [{ type: 'text', id: 'cta_texto', label: 'Texto del botón', default: seccion.ctaTexto }] : []),
      { type: 'color', id: 'fondo', label: 'Fondo', default: sv.fondo },
      { type: 'color', id: 'superficie', label: 'Superficie', default: sv.superficie },
      { type: 'color', id: 'texto', label: 'Texto', default: sv.texto },
      { type: 'color', id: 'acento', label: 'Acento', default: sv.acento },
      { type: 'color', id: 'cta_fondo', label: 'Fondo CTA', default: sv.ctaFondo },
      { type: 'color', id: 'cta_texto_color', label: 'Texto CTA', default: sv.ctaTexto },
      ...imgSettings,
    ],
    presets: [{ name: seccion.nombre.slice(0, 48) }],
  }

  const renderImgLiquid = (a: BlueprintAsset, i: number) =>
    `{% if section.settings.imagen_${i + 1} != blank %}` +
    `<img src="{{ section.settings.imagen_${i + 1} | image_url: width: 1200 }}" alt="${escaparHtml(a.descripcion)}" loading="lazy" class="clon-img">` +
    `{% else %}` +
    `<img src="{{ '${a.archivo}' | asset_url }}" alt="${escaparHtml(a.descripcion)}" loading="lazy" class="clon-img">` +
    `{% endif %}`

  const visCss =
    seccion.visibilidad === 'solo_movil'
      ? `@media (min-width: 768px) { #shopify-section-{{ section.id }} .clon-root { display: none !important; } }`
      : seccion.visibilidad === 'solo_desktop'
        ? `@media (max-width: 767px) { #shopify-section-{{ section.id }} .clon-root { display: none !important; } }`
        : `@media (min-width: 768px) { #shopify-section-{{ section.id }} .clon-sec { padding: 56px 28px; } }`

  const cssLiquid = [
    `#shopify-section-{{ section.id }} .clon-root { background: var(--clon-bg, ${sv.fondo}); color: var(--clon-t, ${sv.texto}); font-family: '${sv.fuenteCuerpo}', sans-serif; }`,
    `#shopify-section-{{ section.id }} .clon-sec { padding: 36px 20px; }`,
    `#shopify-section-{{ section.id }} .clon-inner { max-width: 1120px; margin: 0 auto; }`,
    `#shopify-section-{{ section.id }} .clon-h { font-family: '${sv.fuenteTitulos}', sans-serif; font-size: clamp(1.5rem, 3.2vw, 2.5rem); line-height: 1.15; margin: 0 0 12px; font-weight: 700; }`,
    `#shopify-section-{{ section.id }} .clon-sub { font-size: 1rem; line-height: 1.55; margin: 0 0 24px; color: ${sv.textoSuave}; }`,
    `#shopify-section-{{ section.id }} .clon-grid { display: grid; gap: 20px; grid-template-columns: 1fr; }`,
    `@media (min-width: 768px) { #shopify-section-{{ section.id }} .clon-grid { grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); } }`,
    `#shopify-section-{{ section.id }} .clon-card { background: var(--clon-surf, ${sv.superficie}); border-radius: ${sv.radioTarjetas}; padding: 20px; border: 1px solid rgba(128,128,128,0.18); }`,
    `#shopify-section-{{ section.id }} .clon-card h3 { font-family: '${sv.fuenteTitulos}', sans-serif; margin: 0 0 8px; font-size: 1.05rem; }`,
    `#shopify-section-{{ section.id }} .clon-card p { margin: 0; font-size: 0.94rem; line-height: 1.5; color: ${sv.textoSuave}; }`,
    `#shopify-section-{{ section.id }} .clon-img { width: 100%; height: auto; display: block; border-radius: ${sv.radioTarjetas}; object-fit: cover; }`,
    `#shopify-section-{{ section.id }} .clon-svg { width: 32px; height: 32px; display: inline-block; margin-bottom: 10px; }`,
    `#shopify-section-{{ section.id }} .clon-btn { display: inline-flex; align-items: center; justify-content: center; width: 100%; padding: 14px 22px; border: 0; border-radius: ${sv.radioControles}; background: var(--clon-cta-bg, ${sv.ctaFondo}); color: var(--clon-cta-fg, ${sv.ctaTexto}); font-weight: 700; font-size: 1rem; cursor: pointer; text-decoration: none; }`,
    `#shopify-section-{{ section.id }} .clon-select { width: 100%; padding: 12px; border-radius: ${sv.radioControles}; border: 1px solid rgba(128,128,128,0.3); margin-bottom: 12px; background: var(--clon-surf, ${sv.superficie}); color: inherit; }`,
    `#shopify-section-{{ section.id }} .clon-price { font-size: 1.5rem; font-weight: 800; color: var(--clon-acc, ${sv.acento}); margin: 8px 0 16px; }`,
    `#shopify-section-{{ section.id }} .clon-hero { display: grid; gap: 28px; grid-template-columns: 1fr; align-items: start; }`,
    `@media (min-width: 820px) { #shopify-section-{{ section.id }} .clon-hero { grid-template-columns: 1.05fr 0.95fr; gap: 40px; } }`,
    `#shopify-section-{{ section.id }} .clon-faq details { background: var(--clon-surf, ${sv.superficie}); border-radius: ${sv.radioTarjetas}; padding: 16px 20px; margin-bottom: 10px; border: 1px solid rgba(128,128,128,0.18); }`,
    `#shopify-section-{{ section.id }} .clon-faq summary { font-weight: 700; cursor: pointer; }`,
    `#shopify-section-{{ section.id }} .clon-bar { padding: 10px 16px; text-align: center; font-weight: 700; font-size: 0.88rem; background: var(--clon-cta-bg, ${sv.ctaFondo}); color: var(--clon-cta-fg, ${sv.ctaTexto}); }`,
    `#shopify-section-{{ section.id }} .clon-header { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 20px; border-bottom: 1px solid rgba(128,128,128,0.18); }`,
    `#shopify-section-{{ section.id }} .clon-nav { display: none; gap: 20px; font-size: 0.92rem; font-weight: 600; }`,
    `@media (min-width: 768px) { #shopify-section-{{ section.id }} .clon-nav { display: flex; } }`,
    `#shopify-section-{{ section.id }} .clon-footer { border-top: 1px solid rgba(128,128,128,0.18); padding: 48px 24px 32px; font-size: 0.9rem; color: ${sv.textoSuave}; background: var(--clon-surf, ${sv.superficie}); }`,
    `#shopify-section-{{ section.id }} .clon-ft-grid { display: grid; gap: 28px; grid-template-columns: 1fr; }`,
    `@media (min-width: 768px) { #shopify-section-{{ section.id }} .clon-ft-grid { grid-template-columns: 1.4fr repeat(2, 1fr) 1.2fr; } }`,
    `#shopify-section-{{ section.id }} .clon-ft-input { width: 100%; padding: 11px 14px; border-radius: ${sv.radioControles}; border: 1px solid rgba(128,128,128,0.3); background: var(--clon-bg, ${sv.fondo}); color: var(--clon-t, ${sv.texto}); margin-bottom: 10px; }`,
    `#shopify-section-{{ section.id }} .clon-thumbs { display: grid; grid-template-columns: repeat(auto-fit, minmax(72px, 1fr)); gap: 8px; margin-top: 10px; }`,
    visCss,
  ].join('\n  ')

  const renderBloquesLiquid = () => {
    if (seccion.tipo === 'faq') {
      return `<div class="clon-faq">${seccion.bloques
        .map(
          (b) =>
            `<details><summary>${escaparHtml(b.titulo)}</summary><p style="margin:10px 0 0;color:${sv.textoSuave}">${escaparHtml(b.texto)}</p></details>`,
        )
        .join('')}</div>`
    }
    return `<div class="clon-grid">${seccion.bloques
      .map((b, i) => {
        const icono = svgs[i] ? `<img class="clon-svg" src="{{ '${svgs[i].archivo}' | asset_url }}" alt="">` : ''
        const det = b.detalle ? `<p style="font-size:0.8rem;font-weight:700;color:var(--clon-acc, ${sv.acento});margin-top:8px">${escaparHtml(b.detalle)}</p>` : ''
        return `<div class="clon-card">${icono}<h3>${escaparHtml(b.titulo)}</h3><p>${escaparHtml(b.texto)}</p>${det}</div>`
      })
      .join('')}</div>`
  }

  let bodyLiquid = ''
  if (seccion.tipo === 'announcement_bar') {
    bodyLiquid = `<div class="clon-bar">{{ section.settings.titulo }}</div>`
  } else if (seccion.tipo === 'header') {
    const links = seccion.bloques.slice(0, 5)
      .map((b) => `<a href="#" style="color:inherit;text-decoration:none;">${escaparHtml(b.titulo)}</a>`)
      .join('')
    bodyLiquid = `<header class="clon-inner clon-header">
      <a href="{{ routes.root_url }}" style="font-family:'${sv.fuenteTitulos}',sans-serif;font-weight:800;font-size:1.1rem;color:inherit;text-decoration:none;">{{ section.settings.titulo }}</a>
      ${links ? `<nav class="clon-nav">${links}</nav>` : ''}
      <a href="{{ routes.cart_url }}" style="font-weight:700;font-size:0.9rem;color:inherit;text-decoration:none;">Carrito ({{ cart.item_count }})</a>
    </header>`
  } else if (seccion.tipo === 'footer') {
    const cols = seccion.bloques.slice(0, 2)
      .map((b) => `<div><h3 style="margin:0 0 10px;font-size:0.95rem;color:var(--clon-t, ${sv.texto})">${escaparHtml(b.titulo)}</h3><p style="margin:0;line-height:1.65">${escaparHtml(b.texto)}</p></div>`)
      .join('')
    bodyLiquid = `<footer class="clon-footer"><div class="clon-inner">
      <div class="clon-ft-grid">
        <div>
          <h3 style="font-family:'${sv.fuenteTitulos}',sans-serif;margin:0 0 10px;font-size:1.25rem;color:var(--clon-t, ${sv.texto})">{{ section.settings.titulo }}</h3>
          <p style="margin:0;line-height:1.55">{{ section.settings.subtitulo }}</p>
        </div>
        ${cols}
        <div>
          <h3 style="margin:0 0 10px;font-size:0.95rem;color:var(--clon-t, ${sv.texto})">Novedades y ofertas</h3>
          <input type="email" class="clon-ft-input" placeholder="Tu correo electrónico" aria-label="Tu correo electrónico">
          <button type="button" class="clon-btn">Suscribirme</button>
        </div>
      </div>
      <div style="margin-top:32px;padding-top:20px;border-top:1px solid rgba(128,128,128,0.18);text-align:center;font-size:0.82rem;">© {{ 'now' | date: '%Y' }} {{ shop.name }}. Todos los derechos reservados.</div>
    </div></footer>`
  } else if (seccion.tipo === 'hero_buybox') {
    const mainImgL = imgs[0] ? renderImgLiquid(imgs[0], 0) : ''
    const thumbsL = imgs.length > 1 ? `<div class="clon-thumbs">${imgs.slice(1).map((a, i) => renderImgLiquid(a, i + 1)).join('')}</div>` : ''
    const bulletsHtml = seccion.bloques.length
      ? `<ul style="margin:0 0 20px;padding-left:18px;line-height:1.7">${seccion.bloques.map((b) => `<li><strong>${escaparHtml(b.titulo)}</strong>${b.texto ? `: ${escaparHtml(b.texto)}` : ''}</li>`).join('')}</ul>`
      : ''
    const ctaText = seccion.ctaTexto || 'Agregar al carrito'
    bodyLiquid = `<div class="clon-sec"><div class="clon-inner clon-hero">
      <div>${mainImgL}${thumbsL}</div>
      <div>
        <h1 class="clon-h">{{ section.settings.titulo }}</h1>
        {% if section.settings.subtitulo != blank %}<p class="clon-sub">{{ section.settings.subtitulo }}</p>{% endif %}
        <div class="clon-price">{% if product %}{{ product.price | money }}{% else %}${escaparHtml(precioFmt)}{% endif %}</div>
        ${bulletsHtml}
        {% form 'product', product %}
          {% if product and product.variants.size > 1 %}
            <select name="id" class="clon-select">
              {% for variant in product.variants %}
                <option value="{{ variant.id }}" {% unless variant.available %}disabled{% endunless %}>{{ variant.title }} — {{ variant.price | money }}</option>
              {% endfor %}
            </select>
          {% elsif product %}
            <input type="hidden" name="id" value="{{ product.selected_or_first_available_variant.id }}">
          {% endif %}
          <button type="submit" name="add" class="clon-btn">{{ section.settings.cta_texto | default: '${escaparHtml(ctaText)}' }}</button>
        {% endform %}
      </div>
    </div></div>`
  } else {
    const imgsL = imgs.length ? `<div class="clon-grid" style="margin-bottom:24px">${imgs.map((a, i) => renderImgLiquid(a, i)).join('')}</div>` : ''
    const ctaL = seccion.ctaTexto ? `<div style="margin-top:24px;max-width:340px"><a href="#shopify-section-{{ section.id }}" class="clon-btn">{{ section.settings.cta_texto }}</a></div>` : ''
    bodyLiquid = `<div class="clon-sec"><div class="clon-inner">
      <h2 class="clon-h">{{ section.settings.titulo }}</h2>
      {% if section.settings.subtitulo != blank %}<p class="clon-sub">{{ section.settings.subtitulo }}</p>{% endif %}
      ${imgsL}
      ${renderBloquesLiquid()}
      ${ctaL}
    </div></div>`
  }

  const varsStyle = `--clon-bg:{{ section.settings.fondo }};--clon-surf:{{ section.settings.superficie }};--clon-t:{{ section.settings.texto }};--clon-acc:{{ section.settings.acento }};--clon-cta-bg:{{ section.settings.cta_fondo }};--clon-cta-fg:{{ section.settings.cta_texto_color }};`
  const liquid = `<style>\n  ${cssLiquid}\n</style>\n<div id="shopify-section-{{ section.id }}" class="clon-root" style="${varsStyle}">\n${bodyLiquid}\n</div>\n\n{% schema %}\n${JSON.stringify(schemaJson, null, 2)}\n{% endschema %}\n`
  const previewHtml = renderizarLiquidParaPreview(liquid, {
    seccionId: seccion.id,
    productoNombre: ficha.nombre,
    productoPrecio: ficha.precio,
    sistemaVisual: sv,
    assets: [],
  })

  return { liquid, previewHtml, schemaJson }
}

export async function generarSeccionLiquid(args: {
  sessionId: string
  userId: string
  seccion: BlueprintSeccion
  assetsSeccion: BlueprintAsset[]
  sistemaVisual: SistemaVisual
  ficha: Ficha
  sourceDomain: string
  capturaSecciones?: CapturaSeccionDom[]
  estiloPaleta?: EstiloPaleta
  capturaTokens?: CapturaDesignTokens
  terminosProhibidos?: TerminosProhibidos
}): Promise<SeccionCodigo> {
  const {
    sessionId,
    userId,
    seccion,
    assetsSeccion,
    sistemaVisual,
    ficha,
    sourceDomain,
    capturaSecciones = [],
    estiloPaleta = 'marca',
    capturaTokens,
    terminosProhibidos,
  } = args
  const activos = assetsSeccion.filter((a) => a.activo)
  const imgs = activos.filter((a) => a.tipo === 'imagen')
  const filename = `${seccion.handleLiquid}.liquid`

  const system = [
    'Eres un desarrollador senior de Shopify Online Store 2.0 (Liquid, CSS responsive fiel al diseño, accesibilidad y conversión).',
    'Te entregamos las CAPTURAS REALES (móvil y/o desktop) y el esqueleto DOM sanitizado de la sección de referencia.',
    'Replica su LAYOUT, ritmo, cards, badges, proporciones y jerarquía visual, adaptado 100 % al producto, copy y paleta del usuario.',
    '',
    'PROHIBIDO COPIAR TEXTO, MARCA O PRECIOS DE LAS CAPTURAS:',
    '- Las capturas son SOLO guía de diseño/layout. Todo texto visible, nombre de logo en el header, beneficios y precios (S/ ' + Number(ficha.precio || 0).toFixed(2) + ') salen EXCLUSIVAMENTE de `seccion` y `producto`.',
    '',
    'PALETA ESTRICTA (`sistemaVisual`):',
    estiloPaleta === 'marca'
      ? `- Usa EXCLUSIVAMENTE la paleta del usuario: fondo ${sistemaVisual.fondo}, superficie ${sistemaVisual.superficie}, texto ${sistemaVisual.texto}, textoSuave ${sistemaVisual.textoSuave}, acento ${sistemaVisual.acento}, ctaFondo ${sistemaVisual.ctaFondo}, ctaTexto ${sistemaVisual.ctaTexto} (y neutros blancos/grises/oscuros). PROHIBIDO copiar colores de acento o botón de las capturas.`
      : '- Mantén la paleta indicada en `sistemaVisual` con buen contraste.',
    '',
    'SOLO ASSETS LISTADOS:',
    '- Usa `asset_url` ÚNICAMENTE para los archivos exactos en `assetsActivos`. Si `assetsActivos` está vacío, NO inventes nombres de archivo ni `<img>` rotos.',
    '',
    'CONCISO Y COMPLETO (DEVUELVE `css`, `markup` y `schemaJson` POR SEPARADO):',
    '1. `css`: CSS puro SIN `<style>` ni `{% style %}`, con cada selector prefijado por `#shopify-section-{{ section.id }}`. Incluye `@media (min-width: 768px)` con `max-width`/columnas desktop reales.',
    '   - Si `visibilidad === "solo_movil"`, añade `@media (min-width: 768px) { #shopify-section-{{ section.id }} .clon-root { display: none !important; } }`.',
    '   - Si `visibilidad === "solo_desktop"`, añade `@media (max-width: 767px) { #shopify-section-{{ section.id }} .clon-root { display: none !important; } }`.',
    '2. `markup`: HTML/Liquid del cuerpo SIN `<style>`, SIN `{% schema %}` y SIN `<script>` largos. Usa `class="clon-root"` en el contenedor raíz. En `{% case %}`, usa `{% else %}` (NUNCA `{% default %}`).',
    '   - Cada imagen activa usa `{% if section.settings.imagen_X != blank %}{{ section.settings.imagen_X | image_url: width: 1200 }}{% else %}{{ \'<archivo>\' | asset_url }}{% endif %}`.',
    '   - Si `tipo === "hero_buybox"`, incluye `{% form \'product\', product %}` con botón `type="submit"`.',
    '3. `schemaJson`: JSON válido puro con `name`, `settings` (máx 10, defaults reales del usuario), `blocks` (máx 6) y `presets` con al menos 1 elemento.',
    '4. PROHIBIDO URLs externas (salvo Google Fonts).',
  ].join('\n')

  const content: ({ type: 'text'; text: string } | { type: 'file'; data: Buffer; mediaType: string })[] = []

  const shotsM = capturaSecciones.map((c) => c.screenshotMovilUrl).filter((u): u is string => !!u).slice(0, 2)
  const shotsD = capturaSecciones.map((c) => c.screenshotDesktopUrl).filter((u): u is string => !!u).slice(0, 2)

  for (const url of shotsM) {
    try {
      const buf = await fetchAsBuffer(url)
      content.push({ type: 'text', text: 'Captura MÓVIL (390px) — SOLO referencia de LAYOUT (no copies su texto, marca ni colores):' })
      content.push({ type: 'file', data: buf.buffer, mediaType: buf.mimeType })
    } catch (e) {
      console.warn(`[clonador/liquid] shot móvil ${seccion.id} omitido:`, e instanceof Error ? e.message : e)
    }
  }
  for (const url of shotsD) {
    try {
      const buf = await fetchAsBuffer(url)
      content.push({ type: 'text', text: 'Captura DESKTOP (1440px) — SOLO referencia de LAYOUT y columnas (no copies su texto, marca ni colores):' })
      content.push({ type: 'file', data: buf.buffer, mediaType: buf.mimeType })
    } catch (e) {
      console.warn(`[clonador/liquid] shot desktop ${seccion.id} omitido:`, e instanceof Error ? e.message : e)
    }
  }

  const referenciaVisual = capturaSecciones.slice(0, 2).map((c) => ({
    indice: c.indice,
    zona: c.zona ?? 'main',
    visibleMovil: c.visibleMovil ?? true,
    visibleDesktop: c.visibleDesktop ?? true,
    estilosMovil: c.estilosMovil ?? null,
    estilosDesktop: c.estilosDesktop ?? null,
    htmlEsqueleto: sanitizarEsqueletoParaPrompt(
      (c.htmlEsqueleto ?? '').slice(0, 4200),
      terminosProhibidos?.marca ?? [sourceDomain],
    ),
  }))

  content.push({
    type: 'text',
    text: JSON.stringify(
      {
        seccion,
        visibilidad: seccion.visibilidad,
        referenciaVisual,
        assetsActivos: activos.map((a) => ({
          id: a.id,
          archivo: a.archivo,
          tipo: a.tipo,
          rol: a.rol,
          descripcion: a.descripcion,
          aspectRatio: a.aspectRatio,
        })),
        sistemaVisual,
        producto: { nombre: ficha.nombre, precioSoles: ficha.precio, confianza: ficha.confianza },
        notaImagenes: imgs.length
          ? `Referencia EXACTAMENTE y SOLO: ${imgs.map((a) => `'${a.archivo}' | asset_url`).join(', ')}`
          : 'Esta sección NO tiene imágenes rasterizadas; NO uses asset_url para imágenes.',
      },
      null,
      2,
    ),
  })

  const valCtx: ContextoValidacionLiquid = {
    seccion,
    assetsSeccion: activos,
    sourceDomain,
    terminosProhibidos,
    estiloPaleta,
    capturaTokens,
    sistemaVisual,
  }

  let liquid = ''
  let previewHtml = ''
  let schemaJson: Record<string, unknown> | null = null
  const advertencias: string[] = []

  try {
    const { output } = await structured({
      name: `clonador_liquid_${seccion.id}`,
      schema: SeccionLiquidOut,
      system,
      content,
      intentos: 2,
      maxRetries: 0,
      timeoutMs: 90_000,
      validate: (o) => validarSeccionLiquid(ensamblarLiquidDesdePartes(o), valCtx),
    })

    const assembled = ensamblarLiquidDesdePartes(output)
    const error = validarSeccionLiquid(assembled, valCtx)
    const sch = extraerSchemaShopify(assembled)

    if (!error && sch.ok) {
      liquid = assembled
      previewHtml = renderizarLiquidParaPreview(liquid, {
        seccionId: seccion.id,
        productoNombre: ficha.nombre,
        productoPrecio: ficha.precio,
        sistemaVisual,
        assets: [],
      })
      schemaJson = sch.schema
    } else {
      console.warn(`[clonador/liquid] sección ${seccion.id} cayó a fallback:`, error ?? (sch.ok ? '' : sch.error))
      const fb = construirLiquidFallback({ seccion, assetsSeccion: activos, sistemaVisual, ficha })
      liquid = fb.liquid
      previewHtml = fb.previewHtml
      schemaJson = fb.schemaJson
      advertencias.push('Se aplicó la plantilla estructurada de respaldo para garantizar fidelidad y compatibilidad con Shopify OS 2.0.')
    }
  } catch (e) {
    console.warn(`[clonador/liquid] sección ${seccion.id} falló, usando fallback:`, e instanceof Error ? e.message : e)
    const fb = construirLiquidFallback({ seccion, assetsSeccion: activos, sistemaVisual, ficha })
    liquid = fb.liquid
    previewHtml = fb.previewHtml
    schemaJson = fb.schemaJson
    advertencias.push('Se generó con la plantilla estructurada de respaldo tras un error temporal del modelo.')
  }

  await recordGenQuota(sessionId, 'clonador-liquid', userId)
  return {
    id: seccion.id,
    handleLiquid: seccion.handleLiquid,
    filename,
    nombre: seccion.nombre,
    tipo: seccion.tipo,
    estado: 'listo',
    liquid,
    previewHtml,
    schemaJson,
    advertencias,
    error: null,
  }
}
