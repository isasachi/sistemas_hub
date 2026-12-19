// Piezas compartidas por las rutas de la vista nueva de video (`videos/*`). Las rutas son DELGADAS:
// validan el request, llaman a `lib/video-ads/sesiones.ts` y responden.
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { lanzar } from '@/lib/video-ads/lanzar'
import { VideoError, type Ctx } from '@/lib/video-ads/sesiones'
import { readUserId } from '@/lib/product-hunter/session'
import { VIDEO_DURACIONES, VIDEO_VOCES } from '@/lib/video-ads/plantillas'

export const noAuth = () => NextResponse.json({ error: 'Inicia sesión para crear tu video.' }, { status: 401 })

export const usuario = () => readUserId()

export const contexto = (userId: string): Ctx => ({ userId, lanzar })

export async function cuerpo<T>(req: NextRequest, schema: z.ZodType<T>): Promise<{ ok: true; data: T } | { ok: false; res: NextResponse }> {
  let raw: unknown
  try { raw = await req.json() } catch {
    return { ok: false, res: NextResponse.json({ error: 'Petición inválida. Recarga la página.' }, { status: 400 }) }
  }
  const p = schema.safeParse(raw)
  if (!p.success) return { ok: false, res: NextResponse.json({ error: 'Faltan datos o no son válidos. Recarga la página y vuelve a intentarlo.' }, { status: 400 }) }
  return { ok: true, data: p.data }
}

/** Un `VideoError` va al usuario tal cual; cualquier otra cosa es un 500 con mensaje en dos partes. */
export function fallo(where: string, e: unknown, msg = 'Algo falló de nuestro lado. Vuelve a intentarlo en un momento.') {
  if (e instanceof VideoError) return NextResponse.json(e.body, { status: e.status })
  console.error(`[generador-video-ads ${where}]`, e)
  return NextResponse.json({ error: msg }, { status: 500 })
}

export const EntradaSchema = z.object({
  angulo: z.string().max(300),
  problema: z.string().max(600),
  restricciones: z.string().max(600),
  duracion: z.enum(VIDEO_DURACIONES).optional(),
  voz: z.enum(VIDEO_VOCES).optional(),
})

export type P = { params: Promise<{ id: string }> }
