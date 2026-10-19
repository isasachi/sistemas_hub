// VEREDICTO HÍBRIDO (Fase 1, decisiones del dueño del 2026-10-16 — ver agents/buscador-productos.md,
// "Veredicto híbrido"). Sobre los productos que pasan el código (share, muestra, lista negra):
//
//   1. filtro "no es físico"   — clasificador sobre el embedding, punto 98 % de precisión
//   2. filtro "fuera del nicho" — vecinos del MISMO nicho (aprobados vs descartados por el LLM),
//                                 punto 97 % (era 98 %, que solo descartaba el 5 %; 2026-10-18). Solo con
//                                 HISTORIA_MIN (≥5 aprobados y ≥3 fuera): con menos se equivoca más
//   3. el LLM para el SELLO, con un tope DINÁMICO (`topeSello`): todo lo que el nicho tiene sin
//      juzgar, de TOPE_MIN a TOPE_MAX por corrida (2026-10-19)
//   4. el resto: gpt-5.4-nano redacta nombre y descripción (verificado en la Fase 0), con un guard
//      de nombre en código
//
// Este módulo es PURO salvo `redactarConNano`: los umbrales vienen del artefacto entrenado
// (`veredicto-modelo.json`, lo escribe `scripts/entrenar-veredicto.ts`).
import fs from 'node:fs'
import path from 'node:path'

import { sigmoide, type Logistica } from './clasificador'
import { cos } from './embeddings'

const K_VECINOS = 3

/**
 * El tope del LLM por corrida de un nicho: lo que tiene SIN JUZGAR, entre TOPE_MIN y TOPE_MAX
 * (decisión del dueño del 2026-10-19, `scripts/probe-historia-nicho.ts`). Se regula solo: como lo
 * juzgado no se vuelve a juzgar, el primer barrido cubre el nicho (~60 candidatos de mediana) y los
 * siguientes solo pagan lo nuevo (en "bajar de peso", 25 productos nuevos de 192). Con un tope fijo
 * de 12 el nicho no se cubría nunca y la historia del filtro de nicho no crecía: el LLM aprueba el
 * 7 % de mediana por nicho, así que juntar 5 aprobados con 12 por barrido llevaba meses.
 * TOPE_MAX acota el peor caso de tiempo y de costo de UNA corrida (80 × ~$0,00045).
 */
export const TOPE_MIN = 10
export const TOPE_MAX = 80
export const topeSello = (sinJuzgar: number) => Math.max(TOPE_MIN, Math.min(TOPE_MAX, sinJuzgar))

/**
 * La historia mínima para aplicar el filtro de nicho. Simulado sobre los nichos con mucha historia
 * (`probe-historia-nicho.ts`, umbral publicado): con 1–2 aprobados el descarte acierta el 88–92 %
 * y llega a tirar el 12 % de los buenos; con ≥5 aprobados y ≥3 fuera acierta el 95–100 %. Los
 * aprobados dan la precisión; los fuera, el recall.
 */
export const HISTORIA_MIN = { aprobados: 5, fuera: 3 }

// ─── El artefacto entrenado ──────────────────────────────────────────────────

export interface ModeloVeredicto {
  modelo: string
  entrenado: string
  fisico: Logistica & { umbral: number; precision: number; recallCv: number }
  nicho: { k: number; umbral: number; precision: number; recallCv: number }
  n: { aprobado: number; fuera: number; nofisico: number }
}

// Relativa al cwd del worker (apps/worker), como los prompts de lib/prompts.
export const RUTA_MODELO = path.join(process.cwd(), 'lib/product-hunter/veredicto-modelo.json')

let cache: ModeloVeredicto | null = null
export function cargarModelo(): ModeloVeredicto {
  cache ??= JSON.parse(fs.readFileSync(RUTA_MODELO, 'utf8')) as ModeloVeredicto
  return cache
}

// ─── Los dos filtros ─────────────────────────────────────────────────────────

/** Probabilidad de que NO sea un producto físico. */
export const pNoFisico = (m: ModeloVeredicto, v: Float32Array) => sigmoide(m.fisico, v)

