import { NextRequest, NextResponse } from 'next/server'
import { borrar, obtener } from '@/lib/video-ads/sesiones'
import { contexto, fallo, noAuth, usuario, type P } from '../_lib'

// GET    → { sesion }   (lo que relee la vista mientras algo avanza)
// DELETE → { ok }       (historial: eliminar)

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(_req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  try {
    return NextResponse.json({ sesion: await obtener(contexto(uid), id) })
  } catch (e) {
    return fallo('GET video', e, 'No pudimos abrir este video. Recarga la página.')
  }
}

export async function DELETE(_req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  try {
    await borrar(uid, id)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return fallo('DELETE video', e, 'No pudimos eliminar este video. Vuelve a intentarlo.')
  }
}
