import { NextRequest, NextResponse } from 'next/server'
import { aprobar } from '@/lib/video-ads/sesiones'
import { contexto, fallo, noAuth, usuario, type P } from '../../_lib'

// POST → { sesion }   Aprueba el plan: crea las tareas de render en la cuenta de KIE del usuario y
// lanza el sondeo. Crear las tareas es rápido (no espera los videos).

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

export async function POST(_req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  try {
    return NextResponse.json({ sesion: await aprobar(contexto(uid), id) })
  } catch (e) {
    return fallo('POST aprobar', e, 'No pudimos arrancar el render. Revisa tu cuenta de KIE y vuelve a intentarlo.')
  }
}
