import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { sugerirNombresRebranding } from '@/lib/branding/rebranding'
import { cuerpo, fallo, noAuth, usuario } from '../../_lib'

// POST { referenciaUrl, marcaActual, nuevaMarca } → { nombres }   Nombres para el producto de la foto.
// Texto con visión: no gasta créditos.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const Body = z.object({
  referenciaUrl: z.string().url().max(1000),
  marcaActual: z.string().max(80).nullable(),
  nuevaMarca: z.string().max(80),
})

export async function POST(req: NextRequest) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const b = await cuerpo(req, Body)
  if (!b.ok) return b.res
  try {
    return NextResponse.json({ nombres: await sugerirNombresRebranding(uid, b.data) })
  } catch (e) {
    return fallo('POST nombres rebranding', e, 'No salieron nombres. Vuelve a intentarlo o escribe uno.')
  }
}
