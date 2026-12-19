import { NextRequest, NextResponse } from 'next/server'
import { descargarZip } from '@/lib/clonador/sesiones'
import { contexto, fallo, noAuth, usuario, type P } from '../../_lib'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  const modo = req.nextUrl.searchParams.get('modo') === 'modular' ? 'modular' : 'tema'
  try {
    const { filename, buffer } = await descargarZip(contexto(uid), id, modo)
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    })
  } catch (e) {
    return fallo('GET descargar', e, 'No pudimos generar el archivo ZIP.')
  }
}
