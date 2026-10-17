import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { descargas, eliminarLote, leerLote, renombrarLote } from '@/lib/anuncios/lotes'
import { cuerpo, fallo, noAuth, usuario } from '../../_lib'

// GET    → { lote }            (la vista lo relee cada 2 s mientras no está `terminado`)
// GET    ?descargar=1[&anuncioId=…] → { descargas: Descarga[] }
// PATCH  { titulo } → { ok }
// DELETE → { ok }

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type P = { params: Promise<{ id: string }> }

export async function GET(req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  try {
    if (req.nextUrl.searchParams.get('descargar')) {
      return NextResponse.json({ descargas: await descargas(uid, id, req.nextUrl.searchParams.get('anuncioId') ?? undefined) })
    }
    return NextResponse.json({ lote: await leerLote(id, uid) })
  } catch (e) {
    return fallo('GET lote', e, 'No pudimos abrir este lote. Vuelve a intentarlo.')
  }
}

export async function PATCH(req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  const b = await cuerpo(req, z.object({ titulo: z.string().max(200) }))
  if (!b.ok) return b.res
  try {
    await renombrarLote(uid, id, b.data.titulo)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return fallo('PATCH lote', e, 'No pudimos renombrar el lote. Vuelve a intentarlo.')
  }
}

export async function DELETE(_req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  try {
    await eliminarLote(uid, id)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return fallo('DELETE lote', e, 'No pudimos eliminar el lote. Vuelve a intentarlo.')
  }
}
