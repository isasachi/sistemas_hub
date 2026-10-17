import { NextRequest, NextResponse } from 'next/server'
import { archivoDePieza } from '@/lib/anuncios/lotes'
import { fetchAsBuffer } from '@/lib/storage'
import { fallo, noAuth, usuario } from '../../../_lib'

// GET → el PNG del anuncio como DESCARGA, con nombre. Pasa por acá y no por la URL del bucket porque
// el navegador ignora `<a download>` en un origen ajeno: abriría la imagen en vez de bajarla.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type P = { params: Promise<{ id: string }> }

export async function GET(_req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  try {
    const { url, nombre } = await archivoDePieza(uid, id)
    const { buffer, mimeType } = await fetchAsBuffer(url)
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'content-type': mimeType.startsWith('image/') ? mimeType : 'image/png',
        'content-disposition': `attachment; filename="${nombre}"`,
        'cache-control': 'private, max-age=3600',
      },
    })
  } catch (e) {
    return fallo('GET archivo', e, 'No pudimos bajar el anuncio. Vuelve a intentarlo.')
  }
}
