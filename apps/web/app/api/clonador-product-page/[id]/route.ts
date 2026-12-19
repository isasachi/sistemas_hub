import { NextRequest, NextResponse } from 'next/server'
import { borrar, obtener } from '@/lib/clonador/sesiones'
import { contexto, fallo, noAuth, usuario, type P } from '../_lib'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(_req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  try {
    return NextResponse.json({ sesion: await obtener(contexto(uid), id) })
  } catch (e) {
    return fallo('GET [id]', e, 'No pudimos cargar esa clonación.')
  }
}

export async function DELETE(_req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  try {
    await borrar(uid, id)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return fallo('DELETE [id]', e, 'No pudimos eliminar esa clonación.')
  }
}
