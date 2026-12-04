import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { crearRebranding, listarRebrandings } from '@/lib/branding/rebranding'
import { contexto, cuerpo, fallo, noAuth, usuario } from '../_lib'

// Los rebrandings (modo de branding sin ficha: la foto de un producto con marca → otro nombre).
//
// GET  ?limit=…                                   → { rebrandings: [...] }   (historial)
// POST { referenciaUrl, nuevaMarca, marcaActual, composicion } → { rebranding }   (crea y lanza las 3 piezas)
//
// El POST no espera las imágenes: crea el rebranding, lanza el workflow y responde. La vista lo relee.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(req: NextRequest) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const limit = Math.min(100, Math.max(1, Number(req.nextUrl.searchParams.get('limit')) || 50))
  try {
    return NextResponse.json({ rebrandings: await listarRebrandings(uid, limit) })
  } catch (e) {
    return fallo('GET rebrandings', e, 'No pudimos cargar tus rebrandings. Recarga la página.')
  }
}

const RebrandingSchema = z.object({
  referenciaUrl: z.string().url().max(1000),
  nuevaMarca: z.string().max(80),
  marcaActual: z.string().max(80).nullable(),
  // Los topes de verdad los aplica `validarRebranding` con su mensaje; esto solo corta lo absurdo.
  composicion: z.array(z.object({ nombre: z.string().max(200), cantidad: z.string().max(80) })).max(40).nullable(),
})

export async function POST(req: NextRequest) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const b = await cuerpo(req, RebrandingSchema)
  if (!b.ok) return b.res
  try {
    return NextResponse.json({ rebranding: await crearRebranding(await contexto(uid), b.data) })
  } catch (e) {
    return fallo('POST rebrandings', e, 'No pudimos empezar el rebranding. No se cobró: vuelve a intentarlo.')
  }
}