const topk = (xs: number[], k: number) => {
  const s = [...xs].sort((a, b) => b - a).slice(0, k)
  return s.reduce((a, b) => a + b, 0) / s.length
}

/**
 * Parecido a lo APROBADO del nicho menos parecido a lo DESCARTADO por el modelo en el nicho (top-k).
 * null = el nicho no tiene historia de los dos lados: el filtro no aplica. Los vecinos del mismo
 * anunciante se excluyen (repiten el copy y se "reconocerían": la fuga medida en la Fase 0).
 */
export function puntajeNicho(
  v: Float32Array, pageId: string,
  historia: { v: Float32Array; pageId: string; aprobado: boolean }[], k = K_VECINOS,
): number | null {
  const otros = historia.filter((h) => h.pageId !== pageId)
  const ap = otros.filter((h) => h.aprobado).map((h) => cos(v, h.v))
  const fu = otros.filter((h) => !h.aprobado).map((h) => cos(v, h.v))
  return ap.length && fu.length ? topk(ap, k) - topk(fu, k) : null
}

/** Las notas de un descarte por FILTRO empiezan así: `juicio.ts` las distingue de un juicio del LLM. */
export const PREFIJO_FILTRO = 'filtro:'

export function filtrar(m: ModeloVeredicto, pNo: number, nicho: number | null): string | null {
  if (pNo >= m.fisico.umbral) return `${PREFIJO_FILTRO} no es producto físico (p=${pNo.toFixed(2)})`
  if (nicho !== null && nicho <= m.nicho.umbral) return `${PREFIJO_FILTRO} fuera del nicho (vecinos ${nicho.toFixed(3)})`
  return null
}

// ─── A quién se le gasta el LLM ──────────────────────────────────────────────

/**
 * Los candidatos al sello: los de más anuncios estimados entre los que pasaron los filtros y NO
 * tienen ya un juicio del LLM (ese se conserva igual — `conservaJuicio` —, re-juzgarlo sería pagar
 * dos veces lo mismo). Devuelve sus índices.
 */
export function elegirParaSello<T extends { estimado: number; yaJuzgado: boolean }>(cs: T[], tope: number): number[] {
  return cs.map((c, i) => [c, i] as const).filter(([c]) => !c.yaJuzgado)
    .sort((a, b) => b[0].estimado - a[0].estimado).slice(0, tope).map(([, i]) => i)
}

// ─── La redacción con nano ───────────────────────────────────────────────────

const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim()
// Un eslogan de venta en cualquier lugar del nombre ("90 DÍAS GARANTÍA REEMBOLSO", medido en la
// primera corrida de la Fase 1): eso no nombra un producto.
// También en inglés: "Firm Body or Money Back" (primera corrida real en el VPS, 2026-10-19).
const ESLOGAN = /\b(garantia|reembolso|gratis|descuento|oferta|off|envio|contra entrega|money back|refund|guarantee|free shipping|free|sale|discount|today only|limited)\b/
// Un botón o el gancho del anuncio ("Empieza tu cambio"), en español o en inglés.
const CTA = /^(ver|comprar|compra|pide|pidelo|obt[eé]n|chatea|haz|click|clic|welcome|oferta|promo|env[ií]o|paga|pagas|ordena|lo quiero|m[aá]s info|descubre|aprovecha|empieza|comienza|recibe|reclama|llevate|prueba|shop|buy|get|order|try|chat)\b/i

/**
 * El nombre que vuelve de nano, o null. Medido en la Fase 0: los ~10/50 nombres malos eran el slug de
 * la URL tal cual ("crema-baba-de-caracol", "welcome-offer-1", "/send") o un botón ("Ver catálogo").
 * El slug se arregla (guiones → espacios, mayúscula inicial); una ruta o un botón se descartan.
 */
