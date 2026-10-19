import { NextRequest, NextResponse } from 'next/server'
import { generarLogos } from '@/lib/branding/marcas'
import { contexto, fallo, noAuth, usuario } from '../../../_lib'

// POST → { marca }   4 logos más (hasta 12 por marca). No espera las imágenes: lanza el workflow.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type P = { params: Promise<{ id: string }> }

export async function POST(_req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  try {
    return NextResponse.json({ marca: await generarLogos(await contexto(uid), id) })
  } catch (e) {
    return fallo('POST logos', e, 'No pudimos empezar los logos. No se cobró: vuelve a intentarlo.')
  }
}
