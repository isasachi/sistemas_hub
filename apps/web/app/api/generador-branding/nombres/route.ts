import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { sugerirNombres } from '@/lib/branding/nombres'
import { getFicha } from '@/lib/fichas/db'
import { BriefSchema, cuerpo, noAuth, usuario } from '../_lib'

// POST { fichaId, brief } → { nombres: string[] }   Nombres para la marca de la ficha. Texto: no
// gasta créditos (sí exige sesión). Nunca 500: sin propuestas, el usuario escribe el nombre.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const Body = z.object({ fichaId: z.string().uuid(), brief: BriefSchema })

export async function POST(req: NextRequest) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const b = await cuerpo(req, Body)
  if (!b.ok) return b.res
  const ficha = await getFicha(b.data.fichaId, uid).catch(() => null)
  if (!ficha) return NextResponse.json({ error: 'No encontramos esa ficha. Elige otra en la barra de arriba.' }, { status: 404 })
  try {
    return NextResponse.json({ nombres: await sugerirNombres(ficha, b.data.brief) })
  } catch (e) {
    console.error('[generador-branding nombres]', e)
    return NextResponse.json({ error: 'No salieron nombres. Vuelve a intentarlo o escribe uno.' }, { status: 502 })
  }
}
