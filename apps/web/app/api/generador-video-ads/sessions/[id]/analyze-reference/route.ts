import { NextRequest } from 'next/server'
import { z } from 'zod'
import { readUserId } from '@/lib/product-hunter/session'
import { analizarReferencia } from '@/lib/video-ads/motor'
import { responder } from '../../../_motor'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

const BodySchema = z.object({ videoUrl: z.string().url() })

// FASE 1 — el forense del video de referencia. La lógica vive en `lib/video-ads/motor.ts`
// (`analizarReferencia`), compartida con el workflow de la vista nueva.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return responder(
    await analizarReferencia(id, await readUserId(), async () => {
      let body: unknown
      try { body = await req.json() } catch {
        return { ok: false, status: 400, error: 'Invalid JSON' }
      }
      const parsed = BodySchema.safeParse(body)
      if (!parsed.success) return { ok: false, status: 400, error: 'Falta el video de referencia' }
      return { ok: true, data: parsed.data.videoUrl }
    }),
  )
}
