// Capturador real con Playwright para el Clonador de Product Page (2026-12-19, Fase 1).
//
// Vive EXCLUSIVAMENTE en `apps/worker` (Vercel no incluye Playwright).
// Por cada URL pública:
//   1. Valida URL + DNS público (anti-SSRF; bloquea IPs privadas, CGNAT/Tailscale y metadatos cloud).
//   2. Abre Chromium headless en móvil (390×844 @ 2x) y desktop (1440×900 @ 1x), interceptando
//      requests con `context.route` para bloquear direcciones internas y recursos pesados.
//   3. Cierra popups/overlays invasivos, hace scroll progresivo para cargar `lazy` images y saca
//      franjas verticales reales (JPEG).
//   4. Extrae producto detectado, tokens de diseño computados, secciones visibles e inventario de
//      assets (imágenes y SVGs inline limpios), descargando copias de las imágenes clave con
//      `traer()` (misma protección SSRF que el lector de tienda).
import dns from 'node:dns/promises'
import net from 'node:net'
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright'
import {
  CapturaPaginaSchema,
  validarUrlPublicaBasica,
  type AssetRol,
  type CapturaAsset,
  type CapturaDesignTokens,
  type CapturaPagina,
  type CapturaSeccionDom,
  type CapturaSeccionPistas,
} from '@ph/shared'
import { ipPrivada, traer, urlPermitida } from '@ph/shared/tienda'

const MOBILE_VIEWPORT = { width: 390, height: 844 }
const DESKTOP_VIEWPORT = { width: 1440, height: 900 }
const MAX_FRANJAS_MOBILE = 6
const MAX_SECCIONES = 16
const MAX_IMAGENES_INVENTARIO = 28
const MAX_SVGS_INVENTARIO = 16
const MAX_ASSETS_DESCARGAR = 16
const MAX_BYTES_ASSET = 6_000_000
const MIN_BYTES_ASSET = 4_000
const MIN_LADO_IMAGEN = 36
const MAX_SVG_BYTES = 8_192

const TIPOS_IMAGEN: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

export interface RawTokensDom {
  fondo?: string | null
  superficie?: string | null
  texto?: string | null
  textoSuave?: string | null
  acento?: string | null
  ctaFondo?: string | null
  ctaTexto?: string | null
  fuenteTitulos?: string | null
  fuenteCuerpo?: string | null
  radioControles?: string | null
  radioTarjetas?: string | null
}

export interface RawAssetDom {
  url: string
  tipo: 'imagen' | 'svg'
  svgCodigo?: string | null
  alt?: string | null
  seccionIndice?: number | null
  ancho: number
  alto: number
  y: number
}

export interface CapturaScreenshotBuffer {
  vista: 'mobile' | 'desktop'
  indice: number
  ancho: number
  alto: number
  scrollY: number
  buffer: Buffer
  mimeType: 'image/jpeg'
}

export interface CapturaAssetDescargado {
  assetId: string
  buffer: Buffer
  mimeType: string
  ext: string
}

export interface ResultadoCaptura {
  captura: CapturaPagina
  screenshots: CapturaScreenshotBuffer[]
  assetsDescargados: CapturaAssetDescargado[]
}

// ─── Helpers puros (exportados para unit tests sin browser) ──────────────────

const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0').toUpperCase()

/** Convierte colores CSS (`rgb`, `rgba`, `#abc`, `#aabbcc`) a `#RRGGBB`. Descarta transparent/alpha 0. */
export function rgbAHex(color: string | null | undefined): string | null {
  if (!color) return null
  const c = color.trim().toLowerCase()
  if (!c || c === 'transparent' || c === 'none' || c === 'inherit' || c === 'initial') return null

  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(c)
  if (hex) {
    const raw = hex[1]
    if (raw.length === 3) {
      return `#${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}`.toUpperCase()
    }
    if (raw.length === 8 && raw.slice(6, 8) === '00') return null
    return `#${raw.slice(0, 6)}`.toUpperCase()
  }

  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(c)
  if (!rgb) return null
  if (rgb[4] !== undefined) {
    const alpha = rgb[4].endsWith('%') ? parseFloat(rgb[4]) / 100 : parseFloat(rgb[4])
    if (!Number.isFinite(alpha) || alpha <= 0.05) return null
  }
  return `#${hex2(Number(rgb[1]))}${hex2(Number(rgb[2]))}${hex2(Number(rgb[3]))}`
}

/** Determina si un color `#RRGGBB` es oscuro usando luminancia relativa. */
export function esColorOscuro(hex: string): boolean {
  const norm = rgbAHex(hex)
  if (!norm) return false
  const r = parseInt(norm.slice(1, 3), 16) / 255
  const g = parseInt(norm.slice(3, 5), 16) / 255
  const b = parseInt(norm.slice(5, 7), 16) / 255
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return l < 0.45
}

