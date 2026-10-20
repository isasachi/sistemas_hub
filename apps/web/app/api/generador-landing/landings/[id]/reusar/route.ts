import { NextRequest, NextResponse } from 'next/server'
import { reusar } from '@/lib/landing-v2/landings'
import { fallo, noAuth, usuario } from '../../_lib'

// POST → { sesion }   una landing nueva con los mismos datos, sin sistema visual ni secciones.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const uid = await usuario()
  if (!uid) return noAuth()
  try {
    return NextResponse.json({ sesion: await reusar({ userId: uid }, (await params).id) })
  } catch (e) {
    return fallo('POST reusar', e, 'No pudimos copiar esa landing. Vuelve a intentarlo.')
  }
}
