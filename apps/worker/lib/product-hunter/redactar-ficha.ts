import { z } from 'zod'
import fs from 'fs'
import path from 'path'
import type { LecturaTienda } from './tienda'

// Redacta problema, beneficios, público y un nombre genérico desde la tienda del
// anunciante. Una llamada por PRODUCTO (no por usuario: `ph_tiendas` lo cachea
// para todos), solo desde `scripts/completar-fichas.ts`.
//
// ⚠️ MODELO: `gpt-5.6-luna` por OpenAI (decisión del dueño, 2026-10-14), no Haiku.
// Es redacción corta sobre texto ya leído —el caso donde el modelo barato manda,
// igual que el pase de nombres de `nicho-verdict.ts`— y no usa Batches ni
// `cache_control`, que eran lo que justificaba Anthropic en el worker.
//
// El modelo REDACTA, el código VERIFICA: el nombre tiene que salir de lo que se
// leyó (si no, se usa el de la tienda limpio) y los largos se recortan acá.

export const MODELO_FICHA = process.env.PH_FICHA_MODEL ?? 'gpt-5.6-luna'
const TIMEOUT_MS = 60_000

const SYSTEM = fs.readFileSync(path.join(process.cwd(), 'lib/prompts/ficha-desde-tienda.md'), 'utf-8')

const FichaSchema = z.object({
  nombre: z.string(),
  problema: z.string(),
  beneficios: z.array(z.string()),
  publico: z.string(),
})
export type FichaRedactada = z.infer<typeof FichaSchema>

// ⚠️ ESCRITO A MANO, como en `nicho-verdict.ts`: structured outputs de OpenAI
// exige `additionalProperties: false` y todo en `required`. Cada regla va en la
// `description` de SU campo (una regla lejos de su campo es una sugerencia).
const JSON_SCHEMA = {
  name: 'ficha',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['nombre', 'problema', 'beneficios', 'publico'],
    properties: {
      nombre: {
        type: 'string',
        description:
          'Nombre GENÉRICO del producto, de 2 a 6 palabras: qué es y para qué sirve, con las palabras que usa la tienda. Sin la marca de la tienda ni del fabricante, sin emojis, sin promociones.',
      },
      problema: {
        type: 'string',
        description: 'El problema o deseo principal que resuelve, contado desde lo que vive el comprador. Una frase de máximo 25 palabras.',
      },
      beneficios: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Entre 3 y 5 beneficios que la tienda o el anuncio prometen. Cada uno una frase de máximo 12 palabras con un resultado concreto, no una característica técnica.',
      },
      publico: {
        type: 'string',
        description:
          'Quién lo compra: edad aproximada, situación y motivo, en una frase de máximo 25 palabras. Si la tienda no lo dice, dedúcelo del problema.',
      },
    },
  },
} as const

export interface EntradaRedaccion {
  tienda: LecturaTienda
  /** URL de la página del producto: su slug suele ser el nombre limpio. */
  url: string
  nicho: string
  anuncio: { nombre: string | null; titulo: string | null; cuerpo: string | null }
}

export function mensajeDe(e: EntradaRedaccion): string {
  return [
    `Nicho: ${e.nicho}`,
    `URL del producto: ${e.url}`,
    `Nombre en la tienda: ${e.tienda.nombre}`,
    `Texto de la tienda:\n${e.tienda.texto}`,
    `Anuncio — producto identificado: ${e.anuncio.nombre ?? '(sin dato)'}`,
    `Anuncio — título: ${e.anuncio.titulo ?? '(sin dato)'}`,
    `Anuncio — texto:\n${e.anuncio.cuerpo ?? '(sin dato)'}`,
  ].join('\n\n')
}

export async function redactarFicha(e: EntradaRedaccion): Promise<FichaRedactada> {
  const key = process.env.OPENAI_API_KEY
  if (!key || key.startsWith('sk-...')) throw new Error('falta OPENAI_API_KEY real')
  // `fetch` en Node no tiene timeout propio: sin esto una petición colgada
  // detiene la cola entera.
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODELO_FICHA,
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: mensajeDe(e) },
      ],
      response_format: { type: 'json_schema', json_schema: JSON_SCHEMA },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  // El error viene en el CUERPO: `res.ok` solo no alcanza para leer el motivo.
  const j = (await res.json().catch(() => ({}))) as {
    choices?: { message: { content: string | null; refusal?: string | null } }[]
    error?: { message?: string }
  }
  if (j.error || !res.ok) throw new Error(`openai ${res.status}: ${j.error?.message ?? 'error'}`)
  const msg = j.choices?.[0]?.message
  if (msg?.refusal) throw new Error(`openai: se negó (${msg.refusal.slice(0, 120)})`)
  if (!msg?.content) throw new Error('openai: respuesta sin contenido')
  return FichaSchema.parse(JSON.parse(msg.content))
}

// ─── Verificación ────────────────────────────────────────────────────────────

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

/**
 * ¿El nombre propuesto sale de lo que se leyó? Al menos el 60 % de sus palabras
 * tiene que aparecer en la tienda (nombre, slug o texto) o en el anuncio. Con
 * menos, el modelo lo inventó y se cae al nombre de la tienda limpio.
 */
export function nombreVerificado(propuesto: string, e: EntradaRedaccion): string {
  const limpio = limpiarNombre(propuesto)
  const p = palabras(limpio)
  const fuente = new Set(
    palabras([e.tienda.nombre, decodeURIComponent(e.url), e.tienda.texto, e.anuncio.nombre, e.anuncio.titulo, e.anuncio.cuerpo].filter(Boolean).join(' ')),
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
