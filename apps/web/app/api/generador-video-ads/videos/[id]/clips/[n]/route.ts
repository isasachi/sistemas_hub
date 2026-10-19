import { NextRequest, NextResponse } from 'next/server'
import { reintentarClip } from '@/lib/video-ads/sesiones'
import { contexto, fallo, noAuth, usuario } from '../../../_lib'

// POST → { sesion }   Reintenta (o rehace) UN clip. Gasta un render en la cuenta de KIE del usuario.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string; n: string }> }) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id, n } = await params
  try {
    return NextResponse.json({ sesion: await reintentarClip(contexto(uid), id, Number(n)) })
  } catch (e) {
    return fallo('POST clip', e, 'No pudimos relanzar este clip. Vuelve a intentarlo.')
  }
}
