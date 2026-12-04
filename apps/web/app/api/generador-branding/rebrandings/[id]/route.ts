import { NextRequest, NextResponse } from 'next/server'
import { obtenerRebranding } from '@/lib/branding/rebranding'
import { fallo, noAuth, usuario } from '../../_lib'

// GET → { rebranding }   (lo que relee la vista mientras hay una generación en curso)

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