/** Etiqueta legible de relación de aspecto a partir de dimensiones reales. */
export function ratioAproximado(ancho: number, alto: number): string {
  if (!ancho || !alto || ancho <= 0 || alto <= 0) return '1:1'
  const r = ancho / alto
  const candidatos: [string, number][] = [
    ['9:16', 9 / 16],
    ['2:3', 2 / 3],
    ['3:4', 3 / 4],
    ['4:5', 4 / 5],
    ['1:1', 1],
    ['5:4', 5 / 4],
    ['4:3', 4 / 3],
    ['3:2', 3 / 2],
    ['16:9', 16 / 9],
    ['21:9', 21 / 9],
  ]
  let mejor = candidatos[0]
  let dist = Math.abs(r - mejor[1])
  for (const c of candidatos.slice(1)) {
    const d = Math.abs(r - c[1])
    if (d < dist) {
      mejor = c
      dist = d
    }
  }
  return mejor[0]
}

/** Calcula los offsets `scrollY` para capturar franjas verticales sin solapes innecesarios. */
export function dividirFranjasVerticales(altoTotal: number, altoViewport: number, maxFranjas = MAX_FRANJAS_MOBILE): number[] {
  const total = Math.max(0, Math.round(altoTotal))
  const vp = Math.max(1, Math.round(altoViewport))
  const max = Math.max(1, Math.round(maxFranjas))
  if (total <= vp || max === 1) return [0]

  const ultimo = total - vp
  const needed = Math.ceil(total / vp)
  const count = Math.min(max, needed)
  if (count <= 1) return [0]

  const out: number[] = []
  for (let i = 0; i < count; i++) {
    const y = i === count - 1 ? ultimo : Math.round((ultimo * i) / (count - 1))
    if (out.length === 0 || out[out.length - 1] !== y) out.push(y)
  }
  return out
}

