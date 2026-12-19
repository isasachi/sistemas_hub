// Helpers compartidos por las rutas API de `clonador-product-page`.
import { NextResponse, type NextRequest } from 'next/server'
import type { z } from 'zod'
import { lanzar } from '@/lib/clonador/lanzar'
import { ClonadorError, type Ctx } from '@/lib/clonador/sesiones'
import { readUserId } from '@/lib/product-hunter/session'

export const noAuth = () =>
  NextResponse.json({ error: 'Inicia sesión para clonar una landing de producto.' }, { status: 401 })

export const usuario = () => readUserId()

export const contexto = (userId: string): Ctx => ({ userId, lanzar })

export async function cuerpo<T>(
  req: NextRequest,
  schema: z.ZodType<T>,
): Promise<{ ok: true; data: T } | { ok: false; res: NextResponse }> {
  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    return { ok: false, res: NextResponse.json({ error: 'Petición inválida. Recarga la página.' }, { status: 400 }) }
  }
  const p = schema.safeParse(raw)
  if (!p.success) {
    return {
      ok: false,
      res: NextResponse.json({ error: 'Faltan datos o no son válidos. Revisa los campos y vuelve a intentarlo.' }, { status: 400 }),
    }
  }
  return { ok: true, data: p.data }
}

export function fallo(where: string, e: unknown, msg = 'Algo falló de nuestro lado. Vuelve a intentarlo en un momento.') {
  if (e instanceof ClonadorError) return NextResponse.json(e.body, { status: e.status })
  console.error(`[clonador-product-page ${where}]`, e)
  return NextResponse.json({ error: msg }, { status: 500 })
}

export type P = { params: Promise<{ id: string }> }
export type PA = { params: Promise<{ id: string; assetId: string }> }
