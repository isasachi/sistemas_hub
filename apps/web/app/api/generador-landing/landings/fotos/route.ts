import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { esFichaDe } from '@/lib/fichas/db'
import { createSignedUpload } from '@/lib/storage'
import { cuerpo, fallo, noAuth, usuario } from '../_lib'

// POST { fichaId, archivos: [{ mimeType }] } → { subidas: [{ signedUrl, publicUrl }] }. Las fotos
// reales de antes y después suben DIRECTO al bucket (el body de una función de Vercel no pasa de
// 4,5 MB); la landing guarda solo sus URLs.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const Body = z.object({
  fichaId: z.string().uuid(),
  archivos: z.array(z.object({ mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']) })).min(1).max(4),
})

export async function POST(req: NextRequest) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const b = await cuerpo(req, Body)
  if (!b.ok) return b.res
  try {
    if (!(await esFichaDe(b.data.fichaId, uid))) return NextResponse.json({ error: 'No encontramos esa ficha. Recarga la página.' }, { status: 404 })
    const stamp = Date.now()
    const subidas = await Promise.all(
      b.data.archivos.map((a, i) => createSignedUpload(`landing-prueba/${b.data.fichaId}`, `prueba-${stamp}-${i}`, a.mimeType)),
    )
    return NextResponse.json({ subidas })
  } catch (e) {
    return fallo('POST fotos', e, 'No pudimos preparar la subida. Vuelve a intentarlo.')
  }
}
