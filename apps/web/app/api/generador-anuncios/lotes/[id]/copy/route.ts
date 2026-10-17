import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { elegirCopy, otroCopy } from '@/lib/anuncios/referencia'
import { contexto, cuerpo, fallo, noAuth, usuario } from '../../../_lib'

// Modo "con mi referencia".
// POST { accion: "otro", precision }  → { lote }  vuelve a escribir las dos versiones (gratis, ~10 s)
// POST { accion: "elegir", version }  → { lote }  genera el anuncio con esa versión (1 crédito al terminar)

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
// "otro" puede tener que rehacer el análisis si falló al crear el lote (referencia + producto + copy).
export const maxDuration = 300

type P = { params: Promise<{ id: string }> }

const Body = z.discriminatedUnion('accion', [
  z.object({ accion: z.literal('otro'), precision: z.string().max(500) }),
  z.object({ accion: z.literal('elegir'), version: z.enum(['A', 'B']) }),
])

export async function POST(req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  const b = await cuerpo(req, Body)
  if (!b.ok) return b.res
  try {
    const ctx = await contexto(uid)
    const lote = b.data.accion === 'otro' ? await otroCopy(ctx, id, b.data.precision) : await elegirCopy(ctx, id, b.data.version)
    return NextResponse.json({ lote })
  } catch (e) {
    return fallo('POST copy', e, b.data.accion === 'otro' ? 'No pudimos escribir el copy. Vuelve a intentarlo.' : 'No pudimos empezar el anuncio. Vuelve a intentarlo.')
  }
}
