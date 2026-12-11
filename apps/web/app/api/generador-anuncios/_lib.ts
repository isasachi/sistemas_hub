// Piezas compartidas por las rutas del generador de anuncios. Las rutas son DELGADAS: validan el
// request, llaman a `lib/anuncios/lotes.ts` (o `referencia.ts`) y responden. Nada de lógica acá.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { isCategoryId, type CategoryId } from '@ph/shared'
import { AnunciosError } from '@/lib/anuncios/core'
import type { Ctx } from '@/lib/anuncios/cobro'
import { lanzar } from '@/lib/anuncios/lanzar'
import { currentCreditOwner } from '@/lib/credits'
import { readUserId } from '@/lib/product-hunter/session'

export const noAuth = () => NextResponse.json({ error: 'Inicia sesión para generar anuncios.' }, { status: 401 })

/** La identidad de esta request, o null. */
export const usuario = () => readUserId()

/** Identidad + quién paga + el lanzador de workflows. El `owner` se resuelve acá, con las cookies de la request. */
export async function contexto(userId: string): Promise<Ctx> {
  return { userId, owner: await currentCreditOwner(), lanzar }
}

/** El cuerpo JSON validado, o una respuesta 400 lista. */
export async function cuerpo<T>(req: NextRequest, schema: z.ZodType<T>): Promise<{ ok: true; data: T } | { ok: false; res: NextResponse }> {
  let raw: unknown
  try { raw = await req.json() } catch {
    return { ok: false, res: NextResponse.json({ error: 'Petición inválida. Recarga la página.' }, { status: 400 }) }
  }
  const p = schema.safeParse(raw)
  if (!p.success) return { ok: false, res: NextResponse.json({ error: 'Faltan datos o no son válidos. Recarga la página y vuelve a intentarlo.' }, { status: 400 }) }
  return { ok: true, data: p.data }
}

/** Un `AnunciosError` va al usuario tal cual; cualquier otra cosa es un 500 con mensaje en dos partes. */
export function fallo(where: string, e: unknown, msg = 'Algo falló de nuestro lado. Vuelve a intentarlo en un momento.') {
  if (e instanceof AnunciosError) return NextResponse.json(e.body, { status: e.status })
  console.error(`[generador-anuncios ${where}]`, e)
  return NextResponse.json({ error: msg }, { status: 500 })
}

export const EntradaSchema = z.discriminatedUnion('modo', [
  z.object({
    modo: z.literal('plantilla'),
    plantillaId: z.string().min(1).max(40),
    oferta: z.object({ descuento: z.string().max(60), regalos: z.string().max(60) }),
    cantidad: z.number().int().min(1).max(4),
    relacion: z.enum(['4:5', '1:1', '9:16']).optional(),
  }),
  z.object({
    modo: z.literal('sin_base'),
    nicho: z.string().refine(isCategoryId).transform((v) => v as CategoryId),
    conciencia: z.enum(['frio', 'tibio', 'caliente']),
    angulo: z.string().max(160).nullable(),
    cantidad: z.union([z.literal(3), z.literal(6), z.literal(9)]),
    relacion: z.enum(['4:5', '1:1', '9:16']).optional(),
  }),
  z.object({
    modo: z.literal('referencia'),
    referenciaUrl: z.string().url().max(600),
  }),
])
