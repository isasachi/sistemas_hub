// Un `Resultado` del motor (`lib/video-ads/motor.ts`) como respuesta HTTP de las rutas de siempre.
import { NextResponse } from 'next/server'
import type { Resultado } from '@/lib/video-ads/motor'

export function responder<T>(r: Resultado<T>): Response {
  if (r.ok) return NextResponse.json(r.data)
  if (r.res) return r.res
  return NextResponse.json({ error: r.error, ...(r.extra ?? {}) }, { status: r.status })
}
