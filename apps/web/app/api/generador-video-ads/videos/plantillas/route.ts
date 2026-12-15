import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { usarPlantilla } from '@/lib/video-ads/sesiones'
import { plantillasVideoParaElFront } from '@/lib/video-ads/plantillas-db'
import { contexto, cuerpo, EntradaSchema, fallo, noAuth, usuario } from '../_lib'

// Las plantillas de video del catálogo (`lib/video-ads/plantillas.ts`).
//
// GET                                          → { plantillas: PlantillaVideoVista[] }
// POST { fichaId, base, plantillaId, entrada } → { sesion }  (la sesión con la referencia ya desglosada)

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET() {
  const uid = await usuario()
  if (!uid) return noAuth()
  return NextResponse.json({ plantillas: plantillasVideoParaElFront() })
}

const Body = z.object({
  fichaId: z.string().uuid(),
  base: z.string().uuid().nullable(),
  plantillaId: z.string().max(60),
  entrada: EntradaSchema,
})

export async function POST(req: NextRequest) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const b = await cuerpo(req, Body)
  if (!b.ok) return b.res
  try {
    return NextResponse.json({ sesion: await usarPlantilla(contexto(uid), b.data) })
  } catch (e) {
    return fallo('POST videos/plantillas', e, 'No pudimos usar esa plantilla. Vuelve a intentarlo.')
  }
}