function limpiarFuente(raw: string | null | undefined, fallback: string): string {
  if (!raw) return fallback
  const primera = raw.split(',')[0]?.trim().replace(/^["']|["']$/g, '') ?? ''
  return primera || fallback
}

function limpiarRadio(raw: string | null | undefined, fallback: string): string {
  if (!raw) return fallback
  const limpio = raw.trim()
  return /^\d+(?:\.\d+)?(?:px|rem|em|%)$/.test(limpio) ? limpio : fallback
}

/** Normaliza estilos computados a `CapturaDesignTokens` con defaults coherentes. */
export function normalizarTokensDom(raw: RawTokensDom): CapturaDesignTokens {
  const fondo = rgbAHex(raw.fondo) ?? '#FFFFFF'
  const oscuro = esColorOscuro(fondo)
  const superficie = rgbAHex(raw.superficie) ?? (oscuro ? '#1F1F23' : '#F6F6F7')
  const texto = rgbAHex(raw.texto) ?? (oscuro ? '#F5F5F7' : '#141414')
  const textoSuave = rgbAHex(raw.textoSuave) ?? (oscuro ? '#B0B0B8' : '#5E5E66')
  const ctaFondo = rgbAHex(raw.ctaFondo) ?? '#111111'
  const ctaTexto = rgbAHex(raw.ctaTexto) ?? (esColorOscuro(ctaFondo) ? '#FFFFFF' : '#111111')
  const acento = rgbAHex(raw.acento) ?? ctaFondo

  return {
    fondo,
    superficie,
    texto,
    textoSuave,
    acento,
    ctaFondo,
    ctaTexto,
    fuenteTitulos: limpiarFuente(raw.fuenteTitulos, 'Inter'),
    fuenteCuerpo: limpiarFuente(raw.fuenteCuerpo, 'Inter'),
    radioControles: limpiarRadio(raw.radioControles, '8px'),
    radioTarjetas: limpiarRadio(raw.radioTarjetas, '12px'),
    esOscuro: oscuro,
  }
}

export function clasificarRolAsset(input: {
  ancho: number
  alto: number
  seccionIndice: number | null
  alt: string
  esSvg: boolean
  y: number
  pistasSeccion?: CapturaSeccionPistas
}): AssetRol {
  const alt = input.alt.toLowerCase()
  const maxLado = Math.max(input.ancho, input.alto)
  const ratio = input.alto > 0 ? input.ancho / input.alto : 1

  if (input.esSvg) {
    if (/trust|seal|badge|garant|shield|star|pago|check|segur|env[ií]o/.test(alt)) return 'badge'
    return 'icono'
  }
  if (/badge|seal|garant|sello|payment|pago|visa|mastercard|mcafee|ssl|trust/.test(alt) || (maxLado <= 140 && /logo|icon|star/.test(alt))) {
    return 'badge'
  }
  if (/antes|despu[eé]s|before|after/.test(alt)) return 'antes_despues'
  if (/compar|versus|\bvs\b|tabla/.test(alt) || input.pistasSeccion?.tieneTablaComparativa) return 'comparativa'
  if (/testimoni|review|rese[ñn]a|cliente|avatar|foto.*client/.test(alt) || input.pistasSeccion?.tieneTestimonios) return 'testimonio'
  if (/benefic|ventaja|feature|razon|por qu[eé]/.test(alt)) return 'beneficio'
  if (input.y < 760 && input.ancho >= 280 && input.alto >= 220) {
    return input.pistasSeccion?.tieneAgregarCarrito ? 'galeria_producto' : 'hero'
  }
  if (input.pistasSeccion?.tieneAgregarCarrito && input.ancho >= 220) return 'galeria_producto'
  if (ratio >= 1.9 && input.ancho >= 600) return 'banner'
  if (maxLado < 120) return 'icono'
  if (input.seccionIndice === 0 && input.ancho >= 250) return 'hero'
  return 'general'
}

function normalizarClaveUrl(url: string): string {
  try {
    const u = new URL(url)
    u.hash = ''
    u.searchParams.delete('width')
    u.searchParams.delete('height')
    u.searchParams.delete('v')
    return u.toString()
  } catch {
    return url.trim()
  }
}

/** Deduplica, filtra píxeles/placeholders y clasifica imágenes y SVGs extraídos del DOM. */
export function filtrarYClasificarAssets(
  rawAssets: RawAssetDom[],
  secciones: CapturaSeccionDom[],
): Omit<CapturaAsset, 'urlCopia'>[] {
  const porIndice = new Map(secciones.map((s) => [s.indice, s]))
  const vistos = new Set<string>()
  const imgs: Omit<CapturaAsset, 'urlCopia'>[] = []
  const svgs: Omit<CapturaAsset, 'urlCopia'>[] = []

  for (const item of rawAssets) {
    if (item.tipo === 'svg') {
      const code = (item.svgCodigo ?? '').trim()
      if (!code || !code.startsWith('<svg') || code.length > MAX_SVG_BYTES) continue
      if (item.ancho < 16 || item.alto < 16) continue
      const key = `svg:${code.replace(/\s+/g, ' ').slice(0, 260)}`
      if (vistos.has(key)) continue
      vistos.add(key)
      if (svgs.length >= MAX_SVGS_INVENTARIO) continue
      const sec = item.seccionIndice !== null && item.seccionIndice !== undefined ? porIndice.get(item.seccionIndice) : undefined
      svgs.push({
        id: `svg-${String(svgs.length + 1).padStart(2, '0')}`,
        urlOrigen: '',
        tipo: 'svg',
        svgCodigo: code,
        alt: (item.alt ?? '').trim().slice(0, 140),
        seccionIndice: item.seccionIndice ?? null,
        ancho: Math.round(item.ancho),
        alto: Math.round(item.alto),
        ratio: ratioAproximado(item.ancho, item.alto),
        rol: clasificarRolAsset({
          ancho: item.ancho,
          alto: item.alto,
          seccionIndice: item.seccionIndice ?? null,
          alt: item.alt ?? '',
          esSvg: true,
          y: item.y,
          pistasSeccion: sec?.pistas,
        }),
      })
      continue
    }

    const rawUrl = item.url.trim()
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) continue
    if (/\.gif(\?|$)/i.test(rawUrl) && item.ancho <= 60) continue
    if (/(?:pixel|tracking|analytics|spacer|blank|placeholder|1x1|facebook\.com\/tr|google-analytics)/i.test(rawUrl)) continue
    if (item.ancho < MIN_LADO_IMAGEN || item.alto < MIN_LADO_IMAGEN) continue

    const key = normalizarClaveUrl(rawUrl)
    if (vistos.has(key)) continue
    vistos.add(key)
    if (imgs.length >= MAX_IMAGENES_INVENTARIO) continue

    const sec = item.seccionIndice !== null && item.seccionIndice !== undefined ? porIndice.get(item.seccionIndice) : undefined
    imgs.push({
      id: `img-${String(imgs.length + 1).padStart(2, '0')}`,
      urlOrigen: rawUrl,
      tipo: 'imagen',
      svgCodigo: null,
      alt: (item.alt ?? '').trim().slice(0, 140),
      seccionIndice: item.seccionIndice ?? null,
      ancho: Math.round(item.ancho),
      alto: Math.round(item.alto),
      ratio: ratioAproximado(item.ancho, item.alto),
      rol: clasificarRolAsset({
        ancho: item.ancho,
        alto: item.alto,
        seccionIndice: item.seccionIndice ?? null,
        alt: item.alt ?? '',
        esSvg: false,
        y: item.y,
        pistasSeccion: sec?.pistas,
      }),
    })
  }

  return [...imgs, ...svgs]
}

// ─── Seguridad SSRF ──────────────────────────────────────────────────────────

/** Comprueba sintaxis, protocolo, puerto y que TODAS las IPs resueltas por DNS sean públicas. */
export async function verificarHostPublico(rawUrl: string): Promise<URL> {
  const basica = validarUrlPublicaBasica(rawUrl)
  if (!basica.ok) throw new Error(basica.error)

  const u = new URL(basica.url)
  if (!urlPermitida(u)) {
    throw new Error('Ese enlace apunta a una dirección no permitida. Pega una página pública de producto.')
  }
  const host = u.hostname.replace(/^\[|\]$/g, '')
  if (net.isIP(host)) {
    if (ipPrivada(host)) throw new Error('Ese enlace apunta a una IP privada o reservada.')
    return u
  }

  const dirs = await dns.lookup(host, { all: true })
  if (!dirs.length) throw new Error('No pudimos resolver el dominio de esa página. Revisa que el enlace esté bien escrito.')
  if (dirs.some((d) => ipPrivada(d.address))) {
    throw new Error('Ese enlace resuelve a una dirección interna no permitida.')
  }
  return u
}

async function protegerContexto(context: BrowserContext): Promise<void> {
  await context.route('**/*', (route) => {
    const req = route.request()
    const tipo = req.resourceType()
    if (tipo === 'media' || tipo === 'websocket' || tipo === 'eventsource') {
      return route.abort()
    }
    const raw = req.url()
    if (raw.startsWith('data:') || raw.startsWith('blob:')) return route.continue()
    try {
      const u = new URL(raw)
      if (!urlPermitida(u)) return route.abort()
      return route.continue()
    } catch {
      return route.abort()
    }
  })
}

async function limpiarPopups(page: Page): Promise<void> {
  await page.evaluate(() => {
    const clickables = Array.from(
      document.querySelectorAll<HTMLElement>(
        'button[aria-label*="close" i], button[aria-label*="cerrar" i], [data-testid*="close" i], .needsclick[aria-label*="close" i], #onetrust-accept-btn-handler, button[id*="cookie" i]',
      ),
    )
    for (const el of clickables.slice(0, 8)) {
      const r = el.getBoundingClientRect()
      if (r.width > 0 && r.height > 0 && r.width < 220 && r.height < 80) {
        try {
          el.click()
        } catch {
          /* ignorar */
        }
      }
    }

    const vh = window.innerHeight || 800
    const vw = window.innerWidth || 390
    const todos = Array.from(document.querySelectorAll<HTMLElement>('body *'))
    for (const el of todos) {
      const cs = window.getComputedStyle(el)
      if (cs.position !== 'fixed' && cs.position !== 'sticky') continue
      const z = parseInt(cs.zIndex || '0', 10)
      if (!Number.isFinite(z) || z < 20) continue
      const r = el.getBoundingClientRect()
      const areaRatio = (r.width * r.height) / Math.max(1, vw * vh)
      const texto = (el.innerText || '').toLowerCase()
      const esOverlayGrande = areaRatio > 0.45 && r.height > vh * 0.45
      const esBannerCookie =
        r.height < vh * 0.4 &&
        /(cookie|privacidad|privacy|consent|suscr[ií]b|newsletter|descuento|off your first|spin to win)/i.test(texto) &&
        !/(agregar al carrito|añadir al carrito|add to cart|comprar ahora|buy now)/i.test(texto)
      if (esOverlayGrande || esBannerCookie) {
        el.style.setProperty('display', 'none', 'important')
        el.style.setProperty('visibility', 'hidden', 'important')
      }
    }
    document.documentElement.style.setProperty('overflow', 'auto', 'important')
    document.body.style.setProperty('overflow', 'auto', 'important')
  })
}

async function scrollProgresivo(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const paso = 650
    const maxPasos = 12
    const delay = (ms: number) => new Promise((r) => setTimeout(r, ms))
    let y = 0
    for (let i = 0; i < maxPasos; i++) {
      y += paso
      window.scrollTo(0, y)
      await delay(220)
      if (y + window.innerHeight >= document.documentElement.scrollHeight) break
    }
    window.scrollTo(0, 0)
    await delay(250)
  })
}

