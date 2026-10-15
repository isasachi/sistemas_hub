import dns from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'

// Lectura de la TIENDA del anunciante: la URL de destino de sus anuncios
// (`ph_raw_clusters.url`). De ahí sale lo que el anuncio no trae: el nombre
// real del producto, sus fotos limpias y el texto de venta con el que se
// redactan problema, beneficios y público de la ficha.
//
// Sin LLM ni browser: una petición por página (Shopify expone `/products/<h>.js`
// y el resto se lee de JSON-LD y Open Graph). Lo usa
// `scripts/completar-fichas.ts`.
//
// ⚠️ LA URL LA ESCRIBE UN ANUNCIANTE DE META, no nosotros: el worker no se
// conecta a nada que resuelva a una IP privada (el server vive en IBM Cloud y su
// metadata está en 169.254.169.254). La IP se comprueba AL CONECTAR (`lookup`
// propio), no antes: así un DNS que cambia entre la comprobación y la conexión
// no puede colar una privada. Los redirects se siguen a mano y cada salto pasa
// por lo mismo.

const TIMEOUT_MS = 12_000
const MAX_HTML = 2_000_000
const MAX_SALTOS = 5

// ⚠️ NOS IDENTIFICAMOS Y NO IMITAMOS A UN NAVEGADOR. Medido el 2026-10-14 contra
// tiendas Shopify: con `node:https` y este UA responden 200 (igual que `curl`);
// con el `fetch` de Node responden 429, porque `fetch` agrega cabeceras de
// navegador (`sec-fetch-mode: cors`, `accept-language: *`) que un cliente así no
// tiene, y lo mismo pasa con un UA que dice ser Chrome. No se ajustan cabeceras
// para pasar el filtro anti-bots: una tienda que nos rechaza queda `inaccesible`
// y el usuario sube la foto.
const UA = 'Mozilla/5.0 (compatible; jr-ai-hub/1.0; lectura de ficha de producto)'

export type MotivoSinTienda = 'sin_url' | 'whatsapp' | 'red_social' | 'app' | 'no_web'

/** Destinos que no son una tienda y no vale la pena abrir. */
export function clasificarDestino(url: string | null | undefined): MotivoSinTienda | null {
  if (!url) return 'sin_url'
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return 'no_web'
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'no_web'
  const h = u.hostname.toLowerCase().replace(/^www\./, '')
  if (/(^|\.)(whatsapp\.com|wa\.me|wa\.link)$/.test(h)) return 'whatsapp'
  if (/(^|\.)(facebook\.com|fb\.com|fb\.me|m\.me|instagram\.com|tiktok\.com|messenger\.com)$/.test(h)) return 'red_social'
  if (/(^|\.)(apps\.apple\.com|itunes\.apple\.com|play\.google\.com)$/.test(h)) return 'app'
  return null
}

/**
 * Algunos constructores de landing (GemPages) envuelven la página real en un
 * parámetro. Si alguno de los parámetros es una URL de producto, esa es la tienda.
 */
export function desenvolver(url: string): string {
  try {
    const u = new URL(url)
    for (const v of u.searchParams.values()) {
      if (/^https?:\/\//.test(v) && /\/products?\//.test(v)) return v
    }
  } catch {
    /* la valida quien llama */
  }
  return url
}

// ─── Red ─────────────────────────────────────────────────────────────────────

export function ipPrivada(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number)
    return (
      a === 10 || a === 127 || a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) // CGNAT (Tailscale vive acá)
    )
  }
  const v = ip.toLowerCase()
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('::ffff:')
}

