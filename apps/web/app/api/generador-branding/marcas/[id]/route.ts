import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { borrarMarca, elegirLogo, obtenerMarca } from '@/lib/branding/marcas'
import { cuerpo, fallo, noAuth, usuario } from '../../_lib'

// GET              → { marca }   (lo que relee la vista mientras hay una generación en curso)
// PATCH { logoId } → { marca }   (elegir logo: sin costo)
// DELETE           → { ok: true }

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type P = { params: Promise<{ id: string }> }

export async function GET(_req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  try {
    return NextResponse.json({ marca: await obtenerMarca(uid, id) })
  } catch (e) {
    return fallo('GET marca', e, 'No pudimos abrir esta marca. Recarga la página.')
  }
}

const Body = z.object({ logoId: z.string().uuid() })

export async function PATCH(req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  const b = await cuerpo(req, Body)
  if (!b.ok) return b.res
  try {
    return NextResponse.json({ marca: await elegirLogo(uid, id, b.data.logoId) })
  } catch (e) {
    return fallo('PATCH marca', e, 'No pudimos elegir ese logo. Vuelve a intentarlo.')
  }
}

export async function DELETE(_req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  try {
    await borrarMarca(uid, id)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return fallo('DELETE marca', e, 'No pudimos borrar esta marca. Vuelve a intentarlo.')
  }
}
