import { NextRequest } from 'next/server'
import { currentKieKey } from '@/lib/user-settings'
import { readUserId } from '@/lib/product-hunter/session'
import { sondearLotes } from '@/lib/video-ads/motor'
import { responder } from '../../../_motor'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 120

// Sondea en KIE los lotes en curso y copia los mp4 al bucket. La lógica vive en
// `lib/video-ads/motor.ts` (`sondearLotes`); la vista nueva la corre en un workflow.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return responder(await sondearLotes(id, await readUserId(), currentKieKey))
}
