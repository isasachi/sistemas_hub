import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { DatosSchema, eliminar, guardar, obtener } from '@/lib/landing-v2/landings'
import { cuerpo, fallo, noAuth, usuario } from '../_lib'

// GET → { sesion }   PATCH { datos } → { sesion }   DELETE → { ok }

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type P = { params: Promise<{ id: string }> }

export async function GET(_req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  try {
    return NextResponse.json({ sesion: await obtener({ userId: uid }, (await params).id) })
  } catch (e) {
    return fallo('GET landing', e, 'No pudimos abrir tu landing. Vuelve a intentarlo.')
  }
}

export async function PATCH(req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const b = await cuerpo(req, z.object({ datos: DatosSchema }))
  if (!b.ok) return b.res
  try {
    return NextResponse.json({ sesion: await guardar({ userId: uid }, (await params).id, b.data.datos) })
  } catch (e) {
    return fallo('PATCH landing', e, 'No pudimos guardar tus cambios. Vuelve a intentarlo.')
  }
}

export async function DELETE(_req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  try {
    await eliminar({ userId: uid }, (await params).id)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return fallo('DELETE landing', e, 'No pudimos eliminar la landing. Vuelve a intentarlo.')
  }
}
