// La VERIFICACIÓN de una ficha redactada desde la página de un producto: el modelo redacta, el
// código verifica. La usan el worker (`redactar-ficha.ts`, fichas del buscador) y la web
// (`lib/fichas/pagina.ts`, "Rellenar desde la página"): el mismo criterio para las dos.
//
// Puro (sin red ni modelo). No va en el barrel: se importa como `@ph/shared/redaccion-ficha`.
import type { LecturaTienda } from './tienda'

export interface FichaRedactada {
  nombre: string
  problema: string
  beneficios: string[]
  publico: string
}

export interface EntradaRedaccion {
  tienda: LecturaTienda
  /** URL de la página del producto: su slug suele ser el nombre limpio. */
  url: string
  nicho: string
  anuncio: { nombre: string | null; titulo: string | null; cuerpo: string | null }
}

const PROMO = /\b(env[ií]o gratis|gratis|oferta|promo(ci[oó]n)?|descuento|2x1|3x2|\d+\s*%\s*(off|dto)?|paga al recibir|contraentrega|nuevo|original)\b/gi

/** El nombre de la tienda sin marca de tienda, emojis, símbolos ni promociones. */
export function limpiarNombre(s: string): string {
  let t = s.replace(/\p{Extended_Pictographic}|[\u{FE0F}\u{200D}™®©]/gu, ' ')
  // "Producto | Tienda", "Producto – Tienda": la tienda va a la derecha.
  t = t.split(/\s[|–—]\s|\s-\s/)[0]
  t = t.replace(PROMO, ' ').replace(/["“”«»]/g, '').replace(/[:;,.!¡?¿]+\s*$/, '')
  t = t.replace(/\s+/g, ' ').trim()
  if (t.length <= 60) return t
  const corte = t.slice(0, 60)
  return corte.slice(0, corte.lastIndexOf(' ') > 20 ? corte.lastIndexOf(' ') : 60).trim()
}

const VACIAS = new Set(['para', 'con', 'del', 'las', 'los', 'una', 'que', 'por', 'sin', 'tus', 'sus', 'mas', 'muy', 'the', 'and'])

function palabras(s: string): string[] {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9ñ]+/)
    .filter((w) => w.length >= 3 && !VACIAS.has(w))
}

function decodificarUrl(url: string): string {
  try {
    return decodeURIComponent(url)
  } catch {
    return url
  }
}

/**
 * ¿El nombre propuesto sale de lo que se leyó? Al menos el 60 % de sus palabras
 * tiene que aparecer en la tienda (nombre, slug o texto) o en el anuncio. Con
 * menos, el modelo lo inventó y se cae al nombre de la tienda limpio.
 */
export function nombreVerificado(propuesto: string, e: EntradaRedaccion): string {
  const limpio = limpiarNombre(propuesto)
  const p = palabras(limpio)
  const fuente = new Set(
    palabras([e.tienda.nombre, decodificarUrl(e.url), e.tienda.texto, e.anuncio.nombre, e.anuncio.titulo, e.anuncio.cuerpo].filter(Boolean).join(' ')),
  )
  const presentes = p.filter((w) => fuente.has(w) || fuente.has(w.replace(/e?s$/, ''))).length
  if (p.length >= 2 && presentes / p.length >= 0.6) return limpio
  return limpiarNombre(e.tienda.nombre)
}

const frase = (s: string, max: number) => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`
}

/** Lo que se guarda: nombre verificado y largos dentro del schema de la ficha. */
export function verificarRedaccion(r: FichaRedactada, e: EntradaRedaccion): FichaRedactada {
  const beneficios = [...new Set(r.beneficios.map((b) => frase(b, 200)).filter(Boolean))].slice(0, 5)
  return {
    nombre: nombreVerificado(r.nombre, e),
    problema: frase(r.problema, 400),
    beneficios,
    publico: frase(r.publico, 300),
  }
}
