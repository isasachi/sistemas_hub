import { NextResponse } from 'next/server'
import { readUserId } from '@/lib/product-hunter/session'
import { trabajosEnCurso } from '@/lib/trabajos'

// GET → { trabajos }   lo que está corriendo ahora en todas las herramientas (píldora "en curso"
// de la barra superior y "En curso ahora" del inicio). Solo lectura.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET() {
  const uid = await readUserId()
  if (!uid) return NextResponse.json({ error: 'Inicia sesión para ver tus trabajos.' }, { status: 401 })
  try {
    return NextResponse.json({ trabajos: await trabajosEnCurso(uid) })
  } catch (e) {
    console.error('[trabajos GET]', e)
    return NextResponse.json({ error: 'No pudimos leer tus trabajos en curso. Vuelve a intentarlo.' }, { status: 500 })
  }
}
