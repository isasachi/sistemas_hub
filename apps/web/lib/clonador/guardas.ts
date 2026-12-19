// Guardas 100 % PURAS de fidelidad, anti-fuga de marca/producto y consistencia de paleta
// para el Clonador de Product Page (2026-12-19, V2.2).
import type { CapturaPagina } from '@ph/shared'
import type { Ficha } from '@/lib/client/types'
import type { EstiloPaleta, SistemaVisual } from './schemas'

export interface TerminosProhibidos {
  marca: string[]
  producto: string[]
  precioRegex: RegExp | null
}

const SUFIJOS_ECOMMERCE = new Set([
  'cosmetics', 'cosmeticos', 'store', 'shop', 'tienda', 'oficial', 'official',
  'peru', 'mx', 'mexico', 'colombia', 'chile', 'latam', 'brand', 'labs', 'lab',
  'beauty', 'skin', 'skincare', 'care', 'online', 'co', 'com', 'pe', 'net', 'org',
])

const STOPWORDS = new Set([
  'para', 'como', 'todo', 'toda', 'todos', 'todas', 'con', 'sin', 'por', 'que', 'los', 'las',
  'una', 'uno', 'unos', 'unas', 'del', 'desde', 'hasta', 'esta', 'este', 'estos', 'estas',
  'pero', 'sobre', 'entre', 'cada', 'mas', 'menos', 'muy', 'solo', 'tambien', 'envio',
  'gratis', 'garantia', 'satisfaccion', 'video', 'videos', 'tutoriales', 'formula', 'suave',
  'piel', 'irritacion', 'resequedad', 'acompanamiento', 'envase', 'rinde', 'meses', 'mes',
  'dias', 'dia', 'semanas', 'semana', 'anos', 'ano', 'obten', 'obtendras', 'compra', 'ahora',
  'mejor', 'mejores', 'alta', 'alto', 'calidad', 'natural', 'original', 'exclusivo',
  'exclusiva', 'premium', 'nuevo', 'nueva', 'producto', 'productos', 'modo', 'uso', 'pasos',
  'with', 'from', 'your', 'that', 'this', 'have', 'will', 'free', 'shipping', 'best',
  'plus', 'ultra', 'pro', 'max', 'pack', 'kit', 'mini', 'agua', 'crema', 'serum',
])

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

const escaparRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function extraerRaicesMarca(dominio: string): string[] {
  const dom = dominio.trim().toLowerCase().replace(/^www\./, '')
  if (!dom) return []
  const out = new Set<string>([dom])
  const base = dom.split('.')[0] ?? ''
  if (base.length >= 4) out.add(base)

  // Quitar sufijos ecommerce al final o por separador (ej. `apolocosmetics` → `apolo`)
  for (const parte of base.split(/[-_]+/)) {
    if (parte.length >= 4 && !SUFIJOS_ECOMMERCE.has(parte)) out.add(parte)
  }
  for (const suf of SUFIJOS_ECOMMERCE) {
    if (base.endsWith(suf) && base.length - suf.length >= 4) {
      const raiz = base.slice(0, base.length - suf.length).replace(/[-_]+$/, '')
      if (raiz.length >= 4 && !SUFIJOS_ECOMMERCE.has(raiz)) out.add(raiz)
    }
  }
  return [...out]
}

/**
 * Construye la lista de términos prohibidos (marca, vocabulario propio del producto de referencia
 * y precio de referencia) excluyendo cualquier palabra que también pertenezca a la ficha del usuario.
 */
export function construirTerminosProhibidos(
  captura: Pick<CapturaPagina, 'dominio' | 'producto'>,
  ficha: Pick<Ficha, 'nombre' | 'precio' | 'problema' | 'beneficios' | 'publico' | 'confianza'>,
): TerminosProhibidos {
  const marca = extraerRaicesMarca(captura.dominio)

  const c = ficha.confianza
  const textoFicha = norm(
    [
      ficha.nombre,
      ficha.problema,
      ...(Array.isArray(ficha.beneficios) ? ficha.beneficios : []),
      ficha.publico,
      ...(c ? [...c.pagos, c.entrega, c.envio, c.garantia] : []),
    ].join(' '),
  )
  const palabrasFicha = new Set(textoFicha.match(/[a-z0-9]{3,}/g) ?? [])

  const textoRef = norm(`${captura.producto.titulo} ${captura.producto.descripcion}`)
  const candidatas = textoRef.match(/[a-z]{4,}/g) ?? []
  const productoSet = new Set<string>()
  for (const w of candidatas) {
    if (STOPWORDS.has(w)) continue
    if (palabrasFicha.has(w)) continue
    if (marca.includes(w)) continue
    productoSet.add(w)
    if (productoSet.size >= 14) break
  }

  // Precio de referencia distinto al del usuario (ej. $ 1,199.00 vs S/ 129)
  const patronesPrecio: string[] = []
  const precioMatch = captura.producto.precioTexto.match(/(\d[\d,.]*)/)
  if (precioMatch) {
    const digitos = precioMatch[1].replace(/[.,]\d{2}$/, '').replace(/[.,]/g, '')
    const numRef = Number(digitos)
    if (Number.isFinite(numRef) && numRef >= 20 && Math.round(numRef) !== Math.round(Number(ficha.precio || 0))) {
      if (digitos.length >= 4) {
        const sep = `${digitos.slice(0, -3)}[,.]?${digitos.slice(-3)}`
        patronesPrecio.push(`(?:\\$|US\\$|MXN|COP|CLP)\\s*${sep}`)
      } else {
        patronesPrecio.push(`(?:\\$|US\\$|MXN|COP|CLP)\\s*${escaparRegex(digitos)}(?!\\d)`)
      }
    }
  }
  const monedaRef = captura.producto.moneda.trim().toUpperCase()
  if (monedaRef && monedaRef !== 'PEN' && monedaRef !== 'S/' && monedaRef !== 'S/.') {
    if (/^(MXN|COP|CLP|ARS)$/.test(monedaRef)) {
      patronesPrecio.push(`\\b${monedaRef}\\b`)
    }
  }

  return {
    marca,
    producto: [...productoSet],
    precioRegex: patronesPrecio.length ? new RegExp(patronesPrecio.join('|'), 'i') : null,
  }
}

