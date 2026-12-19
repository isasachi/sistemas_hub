import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { actualizarBlueprint } from '@/lib/clonador/sesiones'
import { contexto, cuerpo, fallo, noAuth, usuario, type P } from '../../_lib'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const Body = z.object({
  secciones: z.array(z.object({
    id: z.string().max(60),
    activa: z.boolean().optional(),
    titulo: z.string().max(200).optional(),
    subtitulo: z.string().max(500).optional(),
    ctaTexto: z.string().max(80).optional(),
  })).optional(),
  assets: z.array(z.object({
    id: z.string().max(60),
    activo: z.boolean().optional(),
    prompt: z.string().max(1200).optional(),
  })).optional(),
})

export async function PATCH(req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  const b = await cuerpo(req, Body)
  if (!b.ok) return b.res
  try {
    return NextResponse.json({ sesion: await actualizarBlueprint(contexto(uid), id, b.data) })
  } catch (e) {
    return fallo('PATCH blueprint', e, 'No pudimos guardar los cambios del blueprint.')
  }
}
