import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { regenerarAsset } from '@/lib/clonador/sesiones'
import { currentCreditOwner } from '@/lib/credits'
import { contexto, fallo, noAuth, usuario, type PA } from '../../../_lib'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const Body = z.object({
  instruccion: z.string().max(600).nullable().optional(),
})

export async function POST(req: NextRequest, { params }: PA) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id, assetId } = await params
  const raw = await req.json().catch(() => ({}))
  const parsed = Body.safeParse(raw)
  const instruccion = parsed.success ? (parsed.data.instruccion ?? null) : null
  try {
    const owner = await currentCreditOwner()
    return NextResponse.json({ sesion: await regenerarAsset(contexto(uid), id, assetId, instruccion, owner) })
  } catch (e) {
    return fallo('POST assets/[assetId]', e, 'No pudimos regenerar este asset.')
  }
}
