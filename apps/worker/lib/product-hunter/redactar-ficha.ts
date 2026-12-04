import { z } from 'zod'
import fs from 'fs'
import path from 'path'
import type { EntradaRedaccion } from '@ph/shared/redaccion-ficha'

export type { EntradaRedaccion } from '@ph/shared/redaccion-ficha'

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
// El mismo tipo que verifica `@ph/shared/redaccion-ficha`.
const _mismoTipo: FichaRedactada extends import('@ph/shared/redaccion-ficha').FichaRedactada ? true : never = true
void _mismoTipo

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
// Vive en `@ph/shared/redaccion-ficha` (2026-11-13): la web la usa igual al rellenar una ficha
// desde la página del producto.
export { limpiarNombre, nombreVerificado, verificarRedaccion } from '@ph/shared/redaccion-ficha'
