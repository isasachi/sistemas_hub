import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { actual, cuenta, listar, prepararReferencia } from '@/lib/video-ads/sesiones'
import { nombresDeFichas } from '@/lib/fichas/db'
import { contexto, cuerpo, EntradaSchema, fallo, noAuth, usuario } from './_lib'

// Los videos de la vista nueva (`video_sessions` con `ficha_id`).
//
// GET  ?cuenta=1            → { cuenta: VideoCuenta }
// GET  ?fichaId=…&actual=1  → { sesion: VideoSesion | null }
// GET  ?fichaId=…&limit=…   → { videos: [...] }   (historial; sin fichaId = todas)
// POST { fichaId, base, nombre, mimeType, meta, entrada } → { sesion, subida }
//      Prepara la subida de una referencia: el navegador hace PUT a `subida.signedUrl` (el body de
//      una función de Vercel está topado en 4,5 MB) y después confirma en `/videos/:id/referencia`.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(req: NextRequest) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const sp = req.nextUrl.searchParams
  const fichaId = sp.get('fichaId')
  try {
    if (sp.get('cuenta')) return NextResponse.json({ cuenta: await cuenta(uid) })
    if (sp.get('actual')) return NextResponse.json({ sesion: fichaId ? await actual(contexto(uid), fichaId) : null })
    const limit = Math.min(100, Math.max(1, Number(sp.get('limit')) || 50))
    const videos = await listar(uid, fichaId, limit)
    const nombres = await nombresDeFichas(uid, [...new Set(videos.map((v) => v.sesion.fichaId))])
    return NextResponse.json({ videos: videos.map((v) => ({ ...v, fichaNombre: nombres.get(v.sesion.fichaId) ?? null })) })
  } catch (e) {
    return fallo('GET videos', e, 'No pudimos cargar tus videos. Recarga la página.')
  }
}

const Body = z.object({
  fichaId: z.string().uuid(),
  base: z.string().uuid().nullable(),
  nombre: z.string().max(300),
  mimeType: z.string().max(100),
  meta: z.object({ duracionSeg: z.number(), ancho: z.number(), alto: z.number() }).nullable(),
  entrada: EntradaSchema,
})

export async function POST(req: NextRequest) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const b = await cuerpo(req, Body)
  if (!b.ok) return b.res
  try {
    return NextResponse.json(await prepararReferencia(contexto(uid), b.data))
  } catch (e) {
    return fallo('POST videos', e, 'No pudimos preparar la subida. Vuelve a intentarlo.')
  }
}