/** Detecta coincidencias de marca, vocabulario competidor o precio de referencia dentro de un texto/código. */
export function detectarFugasTexto(texto: string, prohibidos: TerminosProhibidos): string[] {
  const hallados = new Set<string>()
  const limpio = norm(texto)

  for (const m of prohibidos.marca) {
    const re = m.includes('.')
      ? new RegExp(escaparRegex(m), 'i')
      : new RegExp(`(?<![a-z0-9])${escaparRegex(m)}(?![a-z0-9])`, 'i')
    if (re.test(limpio)) hallados.add(m)
  }
  for (const p of prohibidos.producto) {
    const re = new RegExp(`(?<![a-z0-9])${escaparRegex(p)}(?![a-z0-9])`, 'i')
    if (re.test(limpio)) hallados.add(p)
  }
  if (prohibidos.precioRegex) {
    const pm = texto.match(prohibidos.precioRegex)
    if (pm?.[0]) hallados.add(pm[0].trim())
  }
  return [...hallados]
}

/**
 * Sanitiza `htmlEsqueleto` antes de enviarlo al generador de Liquid:
 * - Reemplaza texto visible del competidor por marcadores de longitud (`[texto ~Nc]`).
 * - Reemplaza nombres de marca en `class`/`id` por `sec`.
 * - Vacía atributos `alt` del competidor.
 * Preserva 100 % la estructura DOM, jerarquía y atributos `data-layout`, `data-w`, `data-h`.
 */
export function sanitizarEsqueletoParaPrompt(htmlEsqueleto: string, marcasProhibidas: string[]): string {
  if (!htmlEsqueleto) return ''
  let out = htmlEsqueleto

  // Vaciar alt="..." del competidor
  out = out.replace(/\balt\s*=\s*"[^"]*"/gi, 'alt=""')

  // Reemplazar texto entre etiquetas `>texto<` por marcador de longitud
  out = out.replace(/>([^<>]+)</g, (full, txt: string) => {
    const t = txt.trim()
    if (!t) return full
    return `>[texto ~${t.length}c]<`
  })

  // Neutralizar marca en atributos class/id
  for (const raw of marcasProhibidas) {
    const m = raw.trim().toLowerCase()
    if (!m || m.includes('.') || m.length < 4) continue
    const re = new RegExp(escaparRegex(m), 'gi')
    out = out.replace(/\b(class|id)\s*=\s*"([^"]*)"/gi, (_full, attr: string, val: string) => {
      return `${attr}="${val.replace(re, 'sec')}"`
    })
  }

  return out
}

interface Hsl {
  h: number
  s: number
  l: number
}

function hexAHsl(hex: string): Hsl | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim())
  if (!m) return null
  const r = parseInt(m[1], 16) / 255
  const g = parseInt(m[2], 16) / 255
  const b = parseInt(m[3], 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return { h: 0, s: 0, l }
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6
  else if (max === g) h = ((b - r) / d + 2) / 6
  else h = ((r - g) / d + 4) / 6
  return { h: h * 360, s, l }
}

const distHue = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360
  return d > 180 ? 360 - d : d
}

const esCromatico = (hsl: Hsl | null): hsl is Hsl =>
  Boolean(hsl && hsl.s >= 0.25 && hsl.l >= 0.06 && hsl.l <= 0.95)

/**
 * Detecta colores hex cromáticos filtrados desde la paleta de la página de referencia
 * cuando el usuario eligió `estiloPaleta: 'marca'`.
 */
export function detectarColoresDeReferencia(
  texto: string,
  opts: {
    estiloPaleta: EstiloPaleta
    acentoRef: string | null
    ctaRef: string | null
    sistemaVisual: Pick<SistemaVisual, 'acento' | 'ctaFondo'>
  },
): string[] {
  if (opts.estiloPaleta !== 'marca') return []

  const acentosUser = [hexAHsl(opts.sistemaVisual.acento), hexAHsl(opts.sistemaVisual.ctaFondo)].filter(esCromatico)
  if (!acentosUser.length) return []

  const acentosRef = [
    opts.acentoRef ? hexAHsl(opts.acentoRef) : null,
    opts.ctaRef ? hexAHsl(opts.ctaRef) : null,
  ]
    .filter(esCromatico)
    .filter((ref) => acentosUser.every((u) => distHue(ref.h, u.h) >= 40))

  if (!acentosRef.length) return []

  const encontrados = new Set<string>()
  const hexes = texto.match(/#[0-9a-fA-F]{6}\b/g) ?? []
  for (const h of hexes) {
    const up = h.toUpperCase()
    const hsl = hexAHsl(up)
    if (!esCromatico(hsl)) continue
    const cercaRef = acentosRef.some((ref) => distHue(hsl.h, ref.h) <= 35)
    const lejosUser = acentosUser.every((u) => distHue(hsl.h, u.h) >= 45)
    if (cercaRef && lejosUser) encontrados.add(up)
  }
  return [...encontrados]
}