async function esperarImagenesVisibles(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const imgs = Array.from(document.querySelectorAll('img')).slice(0, 32)
    await Promise.race([
      Promise.all(
        imgs.map((img) => {
          if (img.complete) return Promise.resolve()
          return new Promise<void>((resolve) => {
            img.addEventListener('load', () => resolve(), { once: true })
            img.addEventListener('error', () => resolve(), { once: true })
          })
        }),
      ),
      new Promise((resolve) => setTimeout(resolve, 3500)),
    ])
  })
}

interface ExtraidoMovil {
  altoMovil: number
  titulo: string
  descripcion: string
  precioTexto: string
  moneda: string
  esShopify: boolean
  tokensRaw: RawTokensDom
  secciones: CapturaSeccionDom[]
  rawAssets: RawAssetDom[]
}

async function extraerDomMovil(page: Page): Promise<ExtraidoMovil> {
  return page.evaluate(() => {
    const norm = (s: string | null | undefined) => (s || '').replace(/\s+/g, ' ').trim()
    const trunc = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s)

    const bodyStyle = window.getComputedStyle(document.body)
    const htmlStyle = window.getComputedStyle(document.documentElement)
    const fondo =
      bodyStyle.backgroundColor && bodyStyle.backgroundColor !== 'rgba(0, 0, 0, 0)'
        ? bodyStyle.backgroundColor
        : htmlStyle.backgroundColor

    const h1 = document.querySelector('h1')
    const h2 = document.querySelector('h2')
    const hStyle = h1 ? window.getComputedStyle(h1) : h2 ? window.getComputedStyle(h2) : bodyStyle

    const botones = Array.from(document.querySelectorAll<HTMLElement>('button, a[role="button"], input[type="submit"], form[action*="/cart"] button'))
    const esAddToCart = (t: string) =>
      /(agregar|añadir|add to cart|comprar|buy now|pedir|lo quiero|order now)/i.test(t)
    let ctaEl: HTMLElement | null = null
    for (const b of botones) {
      const r = b.getBoundingClientRect()
      if (r.width < 120 || r.height < 32) continue
      const t = norm(b.innerText || b.getAttribute('value'))
      if (esAddToCart(t)) {
        ctaEl = b
        break
      }
    }
    if (!ctaEl) {
      ctaEl = botones.find((b) => {
        const r = b.getBoundingClientRect()
        return r.width >= 120 && r.height >= 36
      }) || null
    }
    const ctaStyle = ctaEl ? window.getComputedStyle(ctaEl) : null

    const card = Array.from(document.querySelectorAll<HTMLElement>('article, [class*="card"], [class*="review"], [class*="testimonial"]')).find((el) => {
      const cs = window.getComputedStyle(el)
      return cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)'
    })
    const cardStyle = card ? window.getComputedStyle(card) : null

    const precioEl =
      document.querySelector<HTMLElement>('[class*="price" i], [data-price], [itemprop="price"]') ||
      Array.from(document.querySelectorAll<HTMLElement>('span, p, div')).find((el) =>
        el.children.length === 0 && /(?:S\/\.?|US\$|\$|€|MXN|COP)\s?\d+[\d.,]*/i.test(el.textContent || ''),
      ) ||
      null
    const precioTexto = norm(precioEl?.textContent).slice(0, 48)
    const monedaMatch = precioTexto.match(/(S\/\.?|USD|US\$|PEN|MXN|COP|CLP|EUR|€|\$)/i)

    const w = window as unknown as { Shopify?: { currency?: { active?: string } } }
    const esShopify = Boolean(w.Shopify) || document.querySelector('[id^="shopify-section-"]') !== null
    const metaDesc = document.querySelector('meta[name="description"]')?.getAttribute('content') || ''
    const ogTitle = document.querySelector('meta[property="og:title"]')?.getAttribute('content') || ''
    const titulo = trunc(norm(h1?.textContent || ogTitle || document.title), 160)
    const descripcion = trunc(norm(metaDesc), 400)

    // Secciones visibles top-to-bottom
    const shopifySecs = Array.from(document.querySelectorAll<HTMLElement>('[id^="shopify-section-"]')).filter((el) => {
      const id = el.id.toLowerCase()
      if (/announcement|header|footer|popup|cart-drawer|cookie/.test(id)) return false
      const r = el.getBoundingClientRect()
      return r.height >= 40 && r.width >= 200
    })

    let candidatos: HTMLElement[] = shopifySecs
    if (candidatos.length < 2) {
      const root = document.querySelector<HTMLElement>('main, [role="main"]') || document.body
      const hijos = Array.from(root.children).filter((el): el is HTMLElement => {
        if (!(el instanceof HTMLElement)) return false
        const tag = el.tagName.toLowerCase()
        if (['script', 'style', 'noscript', 'header', 'footer', 'nav'].includes(tag)) return false
        const r = el.getBoundingClientRect()
        return r.height >= 40 && r.width >= 200
      })
      if (hijos.length === 1 && hijos[0].children.length >= 2) {
        candidatos = Array.from(hijos[0].children).filter((el): el is HTMLElement => {
          if (!(el instanceof HTMLElement)) return false
          const r = el.getBoundingClientRect()
          return r.height >= 40 && r.width >= 200
        })
      } else {
        candidatos = hijos
      }
    }

    const secRefs: { el: HTMLElement; indice: number; top: number; bottom: number }[] = []
    const secciones: CapturaSeccionDom[] = []
    const scrollOffset = window.scrollY || 0

    for (const el of candidatos.slice(0, 16)) {
      const r = el.getBoundingClientRect()
      const top = Math.max(0, Math.round(r.top + scrollOffset))
      const alto = Math.round(r.height)
      const indice = secciones.length
      secRefs.push({ el, indice, top, bottom: top + alto })

      const heading = el.querySelector('h1, h2, h3, h4')
      const tituloSec = trunc(norm(heading?.textContent), 140)
      const textos = Array.from(el.querySelectorAll('h1, h2, h3, h4, p, li, summary, blockquote'))
        .map((n) => trunc(norm(n.textContent), 220))
        .filter((t, i, arr) => t.length >= 3 && arr.indexOf(t) === i)
        .slice(0, 14)
      const ctas = Array.from(el.querySelectorAll<HTMLElement>('button, a'))
        .map((n) => trunc(norm(n.innerText || n.getAttribute('value')), 60))
        .filter((t, i, arr) => t.length >= 2 && t.length <= 60 && arr.indexOf(t) === i)
        .slice(0, 5)
      const fullText = norm(el.innerText).toLowerCase()
      const cs = window.getComputedStyle(el)

      secciones.push({
        indice,
        idDom: trunc(el.id || '', 80),
        tag: el.tagName.toLowerCase(),
        y: top,
        alto,
        titulo: tituloSec,
        textos,
        ctas,
        pistas: {
          tienePrecio: /(?:s\/\.?|us\$|\$|€|mxn|cop)\s?\d+/.test(fullText),
          tieneAgregarCarrito: /(agregar al carrito|añadir al carrito|add to cart|comprar ahora|buy now|pedir ahora|lo quiero)/.test(fullText),
          tieneVariantes: el.querySelector('select, input[type="radio"], [class*="swatch" i], [class*="variant" i]') !== null,
          tieneAcordeon: el.querySelector('details, summary, [class*="accordion" i], [class*="faq" i]') !== null,
          tieneTestimonios: /(testimoni|reseña|review|opini[oó]n|calificaci[oó]n|estrellas|verified buyer)/.test(fullText),
          tieneTablaComparativa: el.querySelector('table') !== null || /\bvs\b|comparativ|otros productos|marca tradicional/.test(fullText),
          esBarraFija: cs.position === 'fixed' || cs.position === 'sticky',
          cantidadImagenes: el.querySelectorAll('img').length,
        },
      })
    }

    const buscarSeccion = (el: Element): number | null => {
      for (const s of secRefs) {
        if (s.el.contains(el)) return s.indice
      }
      const r = el.getBoundingClientRect()
      const y = r.top + scrollOffset
      for (const s of secRefs) {
        if (y >= s.top - 20 && y <= s.bottom + 20) return s.indice
      }
      return null
    }

    const rawAssets: RawAssetDom[] = []
    for (const img of Array.from(document.querySelectorAll('img'))) {
      const src = img.currentSrc || img.getAttribute('src') || img.getAttribute('data-src') || ''
      if (!src) continue
      let urlAbs = src
      try {
        urlAbs = new URL(src, window.location.href).toString()
      } catch {
        continue
      }
      const r = img.getBoundingClientRect()
      const ancho = Math.max(img.naturalWidth || 0, Math.round(r.width))
      const alto = Math.max(img.naturalHeight || 0, Math.round(r.height))
      if (ancho < 24 || alto < 24) continue
      rawAssets.push({
        url: urlAbs,
        tipo: 'imagen',
        svgCodigo: null,
        alt: norm(img.getAttribute('alt')),
        seccionIndice: buscarSeccion(img),
        ancho,
        alto,
        y: Math.round(r.top + scrollOffset),
      })
    }

    for (const el of Array.from(document.querySelectorAll<HTMLElement>('[style*="background-image"]'))) {
      const bg = window.getComputedStyle(el).backgroundImage
      const match = /url\(["']?([^"')]+)["']?\)/.exec(bg || '')
      if (!match || !match[1]) continue
      let urlAbs = match[1]
      try {
        urlAbs = new URL(match[1], window.location.href).toString()
      } catch {
        continue
      }
      const r = el.getBoundingClientRect()
      if (r.width < 80 || r.height < 60) continue
      rawAssets.push({
        url: urlAbs,
        tipo: 'imagen',
        svgCodigo: null,
        alt: norm(el.getAttribute('aria-label')),
        seccionIndice: buscarSeccion(el),
        ancho: Math.round(r.width),
        alto: Math.round(r.height),
        y: Math.round(r.top + scrollOffset),
      })
    }

    for (const svg of Array.from(document.querySelectorAll('svg')).slice(0, 48)) {
      const r = svg.getBoundingClientRect()
      if (r.width < 16 || r.height < 16 || r.width > 240 || r.height > 240) continue
      const clone = svg.cloneNode(true) as SVGElement
      clone.removeAttribute('class')
      clone.removeAttribute('style')
      const code = clone.outerHTML
      if (!code || code.length > 8192) continue
      rawAssets.push({
        url: '',
        tipo: 'svg',
        svgCodigo: code,
        alt: norm(svg.getAttribute('aria-label') || svg.querySelector('title')?.textContent),
        seccionIndice: buscarSeccion(svg),
        ancho: Math.round(r.width),
        alto: Math.round(r.height),
        y: Math.round(r.top + scrollOffset),
      })
    }

    return {
      altoMovil: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight, window.innerHeight),
      titulo,
      descripcion,
      precioTexto,
      moneda: (w.Shopify?.currency?.active || monedaMatch?.[1] || '').toUpperCase().slice(0, 12),
      esShopify,
      tokensRaw: {
        fondo,
        superficie: cardStyle?.backgroundColor || null,
        texto: bodyStyle.color,
        textoSuave: null,
        acento: ctaStyle?.backgroundColor || null,
        ctaFondo: ctaStyle?.backgroundColor || null,
        ctaTexto: ctaStyle?.color || null,
        fuenteTitulos: hStyle.fontFamily,
        fuenteCuerpo: bodyStyle.fontFamily,
        radioControles: ctaStyle?.borderRadius || null,
        radioTarjetas: cardStyle?.borderRadius || null,
      },
      secciones,
      rawAssets,
    }
  })
}

