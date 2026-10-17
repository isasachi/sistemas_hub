import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { descartarAngulo, masDelAngulo } from '@/lib/anuncios/lotes'
import { contexto, cuerpo, fallo, noAuth, usuario } from '../../../../_lib'

// POST { accion: "mas" }       → { lote }               2 anuncios más del ángulo (2 créditos al terminar)
// POST { accion: "descartar" } → { lote, devueltos }    lo que estaba en cola no se genera ni se cobra

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type P = { params: Promise<{ id: string; anguloId: string }> }

export async function POST(req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id, anguloId } = await params
  const b = await cuerpo(req, z.object({ accion: z.enum(['mas', 'descartar']) }))
  if (!b.ok) return b.res
  try {
    if (b.data.accion === 'descartar') return NextResponse.json(await descartarAngulo(uid, id, anguloId))
    return NextResponse.json({ lote: await masDelAngulo(await contexto(uid), id, anguloId) })
  } catch (e) {
    return fallo('POST ángulo', e, 'No pudimos actualizar el ángulo. Vuelve a intentarlo.')
  }
}
