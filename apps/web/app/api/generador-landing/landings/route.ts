import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { actual, analizar, borrador, DatosSchema, listar } from '@/lib/landing-v2/landings'
import { nombresDeFichas } from '@/lib/fichas/db'
import { contexto, cuerpo, fallo, noAuth, usuario } from './_lib'

// GET ?fichaId&actual=1   → { sesion }      la más reciente de la ficha (o null)
// GET ?fichaId&borrador=1 → { borrador }    datos de partida para una landing nueva
// GET [?fichaId]          → { landings }    historial
// POST { fichaId, sesionId, datos } → { sesion }   guarda y arranca el análisis (crea la landing si hace falta)

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(req: NextRequest) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const q = req.nextUrl.searchParams
  const fichaId = q.get('fichaId')
  try {
    if (q.get('actual') && fichaId) return NextResponse.json({ sesion: await actual({ userId: uid }, fichaId) })
    if (q.get('borrador') && fichaId) return NextResponse.json({ borrador: await borrador({ userId: uid }, fichaId) })
    const filas = await listar({ userId: uid }, fichaId)
    const nombres = await nombresDeFichas(uid, [...new Set(filas.map((f) => f.fichaId))])
    return NextResponse.json({ landings: filas.map((f) => ({ sesion: f.sesion, fichaNombre: nombres.get(f.fichaId) ?? null })) })
  } catch (e) {
    return fallo('GET landings', e, 'No pudimos cargar tus landings. Recarga la página.')
  }
}

const Analizar = z.object({ fichaId: z.string().uuid(), sesionId: z.string().uuid().nullable(), datos: DatosSchema })

export async function POST(req: NextRequest) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const b = await cuerpo(req, Analizar)
  if (!b.ok) return b.res
  try {
    return NextResponse.json({ sesion: await analizar(await contexto(uid), b.data) })
  } catch (e) {
    return fallo('POST analizar', e, 'No pudimos arrancar el análisis. Vuelve a intentarlo.')
  }
}
