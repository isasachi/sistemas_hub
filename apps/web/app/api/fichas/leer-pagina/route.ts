import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { CATEGORIES } from '@ph/shared'
import { getUser } from '@/lib/supabase/server'
import { leerPagina, PaginaError } from '@/lib/fichas/pagina'

// POST { url, nicho } → { pagina }   Lee la página de un producto para rellenar la ficha en el
// editor. No guarda nada y no gasta créditos (ver `lib/fichas/pagina.ts`).

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
// Lectura (12 s por petición, con redirects) + 4 fotos + redacción con respaldo.
export const maxDuration = 90

const Body = z.object({
  url: z.string().trim().min(1).max(2000),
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
  if (!parsed.success) return NextResponse.json({ error: 'Pega el enlace de la página del producto.' }, { status: 400 })
  const nicho = CATEGORIES.find((c) => c.id === parsed.data.nicho)?.label ?? null
  try {
    return NextResponse.json({ pagina: await leerPagina(user.id, parsed.data.url, nicho) })
  } catch (err) {
    if (err instanceof PaginaError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[fichas leer-pagina]', err)
    return NextResponse.json({ error: 'No pudimos leer esa página. Vuelve a intentarlo o llena la ficha a mano.' }, { status: 500 })
  }
}
