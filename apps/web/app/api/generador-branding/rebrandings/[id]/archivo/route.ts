import { NextRequest, NextResponse } from 'next/server'
import { archivoDeRebranding, type QueRebranding } from '@/lib/branding/rebranding'
import { fallo, noAuth, usuario } from '../../../_lib'

// GET ?que=logo|etiqueta|mockup|kit → el archivo como DESCARGA, con nombre. Pasa por acá y no por la
// URL del bucket porque el navegador ignora `<a download>` en un origen ajeno. El kit es un .zip con
// las tres piezas.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

type P = { params: Promise<{ id: string }> }

const QUE: QueRebranding[] = ['logo', 'etiqueta', 'mockup', 'kit']

export async function GET(req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  const que = req.nextUrl.searchParams.get('que') as QueRebranding
  if (!QUE.includes(que)) return NextResponse.json({ error: 'Esa descarga no existe. Recarga la página.' }, { status: 400 })
  try {
    const { data, mimeType, nombre } = await archivoDeRebranding(uid, id, que)
    return new NextResponse(new Uint8Array(data), {
      headers: {
        'content-type': mimeType,
        'content-disposition': `attachment; filename="${nombre}"`,
        'cache-control': 'private, no-store',
      },
    })
  } catch (e) {
    return fallo('GET archivo rebranding', e, 'No pudimos preparar la descarga. Vuelve a intentarlo.')
  }
}
