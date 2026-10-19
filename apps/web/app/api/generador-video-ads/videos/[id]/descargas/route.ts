import { NextRequest, NextResponse } from 'next/server'
import { descargas } from '@/lib/video-ads/sesiones'
import { fallo, noAuth, usuario, type P } from '../../_lib'

// GET ?modo=clips|unido&clip=n → { archivos: [{ nombre, url }] }   Las URLs apuntan a `archivo`.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  const modo = req.nextUrl.searchParams.get('modo') === 'unido' ? 'unido' : 'clips'
  const clip = Number(req.nextUrl.searchParams.get('clip')) || undefined
  try {
    return NextResponse.json({ archivos: await descargas(uid, id, modo, clip) })
  } catch (e) {
    return fallo('GET descargas', e, 'No pudimos preparar la descarga. Vuelve a intentarlo.')
  }
}
