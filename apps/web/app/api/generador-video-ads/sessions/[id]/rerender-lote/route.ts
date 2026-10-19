import { NextRequest } from 'next/server'
import { currentKieKey } from '@/lib/user-settings'
import { readUserId } from '@/lib/product-hunter/session'
import { rehacerLote } from '@/lib/video-ads/motor'
import { responder } from '../../../_motor'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

/** Re-renderiza UN lote. Body: `{ n }`. La lógica vive en `lib/video-ads/motor.ts` (`rehacerLote`). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = (await req.json().catch(() => ({}))) as { n?: unknown }
  return responder(await rehacerLote(id, await readUserId(), Number(body.n), currentKieKey))
}
