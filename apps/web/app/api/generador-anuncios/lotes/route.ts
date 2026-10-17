import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { crearLote, listarLotes, ultimoLote } from '@/lib/anuncios/lotes'
import { contexto, cuerpo, EntradaSchema, fallo, noAuth, usuario } from '../_lib'

// Los lotes del generador de anuncios (`anuncio_lotes`).
//
// GET  ?fichaId=…&limit=…   → { lotes: LoteFila[] }   ("Lotes anteriores" y el historial; sin fichaId = todas)
// GET  ?fichaId=…&ultimo=1  → { lote: Lote | null }   (lo que se ve al abrir la herramienta)
// POST { fichaId, entrada } → { lote }
//
// El POST NO espera a que se generen los anuncios: crea el lote con sus piezas en cola, lanza el
// workflow y responde. La vista relee `GET /lotes/:id`. Lo único síncrono es lo gratis que la vista
// tiene que mostrar de entrada: los ángulos ("No tengo base", ~5-10 s) o el copy A/B ("Con mi
// referencia": leer la referencia, el producto y escribir, ~25-30 s). Por eso el `maxDuration`.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

export async function GET(req: NextRequest) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const fichaId = req.nextUrl.searchParams.get('fichaId')
  try {
    if (req.nextUrl.searchParams.get('ultimo')) {
      if (!fichaId) return NextResponse.json({ lote: null })
      return NextResponse.json({ lote: await ultimoLote(uid, fichaId) })
    }
    const limit = Math.min(100, Math.max(1, Number(req.nextUrl.searchParams.get('limit')) || 50))
    return NextResponse.json({ lotes: await listarLotes(uid, fichaId, limit) })
  } catch (e) {
    return fallo('GET lotes', e, 'No pudimos cargar tus anuncios. Recarga la página.')
  }
}

const Body = z.object({ fichaId: z.string().uuid(), entrada: EntradaSchema })

export async function POST(req: NextRequest) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const b = await cuerpo(req, Body)
  if (!b.ok) return b.res
  try {
    return NextResponse.json({ lote: await crearLote(await contexto(uid), b.data.fichaId, b.data.entrada) })
  } catch (e) {
    return fallo('POST lotes', e, 'No pudimos crear el lote. Vuelve a intentarlo.')
  }
}
