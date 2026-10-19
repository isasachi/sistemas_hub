import { NextRequest } from 'next/server'
import { currentKieKey } from '@/lib/user-settings'
import { readUserId } from '@/lib/product-hunter/session'
import { generarLotes } from '@/lib/video-ads/motor'
import { responder } from '../../../_motor'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

/**
 * FASE 5 — crea las tareas de render en KIE (no espera los videos). La lógica, con todo lo que
 * cuida los lotes PAGADOS (claim atómico, reanudar sin recobrar, rescate), vive en
 * `lib/video-ads/motor.ts` (`generarLotes`). Reanudar es explícito: `{ resume: true }` en el body;
 * sin body o no-JSON no es un reintento.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  let resume = false
  try {
    const body: unknown = await req.json()
    resume = !!body && typeof body === 'object' && (body as { resume?: unknown }).resume === true
  } catch {
    /* sin body o no-JSON */
  }
  return responder(await generarLotes(id, await readUserId(), resume, currentKieKey))
}
