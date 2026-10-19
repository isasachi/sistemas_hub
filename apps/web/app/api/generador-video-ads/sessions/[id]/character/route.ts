import { NextRequest } from 'next/server'
import { readUserId } from '@/lib/product-hunter/session'
import { construirPersonaje } from '@/lib/video-ads/motor'
import { responder } from '../../../_motor'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

/**
 * FASE 4 + 4.5 — identidad, avatar y perfil vocal. Acepta `characterUrl` en el body: la foto ya
 * está en el bucket pero la fila todavía no la tiene. La lógica vive en `lib/video-ads/motor.ts`
 * (`construirPersonaje`), compartida con el workflow de la vista nueva.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = (await req.json().catch(() => ({}))) as { characterUrl?: string }
  return responder(await construirPersonaje(id, await readUserId(), body.characterUrl))
}
