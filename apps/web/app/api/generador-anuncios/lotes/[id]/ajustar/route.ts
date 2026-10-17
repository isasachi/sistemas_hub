import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { ajustarAnuncio } from '@/lib/anuncios/lotes'
import { contexto, cuerpo, fallo, noAuth, usuario } from '../../../_lib'

// POST { anuncioId, instruccion } → { lote }. Regenera un anuncio con una instrucción (1 crédito al
// terminar bien, gasta un ajuste). Responde con la pieza en `generando`: el ajuste corre en un workflow.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type P = { params: Promise<{ id: string }> }

export async function POST(req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  const b = await cuerpo(req, z.object({ anuncioId: z.string().uuid(), instruccion: z.string().max(2000) }))
  if (!b.ok) return b.res
  try {
    return NextResponse.json({ lote: await ajustarAnuncio(await contexto(uid), id, b.data.anuncioId, b.data.instruccion) })
  } catch (e) {
    return fallo('POST ajustar', e, 'No pudimos ajustar el anuncio. Vuelve a intentarlo.')
  }
}
