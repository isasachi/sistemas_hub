import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { leerRebranding } from '@/lib/branding/rebranding'
import { cuerpo, fallo, noAuth, usuario } from '../../_lib'

// POST { referenciaUrl } → { lectura }   La marca y la composición que se leen en la foto, para
// prellenar el panel. Texto con visión: no gasta créditos.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const Body = z.object({ referenciaUrl: z.string().url().max(1000) })

export async function POST(req: NextRequest) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const b = await cuerpo(req, Body)
  if (!b.ok) return b.res
  try {
    return NextResponse.json({ lectura: await leerRebranding(uid, b.data.referenciaUrl) })
  } catch (e) {
    return fallo('POST leer rebranding', e, 'No pudimos leer la etiqueta. Escribe la composición a mano.')
  }
}