export function guardNombre(nombre: string, fuente: string): string | null {
  let n = nombre.trim().replace(/^["“']|["”']$/g, '')
  if (!n || n.startsWith('/') || /^[a-z0-9-]+-\d+$/i.test(n)) return null
  if (/^[\p{Ll}\d]+(-[\p{Ll}\d]+)+$/u.test(n)) n = n.replace(/-/g, ' ')
  if (CTA.test(norm(n)) || ESLOGAN.test(norm(n))) return null
  if (n === n.toLowerCase()) n = n.charAt(0).toUpperCase() + n.slice(1)
  // Tiene que salir del anuncio: al menos la mitad de sus palabras de 4+ letras están en el texto.
  const src = norm(fuente), ps = norm(n).split(' ').filter((p) => p.length >= 4)
  if (!ps.length || ps.filter((p) => src.includes(p)).length / ps.length < 0.5) return null
  return n.slice(0, 80)
}

/** La descripción, o null si trae cifras que el anuncio no tiene o no es una frase. */
export function guardDescripcion(desc: string, fuente: string): string | null {
  const d = desc.trim()
  if (d.length < 12) return null
  const src = norm(fuente)
  if (!(d.match(/\d+/g) ?? []).every((n) => src.includes(n))) return null
  return d.slice(0, 220)
}

const SISTEMA_NANO = [
  'Extraes el nombre de un producto y una descripción corta a partir de un anuncio.',
  'Responde SOLO con JSON: {"nombre": "...", "descripcion": "..."}',
  'nombre: 2 a 6 palabras, el producto tal como lo nombra el anuncio. Sin el nombre de la tienda, sin precios, sin emojis. Nunca el texto de un botón ni el slug de la URL tal cual.',
  'descripcion: una frase de 10 a 20 palabras que diga qué es y para qué sirve, usando SOLO lo que dice el anuncio. No inventes cifras, plazos ni promesas.',
  'Español neutro.',
].join('\n')

export const MODELO_NANO = 'gpt-5.4-nano'
export const usoNano = { llamadas: 0, fallidas: 0 }

/**
 * Nombre y descripción por gpt-5.4-nano, ya pasados por los guards. Tira solo si la API falla
 * (el caller decide degradar); un JSON malo o un guard que no pasa devuelve campos null.
 */
export async function redactarConNano(c: { niche: string; titulo: string | null; cuerpo: string | null; url: string | null }): Promise<{ nombre: string | null; descripcion: string | null }> {
  const key = process.env.OPENAI_API_KEY
  if (!key || key.startsWith('sk-...')) throw new Error('falta OPENAI_API_KEY real')
  let ruta = ''
  try { ruta = c.url ? decodeURIComponent(new URL(c.url).pathname) : '' } catch { /* url rara */ }
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: MODELO_NANO,
      messages: [
        { role: 'system', content: SISTEMA_NANO },
        { role: 'user', content: `Nicho: ${c.niche}\nURL: ${ruta}\nTítulo: ${c.titulo ?? ''}\nTexto: ${(c.cuerpo ?? '').replace(/\s+/g, ' ').slice(0, 600)}` },
      ],
      response_format: { type: 'json_object' },
    }),
    signal: AbortSignal.timeout(30_000),
  })
  const body = (await res.json().catch(() => ({}))) as { choices?: { message?: { content?: string } }[]; error?: { message?: string } }
  // El status en el mensaje: `esFalloDeApi` (scan-verify.ts) lo reconoce por `openai 429:`.
  if (!res.ok || body.error) throw new Error(`openai ${res.status}: ${body.error?.message ?? 'error'}`)
  usoNano.llamadas++
  let o: { nombre?: unknown; descripcion?: unknown } = {}
  try { o = JSON.parse(body.choices?.[0]?.message?.content ?? '{}') } catch { usoNano.fallidas++ }
  const fuente = [c.titulo, c.cuerpo, ruta].filter(Boolean).join(' ')
  return {
    nombre: typeof o.nombre === 'string' ? guardNombre(o.nombre, fuente) : null,
    descripcion: typeof o.descripcion === 'string' ? guardDescripcion(o.descripcion, fuente) : null,
  }
}