/** Lo que se puede descartar sin resolver: protocolo, puerto y nombres internos. */
export function urlPermitida(url: URL): boolean {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  if (url.port && url.port !== '80' && url.port !== '443') return false
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (net.isIP(host)) return !ipPrivada(host)
  return !(host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal'))
}

/** `lookup` del socket: resuelve y se niega si alguna IP es privada. */
const lookupPublico = ((host: string, opts: dns.LookupOptions, cb: (...a: unknown[]) => void) => {
  dns.lookup(host, { ...opts, all: true }, (err, dirs) => {
    if (err) return cb(err)
    const lista = dirs as dns.LookupAddress[]
    if (!lista.length || lista.some((d) => ipPrivada(d.address))) {
      return cb(Object.assign(new Error(`${host} resuelve a una IP privada`), { code: 'EPRIVADA' }))
    }
    if (opts.all) return cb(null, lista)
    cb(null, lista[0].address, lista[0].family)
  })
}) as unknown as net.LookupFunction

interface Respuesta {
  status: number
  headers: http.IncomingHttpHeaders
  cuerpo: Buffer | null
}

function pedir(
  u: URL,
  maxBytes: number,
  leerCuerpo: (status: number, h: http.IncomingHttpHeaders) => boolean,
): Promise<Respuesta | null> {
  return new Promise((resolve) => {
    const mod = u.protocol === 'https:' ? https : http
    const req = mod.get(
      u,
      {
        headers: { 'user-agent': UA, accept: 'text/html,application/json,image/*;q=0.9,*/*;q=0.5', 'accept-encoding': 'identity' },
        lookup: lookupPublico,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
      (res) => {
        const status = res.statusCode ?? 0
        if (!leerCuerpo(status, res.headers)) {
          res.resume()
          return resolve({ status, headers: res.headers, cuerpo: null })
        }
        // Se lee por partes para cortar a tiempo: el content-length puede faltar o mentir.
        const partes: Buffer[] = []
        let total = 0
        res.on('data', (c: Buffer) => {
          total += c.byteLength
          if (total > maxBytes) {
            req.destroy()
            return resolve(null)
          }
          partes.push(c)
        })
        res.on('end', () => resolve({ status, headers: res.headers, cuerpo: Buffer.concat(partes) }))
        res.on('error', () => resolve(null))
      },
    )
    req.on('error', () => resolve(null))
  })
}

/** GET con timeout, redirects comprobados y tope de bytes. null = no se pudo. */
export async function traer(
  url: string,
  { maxBytes = MAX_HTML, aceptar }: { maxBytes?: number; aceptar?: (tipo: string) => boolean } = {},
): Promise<{ url: string; tipo: string; cuerpo: Buffer } | null> {
  const tipoDe = (h: http.IncomingHttpHeaders) => String(h['content-type'] ?? '').toLowerCase()
  let actual = url
  let reintentos = 1
  for (let salto = 0; salto <= MAX_SALTOS; salto++) {
    let u: URL
    try {
      u = new URL(actual)
    } catch {
      return null
    }
    if (!urlPermitida(u)) return null
    const res = await pedir(
      u,
      maxBytes,
      (status, h) => status >= 200 && status < 300 && (!aceptar || aceptar(tipoDe(h))) && Number(h['content-length'] ?? 0) <= maxBytes,
    )
    if (!res) return null
    // Un 429 aislado (carga de la tienda) se reintenta una vez con espera.
    if (res.status === 429 && reintentos-- > 0) {
      await new Promise((r) => setTimeout(r, Math.min(5, Number(res.headers['retry-after']) || 2) * 1000))
      salto--
      continue
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.location
      if (!loc) return null
      actual = new URL(loc, u).toString()
      continue
    }
    if (!res.cuerpo) return null
    return { url: actual, tipo: tipoDe(res.headers), cuerpo: res.cuerpo }
  }
  return null
}

// ─── Parseo ──────────────────────────────────────────────────────────────────

export interface LecturaTienda {
  fuente: 'shopify' | 'jsonld' | 'og'
  /** Nombre tal como lo escribe la tienda (sin limpiar: lo limpia el redactor). */
  nombre: string
  /** Texto de venta plano: descripción del producto y, si hace falta, la página. */
  texto: string
  /** URLs absolutas de las fotos, en el orden de la tienda. */
  imagenes: string[]
}

const ENTIDADES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ',
  iexcl: '¡', iquest: '¿', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»',
}

export function decodificar(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTIDADES[n] ?? ENTIDADES[n.toLowerCase()] ?? m)
}

