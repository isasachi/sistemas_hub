import { NextRequest, NextResponse } from 'next/server'
import { rehacerRebranding } from '@/lib/branding/rebranding'
import { contexto, fallo, noAuth, usuario } from '../../../_lib'

// POST → { rebranding }   Vuelve a generar las tres piezas con la misma foto y el mismo nombre. No
// espera las imágenes: lanza el workflow.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type P = { params: Promise<{ id: string }> }

export async function POST(_req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  try {
    return NextResponse.json({ rebranding: await rehacerRebranding(await contexto(uid), id) })
  } catch (e) {
    return fallo('POST rehacer rebranding', e, 'No pudimos rehacer el rebranding. No se cobró: vuelve a intentarlo.')
  }
}
