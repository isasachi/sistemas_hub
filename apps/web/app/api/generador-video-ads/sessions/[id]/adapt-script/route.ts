import { NextRequest } from 'next/server'
import { readUserId } from '@/lib/product-hunter/session'
import { adaptarGuion } from '@/lib/video-ads/motor'
import { responder } from '../../../_motor'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

// FASE 3 — el guion adaptado. La lógica vive en `lib/video-ads/motor.ts` (`adaptarGuion`).
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return responder(await adaptarGuion(id, await readUserId()))
}
