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
  type CapturaSeccionEstilos,
  type CapturaSeccionPistas,
} from '@ph/shared'
import { ipPrivada, traer, urlPermitida } from '@ph/shared/tienda'

const MOBILE_VIEWPORT = { width: 390, height: 844 }
const DESKTOP_VIEWPORT = { width: 1440, height: 900 }
const MAX_FRANJAS_MOBILE = 4
const MAX_SECCIONES = 20
const MAX_ALTO_LOCATOR_SHOT = 1800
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

export interface CapturaSeccionScreenshotBuffer {
  seccionIndice: number
  vista: 'mobile' | 'desktop'
  buffer: Buffer
  mimeType: 'image/jpeg'
}

export interface RawSeccionDesktop {
  dIdx: number
  idDom: string
  zona: 'header' | 'main' | 'footer'
  tag: string
  titulo: string
  y: number
  alto: number
  ancho: number
  visibleDesktop: boolean
  estilosDesktop: CapturaSeccionEstilos
  esBarraFija: boolean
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
  seccionScreenshots: CapturaSeccionScreenshotBuffer[]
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

const normMatch = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * Empareja secciones capturadas en móvil con sus equivalentes en desktop para determinar
 * visibilidad real por dispositivo (`visibleDesktop`) y estilos desktop por sección.
 */
export function emparejarSeccionesDesktop(
  movil: CapturaSeccionDom[],
  desktop: RawSeccionDesktop[],
): {
  seccionesEmparejadas: CapturaSeccionDom[]
  mapaDesktopIdx: Map<number, number>
} {
  const usados = new Set<number>()
  const mapaDesktopIdx = new Map<number, number>()

  const elegirDesktop = (m: CapturaSeccionDom): RawSeccionDesktop | null => {
    const idM = m.idDom.trim()
    if (idM) {
      const porId = desktop.find((d) => !usados.has(d.dIdx) && d.idDom.trim() === idM)
      if (porId) return porId
    }
    const zonaM = m.zona ?? 'main'
    const titM = normMatch(m.titulo)
    if (titM.length >= 3) {
      const porTitulo = desktop.find(
        (d) => !usados.has(d.dIdx) && d.zona === zonaM && normMatch(d.titulo) === titM,
      )
      if (porTitulo) return porTitulo
    }
    if (zonaM === 'header' || zonaM === 'footer') {
      const delMismoZona = desktop.filter((d) => !usados.has(d.dIdx) && d.zona === zonaM && d.visibleDesktop)
      if (delMismoZona.length === 1) return delMismoZona[0]
      if (delMismoZona.length > 1 && m.pistas.esBarraFija) {
        const fija = delMismoZona.find((d) => d.esBarraFija)
        if (fija) return fija
      }
      if (delMismoZona.length > 0 && !m.pistas.esBarraFija) {
        const noFija = delMismoZona.find((d) => !d.esBarraFija && d.tag === m.tag)
        if (noFija) return noFija
      }
    }
    return null
  }

  const seccionesEmparejadas = movil.map((m) => {
    const match = elegirDesktop(m)
    if (!match) {
      return {
        ...m,
        visibleMovil: m.visibleMovil ?? true,
        visibleDesktop: false,
        screenshotMovilUrl: m.screenshotMovilUrl ?? null,
        screenshotDesktopUrl: m.screenshotDesktopUrl ?? null,
      }
    }
    usados.add(match.dIdx)
    const visible = Boolean(match.visibleDesktop && match.alto >= 16)
    if (visible) mapaDesktopIdx.set(m.indice, match.dIdx)
    return {
      ...m,
      visibleMovil: m.visibleMovil ?? true,
      visibleDesktop: visible,
      estilosDesktop: match.estilosDesktop,
      screenshotMovilUrl: m.screenshotMovilUrl ?? null,
      screenshotDesktopUrl: m.screenshotDesktopUrl ?? null,
    }
  })

  return { seccionesEmparejadas, mapaDesktopIdx }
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

// Scripts JS puros (strings) para `page.evaluate(...)`: evita que `tsx`/esbuild
// inyecte `__name(...)` dentro de funciones evaluadas en el contexto de Chromium.
export const SCRIPT_LIMPIAR_POPUPS = `(() => {
  var clickables = Array.from(
    document.querySelectorAll(
      'button[aria-label*="close" i], button[aria-label*="cerrar" i], [data-testid*="close" i], .needsclick[aria-label*="close" i], #onetrust-accept-btn-handler, button[id*="cookie" i]'
    )
  );
  for (var i = 0; i < Math.min(8, clickables.length); i++) {
    var el = clickables[i];
    var r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && r.width < 220 && r.height < 80) {
      try { el.click(); } catch (e) {}
    }
  }

  var vh = window.innerHeight || 800;
  var vw = window.innerWidth || 390;
  var todos = Array.from(document.querySelectorAll('body *'));
  for (var j = 0; j < todos.length; j++) {
    var node = todos[j];
    var cs = window.getComputedStyle(node);
    if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
    var z = parseInt(cs.zIndex || '0', 10);
    if (!Number.isFinite(z) || z < 20) continue;
    var nr = node.getBoundingClientRect();
    var areaRatio = (nr.width * nr.height) / Math.max(1, vw * vh);
    var texto = (node.innerText || '').toLowerCase();
    var esOverlayGrande = areaRatio > 0.45 && nr.height > vh * 0.45;
    var esBannerCookie =
      nr.height < vh * 0.4 &&
      /(cookie|privacidad|privacy|consent|suscr[ií]b|newsletter|descuento|off your first|spin to win)/i.test(texto) &&
      !/(agregar al carrito|añadir al carrito|add to cart|comprar ahora|buy now)/i.test(texto);
    if (esOverlayGrande || esBannerCookie) {
      node.style.setProperty('display', 'none', 'important');
      node.style.setProperty('visibility', 'hidden', 'important');
    }
  }
  document.documentElement.style.setProperty('overflow', 'auto', 'important');
  document.body.style.setProperty('overflow', 'auto', 'important');
})()`

export const SCRIPT_SCROLL_PROGRESIVO = `(async () => {
  var paso = 650;
  var maxPasos = 12;
  var y = 0;
  for (var i = 0; i < maxPasos; i++) {
    y += paso;
    window.scrollTo(0, y);
    await new Promise(function (r) { setTimeout(r, 220); });
    if (y + window.innerHeight >= document.documentElement.scrollHeight) break;
  }
  window.scrollTo(0, 0);
  await new Promise(function (r) { setTimeout(r, 250); });
})()`

export const SCRIPT_ESPERAR_IMAGENES = `(async () => {
  var imgs = Array.from(document.querySelectorAll('img')).slice(0, 32);
  await Promise.race([
    Promise.all(
      imgs.map(function (img) {
        if (img.complete) return Promise.resolve();
        return new Promise(function (resolve) {
          img.addEventListener('load', function () { resolve(); }, { once: true });
          img.addEventListener('error', function () { resolve(); }, { once: true });
        });
      })
    ),
    new Promise(function (resolve) { setTimeout(resolve, 3500); }),
  ]);
})()`

export const SCRIPT_EXTRAER_DOM_MOVIL = `(() => {
  function norm(s) { return (s || '').replace(/\\s+/g, ' ').trim(); }
  function trunc(s, n) { return s.length > n ? s.slice(0, n) : s; }
  function esAddToCart(t) { return /(agregar|añadir|add to cart|comprar|buy now|pedir|lo quiero|order now)/i.test(t); }
  function estaOculto(el, cs, r) {
    if (!cs || cs.display === 'none' || cs.visibility === 'hidden') return true;
    if (parseFloat(cs.opacity || '1') <= 0.02) return true;
    if (r.height < 20 || r.width < 120) return true;
    return false;
  }
  function hexColor(c) {
    if (!c || c === 'transparent' || c === 'rgba(0, 0, 0, 0)') return null;
    return c;
  }
  function contarColumnas(el) {
    var nodos = [el];
    var kids = el.children || [];
    for (var i = 0; i < Math.min(4, kids.length); i++) {
      nodos.push(kids[i]);
      var gk = kids[i].children || [];
      for (var j = 0; j < Math.min(2, gk.length); j++) nodos.push(gk[j]);
    }
    var maxCols = 1;
    for (var k = 0; k < nodos.length; k++) {
      var n = nodos[k];
      if (!(n instanceof HTMLElement)) continue;
      var cs = window.getComputedStyle(n);
      if (cs.display === 'grid' && cs.gridTemplateColumns && cs.gridTemplateColumns !== 'none') {
        var cols = cs.gridTemplateColumns.split(' ').filter(function (x) { return parseFloat(x) > 40; }).length;
        if (cols > maxCols && cols <= 6) maxCols = cols;
      } else if ((cs.display === 'flex' || cs.display === 'inline-flex') && cs.flexDirection.indexOf('row') === 0) {
        var nr = n.getBoundingClientRect();
        var vis = Array.from(n.children).filter(function (c) {
          var cr = c.getBoundingClientRect();
          return cr.width >= 48 && cr.height >= 24 && Math.abs(cr.top - nr.top) < 120;
        }).length;
        if (vis > maxCols && vis <= 6) maxCols = vis;
      }
    }
    return maxCols;
  }
  function maxWidthContenedor(el, cs) {
    if (cs.maxWidth && cs.maxWidth !== 'none') return cs.maxWidth;
    var inner = el.querySelector(':scope > div, :scope > section, :scope > nav, :scope > .page-width, :scope > [class*="container" i], :scope > [class*="wrapper" i]');
    if (inner) {
      var ics = window.getComputedStyle(inner);
      if (ics.maxWidth && ics.maxWidth !== 'none') return ics.maxWidth;
    }
    return 'none';
  }
  function extraerEstilos(el) {
    var cs = window.getComputedStyle(el);
    var r = el.getBoundingClientRect();
    var fondo = hexColor(cs.backgroundColor);
    if (!fondo) {
      var firstChild = el.firstElementChild;
      if (firstChild) fondo = hexColor(window.getComputedStyle(firstChild).backgroundColor);
    }
    var inner = el.querySelector(':scope > div, :scope > section, :scope > [class*="container" i]');
    var pad = cs.paddingTop + ' ' + cs.paddingRight + ' ' + cs.paddingBottom + ' ' + cs.paddingLeft;
    if (pad === '0px 0px 0px 0px' && inner) {
      var ics = window.getComputedStyle(inner);
      pad = ics.paddingTop + ' ' + ics.paddingRight + ' ' + ics.paddingBottom + ' ' + ics.paddingLeft;
    }
    return {
      fondo: fondo,
      texto: hexColor(cs.color),
      padding: trunc(pad, 64),
      maxWidth: trunc(maxWidthContenedor(el, cs), 32),
      display: trunc(cs.display || 'block', 24),
      columnas: contarColumnas(el),
      alineacion: trunc(cs.textAlign || 'left', 24),
      position: trunc(cs.position || 'static', 24),
      ancho: Math.max(0, Math.round(r.width)),
      alto: Math.max(0, Math.round(r.height)),
    };
  }
  function detectarZona(el, top, alto, docAlto) {
    var tag = el.tagName.toLowerCase();
    var ident = ((el.id || '') + ' ' + (typeof el.className === 'string' ? el.className : '')).toLowerCase();
    if (tag === 'header' || /announcement|header|navbar|top-bar|topbar/.test(ident) || (el.querySelector('header') && top < 320 && alto < 320)) {
      return 'header';
    }
    if (tag === 'footer' || /footer/.test(ident) || (el.querySelector('footer') && top > docAlto * 0.55)) {
      return 'footer';
    }
    return 'main';
  }
  var TAGS_OK = {
    header:1, nav:1, section:1, article:1, aside:1, main:1, footer:1, div:1,
    h1:1, h2:1, h3:1, h4:1, h5:1, h6:1, p:1, span:1, a:1, button:1,
    ul:1, ol:1, li:1, img:1, svg:1, table:1, thead:1, tbody:1, tr:1, th:1, td:1,
    details:1, summary:1, form:1, select:1, option:1, input:1, label:1, strong:1, small:1
  };
  function serializarEsqueleto(rootEl) {
    var maxLen = 4200;
    var out = '';
    function walk(node, depth) {
      if (out.length >= maxLen || depth > 6) return;
      if (node.nodeType === 3) {
        var txt = norm(node.nodeValue);
        if (txt) out += trunc(txt, 90);
        return;
      }
      if (node.nodeType !== 1) return;
      var tag = node.tagName.toLowerCase();
      if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'template') return;
      if (!TAGS_OK[tag]) {
        for (var ci = 0; ci < node.childNodes.length; ci++) {
          walk(node.childNodes[ci], depth);
          if (out.length >= maxLen) break;
        }
        return;
      }
      var cs = window.getComputedStyle(node);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      if (tag === 'svg') {
        var sr = node.getBoundingClientRect();
        out += '<svg data-w="' + Math.round(sr.width) + '" data-h="' + Math.round(sr.height) + '"/>';
        return;
      }
      if (tag === 'img') {
        var ir = node.getBoundingClientRect();
        var alt = trunc(norm(node.getAttribute('alt')).replace(/"/g, ''), 50);
        out += '<img alt="' + alt + '" data-w="' + Math.round(ir.width) + '" data-h="' + Math.round(ir.height) + '"/>';
        return;
      }
      var attrs = '';
      var clsRaw = typeof node.className === 'string' ? node.className : '';
      var clsList = clsRaw.split(/\\s+/).filter(function (c) { return c && c.length <= 28; }).slice(0, 3);
      if (clsList.length) attrs += ' class="' + clsList.join(' ') + '"';
      if (cs.display === 'grid') {
        var gcols = (cs.gridTemplateColumns || '').split(' ').filter(function (x) { return parseFloat(x) > 40; }).length;
        if (gcols >= 2) attrs += ' data-layout="grid:' + gcols + '"';
      } else if (cs.display === 'flex' && cs.flexDirection.indexOf('row') === 0 && node.children.length >= 2) {
        attrs += ' data-layout="flex-row:' + Math.min(6, node.children.length) + '"';
      }
      if (tag === 'a' || tag === 'button') {
        var rBtn = node.getBoundingClientRect();
        if (rBtn.width >= 60 && rBtn.height >= 24) attrs += ' data-w="' + Math.round(rBtn.width) + '"';
      }
      out += '<' + tag + attrs + '>';
      if (tag !== 'input') {
        for (var i = 0; i < node.childNodes.length; i++) {
          walk(node.childNodes[i], depth + 1);
          if (out.length >= maxLen) break;
        }
        out += '</' + tag + '>';
      }
    }
    walk(rootEl, 0);
    return trunc(out, maxLen);
  }

  var docAlto = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight, window.innerHeight);
  var bodyStyle = window.getComputedStyle(document.body);
  var htmlStyle = window.getComputedStyle(document.documentElement);
  var fondo = bodyStyle.backgroundColor && bodyStyle.backgroundColor !== 'rgba(0, 0, 0, 0)'
    ? bodyStyle.backgroundColor
    : htmlStyle.backgroundColor;

  var h1 = document.querySelector('h1');
  var h2 = document.querySelector('h2');
  var hStyle = h1 ? window.getComputedStyle(h1) : h2 ? window.getComputedStyle(h2) : bodyStyle;

  var botones = Array.from(document.querySelectorAll('button, a[role="button"], input[type="submit"], form[action*="/cart"] button'));
  var ctaEl = null;
  for (var bi = 0; bi < botones.length; bi++) {
    var b = botones[bi];
    var br = b.getBoundingClientRect();
    if (br.width < 120 || br.height < 32) continue;
    var bt = norm(b.innerText || b.getAttribute('value'));
    if (esAddToCart(bt)) { ctaEl = b; break; }
  }
  if (!ctaEl) {
    ctaEl = botones.find(function (b) {
      var r = b.getBoundingClientRect();
      return r.width >= 120 && r.height >= 36;
    }) || null;
  }
  var ctaStyle = ctaEl ? window.getComputedStyle(ctaEl) : null;

  var card = Array.from(document.querySelectorAll('article, [class*="card"], [class*="review"], [class*="testimonial"]')).find(function (el) {
    var cs = window.getComputedStyle(el);
    return cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)';
  });
  var cardStyle = card ? window.getComputedStyle(card) : null;

  var precioEl = document.querySelector('[class*="price" i], [data-price], [itemprop="price"]') ||
    Array.from(document.querySelectorAll('span, p, div')).find(function (el) {
      return el.children.length === 0 && /(?:S\\/\\.?|US\\$|\\$|€|MXN|COP)\\s?\\d+[\\d.,]*/i.test(el.textContent || '');
    }) || null;
  var precioTexto = norm(precioEl && precioEl.textContent).slice(0, 48);
  var monedaMatch = precioTexto.match(/(S\\/\\.?|USD|US\\$|PEN|MXN|COP|CLP|EUR|€|\\$)/i);

  var w = window;
  var esShopify = Boolean(w.Shopify) || document.querySelector('[id^="shopify-section-"]') !== null;
  var metaDescEl = document.querySelector('meta[name="description"]');
  var ogTitleEl = document.querySelector('meta[property="og:title"]');
  var metaDesc = (metaDescEl && metaDescEl.getAttribute('content')) || '';
  var ogTitle = (ogTitleEl && ogTitleEl.getAttribute('content')) || '';
  var titulo = trunc(norm((h1 && h1.textContent) || ogTitle || document.title), 160);
  var descripcion = trunc(norm(metaDesc), 400);

  var excluidosRe = /popup|cart-drawer|cookie|modal|drawer|predictive-search|password/;
  var shopifySecs = Array.from(document.querySelectorAll('[id^="shopify-section-"]')).filter(function (el) {
    var id = (el.id || '').toLowerCase();
    if (excluidosRe.test(id)) return false;
    var cs = window.getComputedStyle(el);
    var r = el.getBoundingClientRect();
    return !estaOculto(el, cs, r);
  });

  var candidatos = shopifySecs.slice();
  if (candidatos.length < 2) {
    var root = document.querySelector('main, [role="main"]') || document.body;
    var hijos = Array.from(root.children).filter(function (el) {
      if (!(el instanceof HTMLElement)) return false;
      var tag = el.tagName.toLowerCase();
      if (tag === 'script' || tag === 'style' || tag === 'noscript') return false;
      var cs = window.getComputedStyle(el);
      var r = el.getBoundingClientRect();
      return !estaOculto(el, cs, r);
    });
    if (hijos.length === 1 && hijos[0].children.length >= 2) {
      candidatos = Array.from(hijos[0].children).filter(function (el) {
        if (!(el instanceof HTMLElement)) return false;
        var cs = window.getComputedStyle(el);
        var r = el.getBoundingClientRect();
        return !estaOculto(el, cs, r);
      });
    } else {
      candidatos = hijos;
    }
  }

  function contieneOEstaDentro(a, arr) {
    for (var i = 0; i < arr.length; i++) {
      if (arr[i] === a || arr[i].contains(a) || a.contains(arr[i])) return true;
    }
    return false;
  }

  // Asegurar header, footer y barras fijas/sticky visibles aunque estén fuera de shopify-section-*
  var extras = Array.from(document.querySelectorAll('header, footer, [id*="sticky" i], [class*="sticky" i], [id*="announcement" i]'));
  for (var ei = 0; ei < extras.length; ei++) {
    var ex = extras[ei];
    if (!(ex instanceof HTMLElement)) continue;
    if (contieneOEstaDentro(ex, candidatos)) continue;
    var exId = ((ex.id || '') + ' ' + (typeof ex.className === 'string' ? ex.className : '')).toLowerCase();
    if (excluidosRe.test(exId)) continue;
    var ecs = window.getComputedStyle(ex);
    var er = ex.getBoundingClientRect();
    if (estaOculto(ex, ecs, er)) continue;
    var tagEx = ex.tagName.toLowerCase();
    var esStickyReal = (ecs.position === 'fixed' || ecs.position === 'sticky') && er.height >= 36 && er.height <= 180;
    if (tagEx === 'header' || tagEx === 'footer' || esStickyReal || /announcement/.test(exId)) {
      candidatos.push(ex);
    }
  }

  var scrollOffset = window.scrollY || 0;
  var itemsOrden = candidatos.map(function (el, domIdx) {
    var r = el.getBoundingClientRect();
    var top = Math.max(0, Math.round(r.top + scrollOffset));
    var alto = Math.round(r.height);
    var zona = detectarZona(el, top, alto, docAlto);
    var cs = window.getComputedStyle(el);
    var esFija = cs.position === 'fixed' || cs.position === 'sticky';
    var esFijaInferior = esFija && r.top > (window.innerHeight || 800) * 0.5;
    var rank = zona === 'header' ? 0 : zona === 'footer' ? 2 : esFijaInferior ? 3 : 1;
    return { el: el, top: top, alto: alto, zona: zona, rank: rank, domIdx: domIdx, esFija: esFija };
  });
  itemsOrden.sort(function (a, b) {
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.top !== b.top) return a.top - b.top;
    return a.domIdx - b.domIdx;
  });

  var secRefs = [];
  var secciones = [];

  for (var si = 0; si < Math.min(20, itemsOrden.length); si++) {
    var item = itemsOrden[si];
    var secEl = item.el;
    var indice = secciones.length;
    secEl.setAttribute('data-clon-m-idx', String(indice));
    secRefs.push({ el: secEl, indice: indice, top: item.top, bottom: item.top + item.alto });

    var heading = secEl.querySelector('h1, h2, h3, h4');
    var tituloSec = trunc(norm(heading && heading.textContent), 140);
    var textos = Array.from(secEl.querySelectorAll('h1, h2, h3, h4, p, li, summary, blockquote, a, span'))
      .map(function (n) { return trunc(norm(n.textContent), 200); })
      .filter(function (t, i, arr) { return t.length >= 3 && arr.indexOf(t) === i; })
      .slice(0, 14);
    var ctas = Array.from(secEl.querySelectorAll('button, a'))
      .map(function (n) { return trunc(norm(n.innerText || n.getAttribute('value')), 60); })
      .filter(function (t, i, arr) { return t.length >= 2 && t.length <= 60 && arr.indexOf(t) === i; })
      .slice(0, 5);
    var fullText = norm(secEl.innerText).toLowerCase();

    secciones.push({
      indice: indice,
      idDom: trunc(secEl.id || '', 80),
      tag: secEl.tagName.toLowerCase(),
      y: item.top,
      alto: item.alto,
      titulo: tituloSec,
      textos: textos,
      ctas: ctas,
      zona: item.zona,
      visibleMovil: true,
      visibleDesktop: true,
      screenshotMovilUrl: null,
      screenshotDesktopUrl: null,
      htmlEsqueleto: serializarEsqueleto(secEl),
      estilosMovil: extraerEstilos(secEl),
      pistas: {
        tienePrecio: /(?:s\\/\\.?|us\\$|\\$|€|mxn|cop)\\s?\\d+/.test(fullText),
        tieneAgregarCarrito: /(agregar al carrito|añadir al carrito|add to cart|comprar ahora|buy now|pedir ahora|lo quiero)/.test(fullText),
        tieneVariantes: secEl.querySelector('select, input[type="radio"], [class*="swatch" i], [class*="variant" i]') !== null,
        tieneAcordeon: secEl.querySelector('details, summary, [class*="accordion" i], [class*="faq" i]') !== null,
        tieneTestimonios: /(testimoni|reseña|review|opini[oó]n|calificaci[oó]n|estrellas|verified buyer)/.test(fullText),
        tieneTablaComparativa: secEl.querySelector('table') !== null || /\\bvs\\b|comparativ|otros productos|marca tradicional/.test(fullText),
        esBarraFija: item.esFija,
        cantidadImagenes: secEl.querySelectorAll('img').length,
      },
    });
  }

  function buscarSeccion(el) {
    for (var i = 0; i < secRefs.length; i++) {
      if (secRefs[i].el.contains(el)) return secRefs[i].indice;
    }
    var r = el.getBoundingClientRect();
    var y = r.top + scrollOffset;
    for (var j = 0; j < secRefs.length; j++) {
      if (y >= secRefs[j].top - 20 && y <= secRefs[j].bottom + 20) return secRefs[j].indice;
    }
    return null;
  }

  var rawAssets = [];
  var allImgs = Array.from(document.querySelectorAll('img'));
  for (var ii = 0; ii < allImgs.length; ii++) {
    var img = allImgs[ii];
    var src = img.currentSrc || img.getAttribute('src') || img.getAttribute('data-src') || '';
    if (!src) continue;
    var urlAbs = src;
    try { urlAbs = new URL(src, window.location.href).toString(); } catch (e) { continue; }
    var ir = img.getBoundingClientRect();
    var iw = Math.max(img.naturalWidth || 0, Math.round(ir.width));
    var ih = Math.max(img.naturalHeight || 0, Math.round(ir.height));
    if (iw < 24 || ih < 24) continue;
    rawAssets.push({
      url: urlAbs,
      tipo: 'imagen',
      svgCodigo: null,
      alt: norm(img.getAttribute('alt')),
      seccionIndice: buscarSeccion(img),
      ancho: iw,
      alto: ih,
      y: Math.round(ir.top + scrollOffset),
    });
  }

  var bgEls = Array.from(document.querySelectorAll('[style*="background-image"]'));
  for (var gi = 0; gi < bgEls.length; gi++) {
    var bgEl = bgEls[gi];
    var bg = window.getComputedStyle(bgEl).backgroundImage;
    var bgMatch = /url\\(["']?([^"')]+)["']?\\)/.exec(bg || '');
    if (!bgMatch || !bgMatch[1]) continue;
    var bgUrl = bgMatch[1];
    try { bgUrl = new URL(bgMatch[1], window.location.href).toString(); } catch (e) { continue; }
    var gr = bgEl.getBoundingClientRect();
    if (gr.width < 80 || gr.height < 60) continue;
    rawAssets.push({
      url: bgUrl,
      tipo: 'imagen',
      svgCodigo: null,
      alt: norm(bgEl.getAttribute('aria-label')),
      seccionIndice: buscarSeccion(bgEl),
      ancho: Math.round(gr.width),
      alto: Math.round(gr.height),
      y: Math.round(gr.top + scrollOffset),
    });
  }

  var svgs = Array.from(document.querySelectorAll('svg')).slice(0, 48);
  for (var vi = 0; vi < svgs.length; vi++) {
    var svg = svgs[vi];
    var vr = svg.getBoundingClientRect();
    if (vr.width < 16 || vr.height < 16 || vr.width > 240 || vr.height > 240) continue;
    var clone = svg.cloneNode(true);
    clone.removeAttribute('class');
    clone.removeAttribute('style');
    var code = clone.outerHTML;
    if (!code || code.length > 8192) continue;
    var titleEl = svg.querySelector('title');
    rawAssets.push({
      url: '',
      tipo: 'svg',
      svgCodigo: code,
      alt: norm(svg.getAttribute('aria-label') || (titleEl && titleEl.textContent)),
      seccionIndice: buscarSeccion(svg),
      ancho: Math.round(vr.width),
      alto: Math.round(vr.height),
      y: Math.round(vr.top + scrollOffset),
    });
  }

  var currency = w.Shopify && w.Shopify.currency && w.Shopify.currency.active;
  return {
    altoMovil: docAlto,
    titulo: titulo,
    descripcion: descripcion,
    precioTexto: precioTexto,
    moneda: String(currency || (monedaMatch && monedaMatch[1]) || '').toUpperCase().slice(0, 12),
    esShopify: esShopify,
    tokensRaw: {
      fondo: fondo,
      superficie: (cardStyle && cardStyle.backgroundColor) || null,
      texto: bodyStyle.color,
      textoSuave: null,
      acento: (ctaStyle && ctaStyle.backgroundColor) || null,
      ctaFondo: (ctaStyle && ctaStyle.backgroundColor) || null,
      ctaTexto: (ctaStyle && ctaStyle.color) || null,
      fuenteTitulos: hStyle.fontFamily,
      fuenteCuerpo: bodyStyle.fontFamily,
      radioControles: (ctaStyle && ctaStyle.borderRadius) || null,
      radioTarjetas: (cardStyle && cardStyle.borderRadius) || null,
    },
    secciones: secciones,
    rawAssets: rawAssets,
  };
})()`

export const SCRIPT_EXTRAER_DOM_DESKTOP = `(() => {
  function norm(s) { return (s || '').replace(/\\s+/g, ' ').trim(); }
  function trunc(s, n) { return s.length > n ? s.slice(0, n) : s; }
  function hexColor(c) {
    if (!c || c === 'transparent' || c === 'rgba(0, 0, 0, 0)') return null;
    return c;
  }
  function contarColumnas(el) {
    var nodos = [el];
    var kids = el.children || [];
    for (var i = 0; i < Math.min(4, kids.length); i++) {
      nodos.push(kids[i]);
      var gk = kids[i].children || [];
      for (var j = 0; j < Math.min(2, gk.length); j++) nodos.push(gk[j]);
    }
    var maxCols = 1;
    for (var k = 0; k < nodos.length; k++) {
      var n = nodos[k];
      if (!(n instanceof HTMLElement)) continue;
      var cs = window.getComputedStyle(n);
      if (cs.display === 'grid' && cs.gridTemplateColumns && cs.gridTemplateColumns !== 'none') {
        var cols = cs.gridTemplateColumns.split(' ').filter(function (x) { return parseFloat(x) > 40; }).length;
        if (cols > maxCols && cols <= 6) maxCols = cols;
      } else if ((cs.display === 'flex' || cs.display === 'inline-flex') && cs.flexDirection.indexOf('row') === 0) {
        var nr = n.getBoundingClientRect();
        var vis = Array.from(n.children).filter(function (c) {
          var cr = c.getBoundingClientRect();
          return cr.width >= 48 && cr.height >= 24 && Math.abs(cr.top - nr.top) < 120;
        }).length;
        if (vis > maxCols && vis <= 6) maxCols = vis;
      }
    }
    return maxCols;
  }
  function maxWidthContenedor(el, cs) {
    if (cs.maxWidth && cs.maxWidth !== 'none') return cs.maxWidth;
    var inner = el.querySelector(':scope > div, :scope > section, :scope > nav, :scope > .page-width, :scope > [class*="container" i], :scope > [class*="wrapper" i]');
    if (inner) {
      var ics = window.getComputedStyle(inner);
      if (ics.maxWidth && ics.maxWidth !== 'none') return ics.maxWidth;
    }
    return 'none';
  }
  function extraerEstilos(el) {
    var cs = window.getComputedStyle(el);
    var r = el.getBoundingClientRect();
    var fondo = hexColor(cs.backgroundColor);
    if (!fondo) {
      var firstChild = el.firstElementChild;
      if (firstChild) fondo = hexColor(window.getComputedStyle(firstChild).backgroundColor);
    }
    var inner = el.querySelector(':scope > div, :scope > section, :scope > [class*="container" i]');
    var pad = cs.paddingTop + ' ' + cs.paddingRight + ' ' + cs.paddingBottom + ' ' + cs.paddingLeft;
    if (pad === '0px 0px 0px 0px' && inner) {
      var ics = window.getComputedStyle(inner);
      pad = ics.paddingTop + ' ' + ics.paddingRight + ' ' + ics.paddingBottom + ' ' + ics.paddingLeft;
    }
    return {
      fondo: fondo,
      texto: hexColor(cs.color),
      padding: trunc(pad, 64),
      maxWidth: trunc(maxWidthContenedor(el, cs), 32),
      display: trunc(cs.display || 'block', 24),
      columnas: contarColumnas(el),
      alineacion: trunc(cs.textAlign || 'left', 24),
      position: trunc(cs.position || 'static', 24),
      ancho: Math.max(0, Math.round(r.width)),
      alto: Math.max(0, Math.round(r.height)),
    };
  }
  function detectarZona(el, top, alto, docAlto) {
    var tag = el.tagName.toLowerCase();
    var ident = ((el.id || '') + ' ' + (typeof el.className === 'string' ? el.className : '')).toLowerCase();
    if (tag === 'header' || /announcement|header|navbar|top-bar|topbar/.test(ident) || (el.querySelector('header') && top < 320 && alto < 320)) {
      return 'header';
    }
    if (tag === 'footer' || /footer/.test(ident) || (el.querySelector('footer') && top > docAlto * 0.55)) {
      return 'footer';
    }
    return 'main';
  }
  function contieneOEstaDentro(a, arr) {
    for (var i = 0; i < arr.length; i++) {
      if (arr[i] === a || arr[i].contains(a) || a.contains(arr[i])) return true;
    }
    return false;
  }

  var docAlto = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight, window.innerHeight);
  var scrollOffset = window.scrollY || 0;
  var excluidosRe = /popup|cart-drawer|cookie|modal|drawer|predictive-search|password/;

  var candidatos = Array.from(document.querySelectorAll('[id^="shopify-section-"]')).filter(function (el) {
    return !excluidosRe.test((el.id || '').toLowerCase());
  });
  if (candidatos.length < 2) {
    var root = document.querySelector('main, [role="main"]') || document.body;
    var hijos = Array.from(root.children).filter(function (el) {
      if (!(el instanceof HTMLElement)) return false;
      var tag = el.tagName.toLowerCase();
      return tag !== 'script' && tag !== 'style' && tag !== 'noscript';
    });
    if (hijos.length === 1 && hijos[0].children.length >= 2) {
      candidatos = Array.from(hijos[0].children).filter(function (el) { return el instanceof HTMLElement; });
    } else {
      candidatos = hijos;
    }
  }
  var extras = Array.from(document.querySelectorAll('header, footer, [id*="sticky" i], [class*="sticky" i], [id*="announcement" i]'));
  for (var ei = 0; ei < extras.length; ei++) {
    var ex = extras[ei];
    if (!(ex instanceof HTMLElement) || contieneOEstaDentro(ex, candidatos)) continue;
    var exId = ((ex.id || '') + ' ' + (typeof ex.className === 'string' ? ex.className : '')).toLowerCase();
    if (excluidosRe.test(exId)) continue;
    var tagEx = ex.tagName.toLowerCase();
    if (tagEx === 'header' || tagEx === 'footer' || /announcement|sticky/.test(exId)) {
      candidatos.push(ex);
    }
  }

  var layoutCols = 1;
  var colCands = Array.from(document.querySelectorAll('[class*="product" i], [id^="shopify-section-"] > div, main section > div')).slice(0, 24);
  for (var ci = 0; ci < colCands.length; ci++) {
    var ce = colCands[ci];
    var cr = ce.getBoundingClientRect();
    if (cr.top > 700 || cr.width < 800 || cr.height < 300) continue;
    var ccs = window.getComputedStyle(ce);
    if (ccs.display === 'grid') {
      var gcols = ccs.gridTemplateColumns.split(' ').filter(function (x) { return parseFloat(x) > 120; }).length;
      if (gcols >= 2 && gcols <= 3) { layoutCols = gcols; break; }
    }
    if (ccs.display === 'flex' && ccs.flexDirection === 'row') {
      var fh = Array.from(ce.children).filter(function (c) {
        var hr = c.getBoundingClientRect();
        return hr.width >= 260 && hr.height >= 200;
      });
      if (fh.length >= 2 && fh.length <= 3) { layoutCols = fh.length; break; }
    }
  }

  var secciones = [];
  for (var i = 0; i < Math.min(28, candidatos.length); i++) {
    var el = candidatos[i];
    var cs = window.getComputedStyle(el);
    var r = el.getBoundingClientRect();
    var visible = cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity || '1') > 0.02 && r.height >= 16 && r.width >= 100;
    var top = Math.max(0, Math.round(r.top + scrollOffset));
    var alto = Math.round(r.height);
    var dIdx = secciones.length;
    if (visible) el.setAttribute('data-clon-d-idx', String(dIdx));
    var heading = el.querySelector('h1, h2, h3, h4');
    secciones.push({
      dIdx: dIdx,
      idDom: trunc(el.id || '', 80),
      zona: detectarZona(el, top, alto, docAlto),
      tag: el.tagName.toLowerCase(),
      titulo: trunc(norm(heading && heading.textContent), 140),
      y: top,
      alto: alto,
      ancho: Math.round(r.width),
      visibleDesktop: visible,
      estilosDesktop: extraerEstilos(el),
      esBarraFija: cs.position === 'fixed' || cs.position === 'sticky',
    });
  }

  return { altoDesktop: docAlto, layoutDesktopColumnas: layoutCols, secciones: secciones };
})()`

export const SCRIPT_DETECTAR_COLUMNAS = `(() => {
  var candidatos = Array.from(document.querySelectorAll('[class*="product" i], [id^="shopify-section-"] > div, main section > div')).slice(0, 24);
  for (var i = 0; i < candidatos.length; i++) {
    var el = candidatos[i];
    var r = el.getBoundingClientRect();
    if (r.top > 700 || r.width < 800 || r.height < 300) continue;
    var cs = window.getComputedStyle(el);
    if (cs.display === 'grid') {
      var cols = cs.gridTemplateColumns.split(' ').filter(function (x) { return parseFloat(x) > 120; }).length;
      if (cols >= 2 && cols <= 3) return cols;
    }
    if (cs.display === 'flex' && cs.flexDirection === 'row') {
      var hijos = Array.from(el.children).filter(function (c) {
        var hr = c.getBoundingClientRect();
        return hr.width >= 260 && hr.height >= 200;
      });
      if (hijos.length >= 2 && hijos.length <= 3) return hijos.length;
    }
  }
  return 1;
})()`

export const BROWSER_SCRIPTS = [
  SCRIPT_LIMPIAR_POPUPS,
  SCRIPT_SCROLL_PROGRESIVO,
  SCRIPT_ESPERAR_IMAGENES,
  SCRIPT_EXTRAER_DOM_MOVIL,
  SCRIPT_EXTRAER_DOM_DESKTOP,
  SCRIPT_DETECTAR_COLUMNAS,
] as const

async function limpiarPopups(page: Page): Promise<void> {
  await page.evaluate(SCRIPT_LIMPIAR_POPUPS)
}

async function scrollProgresivo(page: Page): Promise<void> {
  await page.evaluate(SCRIPT_SCROLL_PROGRESIVO)
}

async function esperarImagenesVisibles(page: Page): Promise<void> {
  await page.evaluate(SCRIPT_ESPERAR_IMAGENES)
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

interface ExtraidoDesktop {
  altoDesktop: number
  layoutDesktopColumnas: number
  secciones: RawSeccionDesktop[]
}

async function extraerDomMovil(page: Page): Promise<ExtraidoMovil> {
  return page.evaluate(SCRIPT_EXTRAER_DOM_MOVIL) as Promise<ExtraidoMovil>
}

async function extraerDomDesktop(page: Page): Promise<ExtraidoDesktop> {
  return page.evaluate(SCRIPT_EXTRAER_DOM_DESKTOP) as Promise<ExtraidoDesktop>
}

async function capturarSeccionScreenshot(
  page: Page,
  selector: string,
  alto: number,
  onLog: (msg: string) => void,
): Promise<Buffer | null> {
  try {
    const loc = page.locator(selector).first()
    if ((await loc.count()) === 0) return null
    await loc.scrollIntoViewIfNeeded({ timeout: 4_000 }).catch(() => {})
    await page.waitForTimeout(120)
    if (alto > 0 && alto <= MAX_ALTO_LOCATOR_SHOT) {
      return await loc.screenshot({ type: 'jpeg', quality: 76, animations: 'disabled', timeout: 5_000 })
    }
    return await page.screenshot({ type: 'jpeg', quality: 76, animations: 'disabled', timeout: 5_000 })
  } catch (e) {
    onLog(`  ⚠ screenshot sección ${selector} omitido: ${e instanceof Error ? e.message : String(e)}`)
    return null
  }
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
  const seccionScreenshots: CapturaSeccionScreenshotBuffer[] = []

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

    // Screenshots overview (hasta 4 franjas)
    const franjas = dividirFranjasVerticales(extraido.altoMovil, MOBILE_VIEWPORT.height, MAX_FRANJAS_MOBILE)
    for (let i = 0; i < franjas.length; i++) {
      const y = franjas[i]
      await mobilePage.evaluate((pos) => window.scrollTo(0, pos), y)
      await mobilePage.waitForTimeout(140)
      const buffer = await mobilePage.screenshot({ type: 'jpeg', quality: 80, animations: 'disabled' })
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

    // Screenshots por sección en móvil
    for (const sec of extraido.secciones.slice(0, MAX_SECCIONES)) {
      const buf = await capturarSeccionScreenshot(mobilePage, `[data-clon-m-idx="${sec.indice}"]`, sec.alto, onLog)
      if (buf) {
        seccionScreenshots.push({ seccionIndice: sec.indice, vista: 'mobile', buffer: buf, mimeType: 'image/jpeg' })
      }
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
    await scrollProgresivo(desktopPage)
    await esperarImagenesVisibles(desktopPage)
    await limpiarPopups(desktopPage)

    const desk = await extraerDomDesktop(desktopPage)
    const { seccionesEmparejadas, mapaDesktopIdx } = emparejarSeccionesDesktop(extraido.secciones, desk.secciones)
    const desktopOffsets = desk.altoDesktop > 1200 ? [0, Math.min(900, Math.max(0, desk.altoDesktop - DESKTOP_VIEWPORT.height))] : [0]

    for (let i = 0; i < desktopOffsets.length; i++) {
      const y = desktopOffsets[i]
      await desktopPage.evaluate((pos) => window.scrollTo(0, pos), y)
      await desktopPage.waitForTimeout(140)
      const buffer = await desktopPage.screenshot({ type: 'jpeg', quality: 80, animations: 'disabled' })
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

    // Screenshots por sección en desktop (solo las visibles en desktop)
    for (const sec of seccionesEmparejadas) {
      if (!sec.visibleDesktop) continue
      const dIdx = mapaDesktopIdx.get(sec.indice)
      if (dIdx === undefined) continue
      const altoD = sec.estilosDesktop?.alto ?? sec.alto
      const buf = await capturarSeccionScreenshot(desktopPage, `[data-clon-d-idx="${dIdx}"]`, altoD, onLog)
      if (buf) {
        seccionScreenshots.push({ seccionIndice: sec.indice, vista: 'desktop', buffer: buf, mimeType: 'image/jpeg' })
      }
    }
    await desktopCtx.close()

    // 3. Inventario + copias seguras de assets clave
    const assetsClasificados = filtrarYClasificarAssets(extraido.rawAssets, seccionesEmparejadas)
    onLog(`  DOM: ${seccionesEmparejadas.length} secciones, ${assetsClasificados.length} assets, ${screenshots.length} overview, ${seccionScreenshots.length} shots por sección`)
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
        layoutDesktopColumnas: desk.layoutDesktopColumnas,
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
      secciones: seccionesEmparejadas.map((s) => ({
        ...s,
        screenshotMovilUrl: null,
        screenshotDesktopUrl: null,
      })),
      assets: assetsClasificados.map((a) => ({ ...a, urlCopia: null })),
    })

    return { captura, screenshots, seccionScreenshots, assetsDescargados }
  } finally {
    if (browser) await browser.close().catch(() => {})
  }
}
