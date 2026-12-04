import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { esTipoSubida, firmarSubida } from '@/lib/branding/subidas'
import { cuerpo, fallo, noAuth, usuario } from '../_lib'

// POST { tipo } → { subida, url }. Firma la subida de una imagen de Branding (el envase del modo marca
// nueva o la foto de referencia del rebranding) directo al bucket: el archivo no pasa por la ruta (el
// body de una función de Vercel no pasa de 4.5 MB). Después la vista manda `url` al generar.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const b = await cuerpo(req, z.object({ tipo: z.string() }))
  if (!b.ok) return b.res
  if (!esTipoSubida(b.data.tipo)) return NextResponse.json({ error: 'Sube la imagen en JPG, PNG o WebP.' }, { status: 400 })
  try {
    return NextResponse.json(await firmarSubida(uid, b.data.tipo))
  } catch (e) {
    return fallo('POST subidas', e, 'No pudimos preparar la subida. Vuelve a intentarlo.')
  }
}
