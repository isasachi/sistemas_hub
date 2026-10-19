// Piezas compartidas por las rutas de la herramienta nueva de branding (`marcas/*`, `nombres`). Las
// rutas son DELGADAS: validan el request, llaman a `lib/branding/marcas.ts` y responden.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { BrandingError, type Ctx } from '@/lib/branding/marcas'
import { lanzar } from '@/lib/branding/lanzar'
import { currentCreditOwner } from '@/lib/credits'
import { readUserId } from '@/lib/product-hunter/session'

export const noAuth = () => NextResponse.json({ error: 'Inicia sesión para crear tu marca.' }, { status: 401 })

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
  if (!p.success) return { ok: false, res: NextResponse.json({ error: 'Faltan datos o no son válidos. Recarga la página y vuelve a intentarlo.' }, { status: 400 }) }
  return { ok: true, data: p.data }
}

/** Un `BrandingError` va al usuario tal cual; cualquier otra cosa es un 500 con mensaje en dos partes. */
export function fallo(where: string, e: unknown, msg = 'Algo falló de nuestro lado. Vuelve a intentarlo en un momento.') {
  if (e instanceof BrandingError) return NextResponse.json(e.body, { status: e.status })
  console.error(`[generador-branding ${where}]`, e)
  return NextResponse.json({ error: msg }, { status: 500 })
}

export const BriefSchema = z.object({
  nombre: z.string().max(80),
  vibras: z.array(z.string().max(40)).max(10),
  estilos: z.array(z.string().max(40)).max(10),
})
