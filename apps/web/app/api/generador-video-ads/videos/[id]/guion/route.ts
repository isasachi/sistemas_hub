import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { guardarGuion } from '@/lib/video-ads/sesiones'
import { contexto, cuerpo, fallo, noAuth, usuario, type P } from '../../_lib'

// PATCH { clips } → { sesion }   Lo que se DICE, editado a mano (lo que SE VE no se edita).

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const Toma = z.object({ n: z.number().int(), indice: z.number().int().min(0), dice: z.string().max(2000), seVe: z.string().max(4000) })
const Body = z.object({
  clips: z.array(z.object({ n: z.number().int(), duracionSeg: z.number(), tomas: z.array(Toma).max(100) })).max(40),
})

export async function PATCH(req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  const b = await cuerpo(req, Body)
  if (!b.ok) return b.res
  try {
    return NextResponse.json({ sesion: await guardarGuion(contexto(uid), id, b.data.clips) })
  } catch (e) {
    return fallo('PATCH guion', e, 'No pudimos guardar el guion. Vuelve a intentarlo.')
  }
}
