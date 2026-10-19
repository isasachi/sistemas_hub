import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { confirmarPersonaje, prepararPersonaje } from '@/lib/video-ads/sesiones'
import { contexto, cuerpo, fallo, noAuth, usuario, type P } from '../../_lib'

// POST { mimeType } → { subida }   Firma la subida de la foto del personaje (PUT directo al bucket).
// POST { url }      → { sesion }   La foto ya subió: se construye el avatar (o queda en cola si el
//                                  desglose todavía corre).

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const Body = z.union([z.object({ mimeType: z.string().max(100) }), z.object({ url: z.string().url().max(1000) })])

export async function POST(req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  const b = await cuerpo(req, Body)
  if (!b.ok) return b.res
  try {
    if ('mimeType' in b.data) return NextResponse.json({ subida: await prepararPersonaje(contexto(uid), id, b.data.mimeType) })
    return NextResponse.json({ sesion: await confirmarPersonaje(contexto(uid), id, b.data.url) })
  } catch (e) {
    return fallo('POST personaje', e, 'No pudimos subir la foto del personaje. Vuelve a intentarlo.')
  }
}