/** HTML → texto plano legible (sin scripts, estilos ni marcado). */
export function textoPlano(html: string): string {
  return decodificar(
    html
      .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<\/(p|div|li|h[1-6]|br|tr|section)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t\f\v\r]+/g, ' ')
    .replace(/\n\s*/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim()
}

function absoluta(src: string, base: string): string | null {
  const s = src.trim()
  if (!s || s.startsWith('data:')) return null
  try {
    const u = new URL(s.startsWith('//') ? `https:${s}` : s, base)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null
  } catch {
    return null
  }
}

/** Fuera lo que no es foto de producto: logos, íconos, sprites y vectores. */
export function esFotoProducto(url: string): boolean {
  const p = url.toLowerCase().split('?')[0]
  if (/\.(svg|gif|ico)$/.test(p)) return false
  return !/(logo|favicon|icon|sprite|placeholder|badge|payment|flag)/.test(p)
}

function unicas(urls: (string | null)[]): string[] {
  const vistos = new Set<string>()
  const out: string[] = []
  for (const u of urls) {
    if (!u || !esFotoProducto(u)) continue
    // Shopify sirve la misma foto con sufijos de tamaño (`_600x`): misma foto.
    const clave = u.split('?')[0].replace(/_(\d+x\d*|\d*x\d+)(?=\.\w+$)/, '')
    if (vistos.has(clave)) continue
    vistos.add(clave)
    out.push(u)
  }
  return out
}

function meta(html: string, prop: string): string | null {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, 'i')
  const tag = html.match(re)?.[0]
  const content = tag?.match(/content=["']([^"']*)["']/i)?.[1]
  return content ? decodificar(content).trim() : null
}

type Json = Record<string, unknown>

function productosJsonLd(html: string): Json[] {
  const out: Json[] = []
  const visitar = (n: unknown) => {
    if (Array.isArray(n)) return n.forEach(visitar)
    if (!n || typeof n !== 'object') return
    const o = n as Json
    const t = o['@type']
    if (t === 'Product' || (Array.isArray(t) && t.includes('Product'))) out.push(o)
    if (o['@graph']) visitar(o['@graph'])
  }
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      visitar(JSON.parse(m[1].trim()))
    } catch {
      /* JSON-LD roto: se ignora */
    }
  }
  return out
}

function imagenesDe(v: unknown): string[] {
  if (typeof v === 'string') return [v]
  if (Array.isArray(v)) return v.flatMap(imagenesDe)
  if (v && typeof v === 'object') {
    const o = v as Json
    return typeof o.url === 'string' ? [o.url] : typeof o.contentUrl === 'string' ? [o.contentUrl] : []
  }
  return []
}

const MAX_TEXTO = 6000
/** Menos texto que esto en el cuerpo, sin JSON-LD de producto, no es una página de producto. */
const MIN_CUERPO = 100
const recortar = (s: string) => s.trim().slice(0, MAX_TEXTO)

/** Lee una página HTML de producto. null = no hay un producto identificable. */
export function leerHtml(html: string, url: string): LecturaTienda | null {
  const ld = productosJsonLd(html)[0]
  const titulo = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
  const ogTitle = meta(html, 'og:title')
  const nombre = (typeof ld?.name === 'string' && ld.name) || ogTitle || (titulo ? decodificar(titulo).trim() : '')
  if (!nombre) return null
  // El cuerpo de la página entra solo como complemento: en una landing de un solo
  // producto es justamente el texto de venta.
  const cuerpo = textoPlano(html.match(/<body[\s\S]*<\/body>/i)?.[0] ?? '')
  // ⚠️ Sin datos de producto y sin texto es un CASCARÓN, no un producto: una SPA
  // que se arma en el navegador o un aviso de la plataforma. Medido 2026-10-14:
  // una tienda dada de baja en Lovable redirige a `/blocked`, cuerpo vacío y
  // og:image = el logo de Lovable, que llegó a la ficha como "foto del producto".
  if (!ld && cuerpo.length < MIN_CUERPO) return null
  const descripcion = [
    typeof ld?.description === 'string' ? textoPlano(ld.description) : null,
    meta(html, 'og:description'),
    meta(html, 'description'),
  ].filter((x): x is string => !!x)
  const imagenes = unicas(
    [...(ld ? imagenesDe(ld.image) : []), meta(html, 'og:image:secure_url'), meta(html, 'og:image')].map((s) =>
      s ? absoluta(s, url) : null,
    ),
  )
  return {
    fuente: ld ? 'jsonld' : 'og',
    nombre: decodificar(nombre).trim(),
    texto: recortar([...new Set(descripcion)].join('\n') + '\n' + cuerpo),
    imagenes,
  }
}