async function detectarColumnasDesktop(page: Page): Promise<number> {
  return page.evaluate(() => {
    const candidatos = Array.from(document.querySelectorAll<HTMLElement>('[class*="product" i], [id^="shopify-section-"] > div, main section > div'))
    for (const el of candidatos.slice(0, 24)) {
      const r = el.getBoundingClientRect()
      if (r.top > 700 || r.width < 800 || r.height < 300) continue
      const cs = window.getComputedStyle(el)
      if (cs.display === 'grid') {
        const cols = cs.gridTemplateColumns.split(' ').filter((x) => parseFloat(x) > 120).length
        if (cols >= 2 && cols <= 3) return cols
      }
      if (cs.display === 'flex' && cs.flexDirection === 'row') {
        const hijos = Array.from(el.children).filter((c) => {
          const hr = c.getBoundingClientRect()
          return hr.width >= 260 && hr.height >= 200
        })
        if (hijos.length >= 2 && hijos.length <= 3) return hijos.length
      }
    }
    return 1
  })
}

async function descargarAssetsClave(
  assets: Omit<CapturaAsset, 'urlCopia'>[],
  onLog: (msg: string) => void,
): Promise<CapturaAssetDescargado[]> {
  const out: CapturaAssetDescargado[] = []
  const imagenes = assets.filter((a) => a.tipo === 'imagen' && a.urlOrigen)
  for (const asset of imagenes) {
    if (out.length >= MAX_ASSETS_DESCARGAR) break
    try {
      const r = await traer(asset.urlOrigen, {
        maxBytes: MAX_BYTES_ASSET,
        aceptar: (t) => Object.keys(TIPOS_IMAGEN).some((k) => t.startsWith(k)),
      })
      if (!r || r.cuerpo.byteLength < MIN_BYTES_ASSET) continue
      const mimeType = Object.keys(TIPOS_IMAGEN).find((k) => r.tipo.startsWith(k))
      if (!mimeType) continue
      out.push({ assetId: asset.id, buffer: r.cuerpo, mimeType, ext: TIPOS_IMAGEN[mimeType] })
    } catch (e) {
      onLog(`  ⚠ asset ${asset.id} omitido: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return out
}

// ─── Orquestador principal ───────────────────────────────────────────────────

export async function capturarProductPage(
  rawUrl: string,
  opts?: { onLog?: (msg: string) => void },
): Promise<ResultadoCaptura> {
  const onLog = opts?.onLog ?? (() => {})
  const urlValidada = await verificarHostPublico(rawUrl)
  onLog(`captura iniciada: ${urlValidada.toString()}`)

  let browser: Browser | null = null
  const screenshots: CapturaScreenshotBuffer[] = []

  try {
    browser = await chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    })

    // 1. Móvil (390×844 @ 2x)
    const mobileCtx = await browser.newContext({
      viewport: MOBILE_VIEWPORT,
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      locale: 'es-PE',
    })
    await protegerContexto(mobileCtx)
    const mobilePage = await mobileCtx.newPage()
    await mobilePage.goto(urlValidada.toString(), { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await mobilePage.waitForLoadState('networkidle', { timeout: 6_000 }).catch(() => {})

    // Comprobar que un redirect final no terminó en una dirección interna.
    const urlFinal = await verificarHostPublico(mobilePage.url())
    await limpiarPopups(mobilePage)
    await scrollProgresivo(mobilePage)
    await esperarImagenesVisibles(mobilePage)
    await limpiarPopups(mobilePage)

    const extraido = await extraerDomMovil(mobilePage)
    const franjas = dividirFranjasVerticales(extraido.altoMovil, MOBILE_VIEWPORT.height, MAX_FRANJAS_MOBILE)
    for (let i = 0; i < franjas.length; i++) {
      const y = franjas[i]
      await mobilePage.evaluate((pos) => window.scrollTo(0, pos), y)
      await mobilePage.waitForTimeout(180)
      const buffer = await mobilePage.screenshot({ type: 'jpeg', quality: 82 })
      screenshots.push({
        vista: 'mobile',
        indice: i,
        ancho: MOBILE_VIEWPORT.width * 2,
        alto: MOBILE_VIEWPORT.height * 2,
        scrollY: y,
        buffer,
        mimeType: 'image/jpeg',
      })
    }
    await mobileCtx.close()

    // 2. Desktop (1440×900 @ 1x)
    const desktopCtx = await browser.newContext({
      viewport: DESKTOP_VIEWPORT,
      deviceScaleFactor: 1,
      locale: 'es-PE',
    })
    await protegerContexto(desktopCtx)
    const desktopPage = await desktopCtx.newPage()
    await desktopPage.goto(urlFinal.toString(), { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await desktopPage.waitForLoadState('networkidle', { timeout: 6_000 }).catch(() => {})
    await limpiarPopups(desktopPage)
    await esperarImagenesVisibles(desktopPage)

    const layoutDesktopColumnas = await detectarColumnasDesktop(desktopPage)
    const altoDesktop = await desktopPage.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight))
    const desktopOffsets = altoDesktop > 1200 ? [0, Math.min(900, Math.max(0, altoDesktop - DESKTOP_VIEWPORT.height))] : [0]

    for (let i = 0; i < desktopOffsets.length; i++) {
      const y = desktopOffsets[i]
      await desktopPage.evaluate((pos) => window.scrollTo(0, pos), y)
      await desktopPage.waitForTimeout(180)
      const buffer = await desktopPage.screenshot({ type: 'jpeg', quality: 82 })
      screenshots.push({
        vista: 'desktop',
        indice: i,
        ancho: DESKTOP_VIEWPORT.width,
        alto: DESKTOP_VIEWPORT.height,
        scrollY: y,
        buffer,
        mimeType: 'image/jpeg',
      })
    }
    await desktopCtx.close()

    // 3. Inventario + copias seguras de assets clave
    const assetsClasificados = filtrarYClasificarAssets(extraido.rawAssets, extraido.secciones)
    onLog(`  DOM: ${extraido.secciones.length} secciones, ${assetsClasificados.length} assets, ${screenshots.length} screenshots`)
    const assetsDescargados = await descargarAssetsClave(assetsClasificados, onLog)
    onLog(`  descargados: ${assetsDescargados.length} assets`)

    const captura = CapturaPaginaSchema.parse({
      version: 1,
      urlFinal: urlFinal.toString(),
      dominio: urlFinal.hostname.toLowerCase().replace(/^www\./, ''),
      capturadaEn: new Date().toISOString(),
      altoMovil: extraido.altoMovil,
      producto: {
        titulo: extraido.titulo,
        descripcion: extraido.descripcion,
        precioTexto: extraido.precioTexto,
        moneda: extraido.moneda,
        esShopify: extraido.esShopify,
        layoutDesktopColumnas,
      },
      tokens: normalizarTokensDom(extraido.tokensRaw),
      screenshots: screenshots.map((s) => ({
        vista: s.vista,
        indice: s.indice,
        url: '',
        ancho: s.ancho,
        alto: s.alto,
        scrollY: s.scrollY,
      })),
      secciones: extraido.secciones,
      assets: assetsClasificados.map((a) => ({ ...a, urlCopia: null })),
    })

    return { captura, screenshots, assetsDescargados }
  } finally {
    if (browser) await browser.close().catch(() => {})
  }
}
