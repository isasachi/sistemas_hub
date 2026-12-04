import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { CATEGORIES } from '@ph/shared'
import { getUser } from '@/lib/supabase/server'
import { DESCRIPCION_MAX, RedaccionError, redactarFicha } from '@/lib/fichas/redactar'

// POST { fotoUrl, descripcion, nicho } → { relleno }   Redacta la ficha desde una foto del producto,
// una descripción corta o las dos (sin producto del buscador ni enlace). No guarda nada y no gasta
// créditos (ver `lib/fichas/redactar.ts`).

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
// Texto con visión, con el respaldo si el primario falla.
export const maxDuration = 60

const Body = z.object({
  fotoUrl: z.string().max(1000).nullable(),
  descripcion: z.string().max(DESCRIPCION_MAX * 2).nullable(),
  nicho: z.string().max(40).nullable().optional(),
})

export async function POST(req: NextRequest) {
  const user = await getUser().catch(() => null)
  if (!user) return NextResponse.json({ error: 'Inicia sesión para rellenar tus fichas.' }, { status: 401 })
  let body: unknown
  try { body = await req.json() } catch {
    return NextResponse.json({ error: 'Petición inválida' }, { status: 400 })
  }
  const parsed = Body.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: 'Sube una foto del producto o escribe qué es.' }, { status: 400 })
  const nicho = CATEGORIES.find((c) => c.id === parsed.data.nicho)?.label ?? null
  try {
    return NextResponse.json({ relleno: await redactarFicha(user.id, { ...parsed.data, nicho }) })
  } catch (err) {
    if (err instanceof RedaccionError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[fichas redactar]', err)
    return NextResponse.json({ error: 'No pudimos redactar la ficha. Vuelve a intentarlo o llénala a mano.' }, { status: 500 })
  }
}
