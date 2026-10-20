import { NextRequest, NextResponse } from 'next/server'
import { archivo } from '@/lib/landing-v2/landings'
import { SECTION_IDS, type SectionId } from '@/lib/landing-v2/catalog'
import { fallo, noAuth, usuario } from '../../_lib'

// GET ?secciones=hero,offer_pricing → una sección como JPG o varias como .zip, como DESCARGA con
// nombre. Pasa por acá y no por la URL del bucket porque el navegador ignora `<a download>` en un
// origen ajeno.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const pedidas = (req.nextUrl.searchParams.get('secciones') ?? '').split(',')
  const ids = SECTION_IDS.filter((x): x is SectionId => pedidas.includes(x))
  if (!ids.length) return NextResponse.json({ error: 'No elegiste ninguna sección para descargar.' }, { status: 400 })
  try {
    const { data, mimeType, nombre } = await archivo({ userId: uid }, (await params).id, ids)
    return new NextResponse(new Uint8Array(data), {
      headers: { 'content-type': mimeType, 'content-disposition': `attachment; filename="${nombre}"`, 'cache-control': 'private, no-store' },
    })
  } catch (e) {
    return fallo('GET archivo', e, 'No pudimos preparar la descarga. Vuelve a intentarlo.')
  }
}
