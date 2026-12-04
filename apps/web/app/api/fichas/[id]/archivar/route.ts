import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getUser } from '@/lib/supabase/server'
import { archivarFicha } from '@/lib/fichas/db'

export const dynamic = 'force-dynamic'

// POST { archivada } → { ficha }   "Eliminar ficha" la archiva (true) y "Restaurar" la devuelve (false).
// No se borra la fila: se llevaría en cascada los lotes de anuncios (ver la migración 20261113000001).

const Body = z.object({ archivada: z.boolean() })

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getUser().catch(() => null)
  if (!user) return NextResponse.json({ error: 'Inicia sesión para editar tus fichas.' }, { status: 401 })
  const { id } = await params
  let body: unknown
  try { body = await req.json() } catch {
    return NextResponse.json({ error: 'Petición inválida' }, { status: 400 })
  }
  const parsed = Body.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: 'Petición inválida' }, { status: 400 })
  try {
    const ficha = await archivarFicha(id, user.id, parsed.data.archivada)
    if (!ficha) return NextResponse.json({ error: 'No encontramos esa ficha. Recarga la página.' }, { status: 404 })
    return NextResponse.json({ ficha })
  } catch (err) {
    console.error('[fichas archivar]', err)
    return NextResponse.json(
      { error: parsed.data.archivada ? 'No pudimos eliminar la ficha. Vuelve a intentarlo.' : 'No pudimos restaurar la ficha. Vuelve a intentarlo.' },
      { status: 500 },
    )
  }
}
