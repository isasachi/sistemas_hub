import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/video-ads/db', () => ({
  getVideoSession: vi.fn(),
  updateVideoSession: vi.fn(),
}))

vi.mock('@/lib/storage', () => {
  class PayloadTooLargeError extends Error {}
  return { fetchAsBase64: vi.fn(), headStorageFile: vi.fn(), PayloadTooLargeError }
})

vi.mock('@/lib/video-ads/llm', () => ({
  forenseCrudo: vi.fn(),
  callVideoAds: vi.fn(),
}))

vi.mock('@/lib/gen-quota', () => ({
  checkGenQuota: vi.fn().mockResolvedValue({ blocked: null, credits: null }),
  recordGenQuota: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/product-hunter/session', () => ({
  readUserId: vi.fn().mockResolvedValue('user-1'),
}))

import { NextRequest } from 'next/server'
import { POST } from './route'
import { getVideoSession, updateVideoSession } from '@/lib/video-ads/db'
import { fetchAsBase64, headStorageFile, PayloadTooLargeError } from '@/lib/storage'
import { forenseCrudo as geminiCallStructured } from '@/lib/video-ads/llm'
import type { VideoSessionResponse } from '@/lib/video-ads/types'

// Hallazgo 4: el tope de MAX_VIDEO_MB solo se validaba en el browser
// (Section0Reference). Del lado servidor, un request armado a mano se lo saltaba y
// `fetchAsBase64` bufferizaba el video entero en memoria sin mirar su tamaño. Estos
// tests cubren el guard real en la ruta, no el guard de UX del cliente.

function req(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/generador-video-ads/sessions/s1/analyze-reference', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

function ctx(id = 's1') {
  return { params: Promise.resolve({ id }) }
}

describe('POST /api/generador-video-ads/sessions/[id]/analyze-reference — guard de tamaño', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(headStorageFile).mockResolvedValue({ mimeType: 'video/mp4' })
  })

  it('413 con mensaje en español cuando el video excede el tope, sin llamar a Gemini', async () => {
    vi.mocked(getVideoSession).mockResolvedValue({ id: 's1' } as unknown as VideoSessionResponse)
    vi.mocked(headStorageFile).mockRejectedValue(new PayloadTooLargeError('El archivo pesa más de 14 MB.'))

    const res = await POST(req({ videoUrl: 'https://x.supabase.co/reference-video.mp4' }), ctx())
    const data = await res.json()

    expect(res.status).toBe(413)
    expect(data.error).toMatch(/14 MB/)
    expect(geminiCallStructured).not.toHaveBeenCalled()
    expect(updateVideoSession).not.toHaveBeenCalled()
  })

  it('procede normalmente cuando el video está dentro del tope', async () => {
    vi.mocked(getVideoSession).mockResolvedValue({ id: 's1' } as unknown as VideoSessionResponse)
    // El modelo devuelve un conteo estimado y lo estima MAL: en una corrida real reportó
    // 562 caracteres sobre un guión de 776. Ese número es la referencia contra la que se
    // mide si el guión adaptado se fue de largo, así que el servidor lo recalcula.
    vi.mocked(fetchAsBase64).mockResolvedValue({ data: 'YWJj', mimeType: 'video/mp4' })
    vi.mocked(geminiCallStructured).mockResolvedValue({ guionOriginal: 'hola', caracteresGuion: 999 } as never)

    const res = await POST(req({ videoUrl: 'https://x.supabase.co/reference-video.mp4' }), ctx())
    const data = await res.json()

    expect(res.status).toBe(200)
    expect(data.analysis.caracteresGuion).toBe(4)
    expect(updateVideoSession).toHaveBeenCalled()
    expect(vi.mocked(updateVideoSession).mock.calls[0][1].forensic_analysis)
      .toMatchObject({ caracteresGuion: 4 })
  })

  it('otros errores al mirar el archivo siguen devolviendo el 500 genérico', async () => {
    vi.mocked(getVideoSession).mockResolvedValue({ id: 's1' } as unknown as VideoSessionResponse)
    vi.mocked(headStorageFile).mockRejectedValue(new Error('network blew up'))

    const res = await POST(req({ videoUrl: 'https://x.supabase.co/reference-video.mp4' }), ctx())
    expect(res.status).toBe(500)
  })

  // ⚠️ EL VIDEO VA INLINE, y el HEAD sigue corriendo ANTES de bajarlo. El SDK de Google solo
  // acepta un `fileUri` de su propia Files API, así que una URL de Supabase no le sirve: los
  // bytes viajan en el request. Esto se midió al revés en la etapa de KIE (un data URI de video
  // era un 400 duro allá), y por eso el test nombra las dos mitades — el transporte cambió con
  // el recableado del 2026-09-17 y el guard de tamaño es lo que impide que eso se vuelva un 500.
  it('el video viaja inline, después de comprobar el tope con un HEAD', async () => {
    vi.mocked(getVideoSession).mockResolvedValue({ id: 's1' } as unknown as VideoSessionResponse)
    vi.mocked(fetchAsBase64).mockResolvedValue({ data: 'YWJj', mimeType: 'video/mp4' })
    vi.mocked(geminiCallStructured).mockResolvedValue({ guionOriginal: 'hola', caracteresGuion: 1 } as never)

    await POST(req({ videoUrl: 'https://x.supabase.co/reference-video.mp4' }), ctx())

    expect(headStorageFile).toHaveBeenCalled()
    const video = vi.mocked(geminiCallStructured).mock.calls[0][0]
    expect(video.mediaType).toBe('video/mp4')
    expect(Buffer.from(video.data).toString()).toBe('abc')
  })

  // El system prompt del video (y no el de anuncios estáticos, que manda "No está flotando.")
  // lo fija ahora `forenseCrudo` en `lib/video-ads/llm.ts`, y lo cuida `llm.test.ts`. Acá se
  // cuida que la ruta pase por ESE camino y no por otro.
  it('analiza por el forense del video (`forenseCrudo`)', async () => {
    vi.mocked(getVideoSession).mockResolvedValue({ id: 's1' } as unknown as VideoSessionResponse)
    vi.mocked(fetchAsBase64).mockResolvedValue({ data: 'YWJj', mimeType: 'video/mp4' })
    vi.mocked(geminiCallStructured).mockResolvedValue({ guionOriginal: 'hola', caracteresGuion: 1 } as never)

    await POST(req({ videoUrl: 'https://x.supabase.co/reference-video.mp4' }), ctx())

    // Una vez, o dos si el sorteo vuelve con defectos (`FORENSE_REINTENTOS`): el fixture no trae cortes.
    expect(geminiCallStructured).toHaveBeenCalled()
  })
})
