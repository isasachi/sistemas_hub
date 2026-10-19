import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { confirmarReferencia } from '@/lib/video-ads/sesiones'
import { contexto, cuerpo, fallo, noAuth, usuario, type P } from '../../_lib'

// POST { url } → { sesion }   La referencia ya subió al bucket: arranca el desglose (workflow).

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const Body = z.object({ url: z.string().url().max(1000) })

export async function POST(req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  const b = await cuerpo(req, Body)
  if (!b.ok) return b.res
  try {
    return NextResponse.json({ sesion: await confirmarReferencia(contexto(uid), id, b.data.url) })
  } catch (e) {
    return fallo('POST referencia', e, 'No pudimos empezar el desglose. Vuelve a subir el video.')
  }
}
