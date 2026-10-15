import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getUser } from '@/lib/supabase/server'
import { createSignedUpload } from '@/lib/storage'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Firma la subida de una foto de la ficha. La foto no pasa por la ruta (el body
// de una función de Vercel está topado en 4.5 MB): el navegador hace
// `PUT signedUrl` y después guarda la `url` en la ficha (`PATCH /api/fichas/:id`),
// que solo acepta URLs de nuestro Storage.

const BodySchema = z.object({
  tipo: z.enum(['image/jpeg', 'image/png', 'image/webp']),
})

export async function POST(req: NextRequest) {
  const user = await getUser().catch(() => null)
  if (!user) return NextResponse.json({ error: 'Inicia sesión para subir fotos.' }, { status: 401 })
  let body: unknown
  try { body = await req.json() } catch {
    return NextResponse.json({ error: 'Petición inválida' }, { status: 400 })
  }
  const parsed = BodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Sube la foto en JPG, PNG o WebP.' }, { status: 400 })
  }
  try {
    const { signedUrl, publicUrl } = await createSignedUpload(`fichas/${user.id}`, randomUUID(), parsed.data.tipo)
    return NextResponse.json({ subida: signedUrl, url: publicUrl })
  } catch (err) {
    console.error('[fichas/fotos]', err)
    return NextResponse.json({ error: 'No pudimos preparar la subida. Vuelve a intentarlo.' }, { status: 500 })
  }
}