/** Respuesta de `/products/<handle>.js` de Shopify. */
export function leerShopify(json: unknown, url: string): LecturaTienda | null {
  const p = json as { title?: unknown; description?: unknown; images?: unknown; featured_image?: unknown }
  if (!p || typeof p.title !== 'string' || !p.title.trim()) return null
  const imgs = [p.featured_image, ...(Array.isArray(p.images) ? p.images : [])].map((s) =>
    typeof s === 'string' ? absoluta(s, url) : null,
  )
  return {
    fuente: 'shopify',
    nombre: decodificar(p.title).trim(),
    texto: recortar(typeof p.description === 'string' ? textoPlano(p.description) : ''),
    imagenes: unicas(imgs),
  }
}

/** `/products/<handle>` → el endpoint JSON de Shopify, o null si no es esa forma. */
export function urlShopify(url: string): string | null {
  try {
    const u = new URL(url)
    const m = u.pathname.match(/^(.*\/products\/[^/]+?)(?:\.\w+)?\/?$/)
    return m ? `${u.origin}${m[1]}.js` : null
  } catch {
    return null
  }
}

export type ResultadoTienda =
  | { ok: true; lectura: LecturaTienda; url: string }
  | { ok: false; motivo: MotivoSinTienda | 'inaccesible' | 'sin_producto' }

/** Abre la tienda y devuelve lo que se pudo leer del producto. */
export async function leerTienda(urlAnuncio: string | null | undefined): Promise<ResultadoTienda> {
  const motivo = clasificarDestino(urlAnuncio)
  if (motivo) return { ok: false, motivo }
  const url = desenvolver(urlAnuncio!)

  const shopify = await leerComoShopify(url)
  if (shopify) return { ok: true, lectura: shopify, url }

  const html = await traer(url, { aceptar: (t) => t.includes('html') })
  if (!html) return { ok: false, motivo: 'inaccesible' }
  // `/productos/x` que redirige a `/products/x`: era Shopify con otro slug.
  if (html.url !== url) {
    const tras = await leerComoShopify(html.url)
    if (tras) return { ok: true, lectura: tras, url: html.url }
  }
  const lectura = leerHtml(html.cuerpo.toString('utf8'), html.url)
  return lectura ? { ok: true, lectura, url: html.url } : { ok: false, motivo: 'sin_producto' }
}

async function leerComoShopify(url: string): Promise<LecturaTienda | null> {
  const js = urlShopify(url)
  if (!js) return null
  const r = await traer(js, { aceptar: (t) => t.includes('json') || t.includes('javascript') })
  if (!r) return null
  let lectura: LecturaTienda | null
  try {
    lectura = leerShopify(JSON.parse(r.cuerpo.toString('utf8')), r.url)
  } catch {
    return null // no era Shopify: cae al HTML
  }
  // La descripción de Shopify a veces viene vacía (todo el copy está en
  // secciones del tema): entonces se completa con la página.
  if (lectura && lectura.texto.length < 200) {
    const html = await traer(url, { aceptar: (t) => t.includes('html') })
    const pagina = html ? leerHtml(html.cuerpo.toString('utf8'), html.url) : null
    if (pagina) lectura.texto = recortar(`${lectura.texto}\n${pagina.texto}`)
  }
  return lectura
}
