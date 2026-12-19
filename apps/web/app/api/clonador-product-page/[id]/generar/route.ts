import { NextRequest, NextResponse } from 'next/server'
import { generar } from '@/lib/clonador/sesiones'
import { currentCreditOwner } from '@/lib/credits'
import { contexto, fallo, noAuth, usuario, type P } from '../../_lib'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function POST(_req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  try {
    const owner = await currentCreditOwner()
    return NextResponse.json({ sesion: await generar(contexto(uid), id, owner) })
  } catch (e) {
    return fallo('POST generar', e, 'No pudimos iniciar la generación.')
  }
}
