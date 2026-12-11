import { createHash } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { concatenarClips } from '@/lib/video-ads/concat'
import { unidoDe, videosDe } from '@/lib/video-ads/sesiones'
import { fetchAsBuffer, storagePublicUrl, uploadToStorage } from '@/lib/storage'
import { fallo, noAuth, usuario, type P } from '../../_lib'

// GET ?clip=n   → el mp4 de ese clip, como DESCARGA.
// GET ?unido=1  → el video final: los clips pegados con el montaje del editor (orden y recortes), o
//                 en orden y enteros si no hay montaje.
//
// Pasa por acá y no por la URL del bucket porque el navegador ignora `<a download>` en otro origen.
// El unido se guarda en el bucket con la huella de sus clips: se arma una vez (bajar N clips y
// pegarlos tarda) y se reusa mientras los clips sean los mismos. NO gasta nada: opera sobre videos ya
// pagados. Necesita el binario de ffmpeg en la función (`outputFileTracingIncludes`, next.config).

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

const mp4 = (data: Buffer, nombre: string) =>
  new NextResponse(new Uint8Array(data), {
    headers: {
      'content-type': 'video/mp4',
      'content-disposition': `attachment; filename="${nombre}"`,
      'content-length': String(data.length),
      'cache-control': 'private, no-store',
    },
  })

export async function GET(req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  try {
    if (req.nextUrl.searchParams.get('unido')) {
      const unido = await unidoDe(uid, id)
      if (!unido)
        return NextResponse.json({ error: 'Faltan clips por terminar. Reintenta los que faltan y vuelve a descargar.' }, { status: 409 })
      // La clave cambia con el montaje; sin montaje es la de siempre (los unidos guardados se reusan).
      const huella = createHash('sha1').update(unido.clave).digest('hex').slice(0, 16)
      const nombre = `video-completo-${huella}`
      const guardado = await fetchAsBuffer(storagePublicUrl(`${id}/${nombre}.mp4`)).catch(() => null)
      if (guardado) return mp4(guardado.buffer, 'video-completo.mp4')
      const bytes = await concatenarClips(unido.tramos)
      await uploadToStorage(id, bytes, 'video/mp4', nombre).catch((e) => console.error('[video archivo] no se pudo guardar el unido', e))
      return mp4(bytes, 'video-completo.mp4')
    }
    const urls = await videosDe(uid, id)
    const n = Number(req.nextUrl.searchParams.get('clip'))
    const url = Number.isInteger(n) && n >= 1 ? urls[n - 1] : ''
    if (!url) return NextResponse.json({ error: 'Ese clip todavía no está listo. Espera a que termine.' }, { status: 409 })
    const { buffer } = await fetchAsBuffer(url)
    return mp4(buffer, `clip-${n}.mp4`)
  } catch (e) {
    return fallo('GET archivo', e, 'No pudimos preparar la descarga. Vuelve a intentarlo.')
  }
}
