import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { ESTILOS_PALETA } from '@/lib/clonador/schemas'
import { actual, crearSesion, listar } from '@/lib/clonador/sesiones'
import { nombresDeFichas } from '@/lib/fichas/db'
import { contexto, cuerpo, fallo, noAuth, usuario } from './_lib'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(req: NextRequest) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const sp = req.nextUrl.searchParams
  const fichaId = sp.get('fichaId')
  try {
    if (sp.get('actual')) {
      return NextResponse.json({ sesion: fichaId ? await actual(contexto(uid), fichaId) : null })
    }
    const limit = Math.min(100, Math.max(1, Number(sp.get('limit')) || 50))
    const sesiones = await listar(uid, fichaId, limit)
    const nombres = await nombresDeFichas(uid, [...new Set(sesiones.map((s) => s.fichaId))])
    return NextResponse.json({
      sesiones: sesiones.map((s) => ({ ...s, fichaNombre: nombres.get(s.fichaId) ?? null })),
    })
  } catch (e) {
    return fallo('GET', e, 'No pudimos cargar tus clonaciones. Recarga la página.')
  }
}

const Body = z.object({
  fichaId: z.string().uuid(),
  url: z.string().max(1500),
  opciones: z.object({
    estiloPaleta: z.enum(ESTILOS_PALETA).optional(),
    incluirStickyBar: z.boolean().optional(),
  }).optional(),
})

export async function POST(req: NextRequest) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const b = await cuerpo(req, Body)
  if (!b.ok) return b.res
  try {
    const sesion = await crearSesion(contexto(uid), b.data)
    return NextResponse.json({ sesion }, { status: 201 })
  } catch (e) {
    return fallo('POST', e, 'No pudimos iniciar la captura. Vuelve a intentarlo.')
  }
}
