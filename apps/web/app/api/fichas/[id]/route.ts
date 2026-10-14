import { NextRequest, NextResponse } from 'next/server'
import { getUser } from '@/lib/supabase/server'
import { fichaPatchSchema, updateFicha } from '@/lib/fichas/db'

export const dynamic = 'force-dynamic'

/** Edita una ficha propia. Con el id de otro usuario devuelve 404, no "ok". */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getUser().catch(() => null)
  if (!user) return NextResponse.json({ error: 'Inicia sesión para editar tus fichas.' }, { status: 401 })
  const { id } = await params
  let body: unknown
  try { body = await req.json() } catch {
    return NextResponse.json({ error: 'Petición inválida' }, { status: 400 })
  }
  const parsed = fichaPatchSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Revisa los datos de la ficha.' }, { status: 400 })
  }
  try {
    const ficha = await updateFicha(id, user.id, parsed.data)
    if (!ficha) return NextResponse.json({ error: 'No encontramos esa ficha. Recarga la página.' }, { status: 404 })
    return NextResponse.json({ ficha })
  } catch (err) {
    console.error('[fichas PATCH]', err)
    return NextResponse.json({ error: 'No pudimos guardar la ficha. Vuelve a intentarlo.' }, { status: 500 })
  }
}
