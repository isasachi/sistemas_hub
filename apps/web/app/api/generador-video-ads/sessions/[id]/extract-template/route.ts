import { NextRequest } from 'next/server'
import { readUserId } from '@/lib/product-hunter/session'
import { extraerPlantilla } from '@/lib/video-ads/motor'
import { responder } from '../../../_motor'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

// FASE 2 — la plantilla. La lógica vive en `lib/video-ads/motor.ts` (`extraerPlantilla`).
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return responder(await extraerPlantilla(id, await readUserId()))
}
