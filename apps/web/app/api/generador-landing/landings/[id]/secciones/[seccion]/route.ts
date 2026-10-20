import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { SectionIdSchema } from '@/lib/landing-v2/schemas'
import { aprobar, generar, pedirCambios } from '@/lib/landing-v2/landings'
import { contexto, cuerpo, fallo, noAuth, usuario } from '../../../_lib'

// POST { accion: 'generar' }           → { sesion }   1 crédito al terminar bien
// POST { accion: 'aprobar', seguir }   → { sesion }   con `seguir`, arranca la siguiente
// POST { accion: 'cambios', pedido }   → { sesion }   1 crédito al terminar bien

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const Body = z.discriminatedUnion('accion', [
  z.object({ accion: z.literal('generar') }),
  z.object({ accion: z.literal('aprobar'), seguir: z.boolean() }),
  z.object({ accion: z.literal('cambios'), pedido: z.string().trim().min(3).max(1_000) }),
])

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string; seccion: string }> }) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id, seccion } = await params
  const sid = SectionIdSchema.safeParse(seccion)
  if (!sid.success) return NextResponse.json({ error: 'Esa sección no existe. Recarga la página.' }, { status: 400 })
  const b = await cuerpo(req, Body)
  if (!b.ok) return b.res
  const body = b.data
  try {
    const ctx = await contexto(uid)
    let sesion
    if (body.accion === 'generar') sesion = await generar(ctx, id, sid.data)
    else if (body.accion === 'aprobar') sesion = await aprobar(ctx, id, sid.data, body.seguir)
    else sesion = await pedirCambios(ctx, id, sid.data, body.pedido)
    return NextResponse.json({ sesion })
  } catch (e) {
    return fallo(`POST sección ${body.accion}`, e, 'No pudimos arrancar esa sección. Vuelve a intentarlo.')
  }
}
