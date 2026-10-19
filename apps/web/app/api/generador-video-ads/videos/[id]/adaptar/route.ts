import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { adaptar } from '@/lib/video-ads/sesiones'
import { contexto, cuerpo, EntradaSchema, fallo, noAuth, usuario, type P } from '../../_lib'

// POST { entrada } → { sesion }   Escribe el guion (no gasta). Corre en un workflow; la vista relee.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const Body = z.object({ entrada: EntradaSchema })

export async function POST(req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  const b = await cuerpo(req, Body)
  if (!b.ok) return b.res
  try {
    return NextResponse.json({ sesion: await adaptar(contexto(uid), id, b.data.entrada) })
  } catch (e) {
    return fallo('POST adaptar', e, 'No pudimos empezar a escribir el guion. Vuelve a intentarlo.')
  }
}
