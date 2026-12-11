import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { guardarMontaje } from '@/lib/video-ads/sesiones'
import { MontajeSchema } from '@/lib/video-ads/montaje'
import { contexto, cuerpo, fallo, noAuth, usuario, type P } from '../../_lib'

// PUT { montaje } → { sesion }   El orden y los recortes del video final (editor). No gasta.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const Body = z.object({ montaje: MontajeSchema })

export async function PUT(req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  const b = await cuerpo(req, Body)
  if (!b.ok) return b.res
  try {
    return NextResponse.json({ sesion: await guardarMontaje(contexto(uid), id, b.data.montaje) })
  } catch (e) {
    return fallo('PUT montaje', e, 'No pudimos guardar el montaje. Vuelve a intentarlo.')
  }
}
