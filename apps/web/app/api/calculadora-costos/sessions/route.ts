import { NextRequest, NextResponse } from 'next/server'
import { createAnalisis, listAnalisis } from '@/lib/calculadora-costos/db'
import { tituloPara } from '@/lib/calculadora-costos/historial'
import { esFichaDe } from '@/lib/fichas/db'
import { readUserId } from '@/lib/product-hunter/session'
import { actualizarMargen, fallo, hojaInvalida, leerInputs, noAuth } from './_lib'

// Análisis guardados de la calculadora. Solo Supabase: el cálculo es el modelo
// (`lib/calculadora-costos/model.ts`), puro, que corre en el navegador para la
// hoja y acá para el snapshot y el margen de la ficha.
//
// Identidad: `readUserId` (la del resto del hub). Ya no se acuña una cookie
// anónima: la herramienta vive detrás del login y un análisis sin dueño no
// aparecería en ningún historial.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** GET ?fichaId=…&limit=… → { analisis: AnalisisFila[] } (el más reciente primero). */
export async function GET(req: NextRequest) {
  const uid = await readUserId()
  if (!uid) return noAuth()
  const fichaId = req.nextUrl.searchParams.get('fichaId')
  const limit = Math.min(100, Math.max(1, Number(req.nextUrl.searchParams.get('limit')) || 50))
  try {
    return NextResponse.json({ analisis: await listAnalisis(uid, fichaId, limit) })
  } catch (err) {
    return fallo('GET', err, 'No pudimos cargar tus análisis. Recarga la página.')
  }
}

/**
 * POST { fichaId, inputs, titulo? } → { analisis }. `titulo` solo lo usa
 * "Duplicar"; sin él se deriva del tipo de hoja.
 */
export async function POST(req: NextRequest) {
  const uid = await readUserId()
  if (!uid) return noAuth()
  let body: { fichaId?: unknown; inputs?: unknown; titulo?: unknown }
  try { body = await req.json() } catch {
    return NextResponse.json({ error: 'Petición inválida' }, { status: 400 })
  }
  const inputs = leerInputs(body.inputs)
  if (!inputs) return hojaInvalida()
  const fichaId = typeof body.fichaId === 'string' && body.fichaId ? body.fichaId : null
  const titulo = typeof body.titulo === 'string' && body.titulo.trim()
    ? body.titulo.trim().slice(0, 120)
    : tituloPara(inputs)
  try {
    // Colgar un análisis de la ficha de OTRO usuario le escribiría el margen.
    if (fichaId && !(await esFichaDe(fichaId, uid))) {
      return NextResponse.json({ error: 'No encontramos esa ficha. Recarga la página.' }, { status: 404 })
    }
    const analisis = await createAnalisis(uid, fichaId, inputs, titulo)
    await actualizarMargen(analisis, uid)
    return NextResponse.json({ analisis })
  } catch (err) {
    return fallo('POST', err)
  }
}
