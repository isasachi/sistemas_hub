// Piezas compartidas por las rutas de la herramienta de landing (`landings/*`). Las rutas son
// DELGADAS: validan el request, llaman a `lib/landing-v2/landings.ts` y responden.
import { NextResponse, type NextRequest } from 'next/server'
import type { z } from 'zod'
import { currentCreditOwner } from '@/lib/credits'
import { lanzar } from '@/lib/landing-v2/lanzar'
import { LandingError, type Ctx } from '@/lib/landing-v2/landings'
import { DocumentError } from '@/lib/landing-v2/document'
import { readUserId } from '@/lib/product-hunter/session'

export const noAuth = () => NextResponse.json({ error: 'Inicia sesión para armar tu landing.' }, { status: 401 })

export const usuario = () => readUserId()

/** Identidad + quién paga + el lanzador de workflows. El `owner` se resuelve acá, con las cookies. */
export async function contexto(userId: string): Promise<Ctx> {
  return { userId, owner: await currentCreditOwner(), lanzar }
}

export async function cuerpo<T>(req: NextRequest, schema: z.ZodType<T>): Promise<{ ok: true; data: T } | { ok: false; res: NextResponse }> {
  let raw: unknown
  try { raw = await req.json() } catch {
    return { ok: false, res: NextResponse.json({ error: 'Petición inválida. Recarga la página.' }, { status: 400 }) }
  }
  const p = schema.safeParse(raw)
  if (!p.success) return { ok: false, res: NextResponse.json({ error: 'Faltan datos o no son válidos. Revisa el panel y vuelve a intentarlo.' }, { status: 400 }) }
  return { ok: true, data: p.data }
}

/** Un error del usuario va tal cual; cualquier otra cosa es un 500 con mensaje en dos partes. */
export function fallo(where: string, e: unknown, msg = 'Algo falló de nuestro lado. Vuelve a intentarlo en un momento.') {
  if (e instanceof LandingError) return NextResponse.json(e.body, { status: e.status })
  if (e instanceof DocumentError) return NextResponse.json({ error: e.message }, { status: 400 })
  console.error(`[generador-landing ${where}]`, e)
  return NextResponse.json({ error: msg }, { status: 500 })
}
