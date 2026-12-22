import { NextRequest, NextResponse } from 'next/server'
import { borrarRebranding, obtenerRebranding } from '@/lib/branding/rebranding'
import { fallo, noAuth, usuario } from '../../_lib'

// GET    → { rebranding }   (lo que relee la vista mientras hay una generación en curso)
// DELETE → { ok: true }

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type P = { params: Promise<{ id: string }> }

export async function GET(_req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  try {
    return NextResponse.json({ rebranding: await obtenerRebranding(uid, id) })
  } catch (e) {
    return fallo('GET rebranding', e, 'No pudimos abrir este rebranding. Recarga la página.')
  }
}

export async function DELETE(_req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  try {
    await borrarRebranding(uid, id)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return fallo('DELETE rebranding', e, 'No pudimos borrar este rebranding. Vuelve a intentarlo.')
  }
}
