import { NextRequest, NextResponse } from 'next/server'
import { categoryOf, linkGuardadoFicha, parseProductoId } from '@ph/shared'
import { getUser } from '@/lib/supabase/server'
import { createFicha, fichaInputSchema, getFicha, listFichas, toFicha } from '@/lib/fichas/db'
import { completarAlCrear } from '@/lib/fichas/tienda'

// Fichas de producto del usuario: la barra superior las lista y todas las
// herramientas leen la activa. Sesión obligatoria (`getUser`, sin la cookie
// anónima): una ficha es del dueño de la cuenta.

export const dynamic = 'force-dynamic'

const noAuth = () => NextResponse.json({ error: 'Inicia sesión para ver tus fichas.' }, { status: 401 })

export async function GET() {
  const user = await getUser().catch(() => null)
  if (!user) return noAuth()
  try {
    return NextResponse.json({ fichas: await listFichas(user.id) })
  } catch (err) {
    console.error('[fichas GET]', err)
    return NextResponse.json({ error: 'No pudimos cargar tus fichas. Recarga la página.' }, { status: 500 })
  }
}

/**
 * Crea una ficha. Con `productoId` (un id del buscador) la ficha nace de ese
 * producto: queda registrado su origen, hereda la categoría del nicho si no
 * trae una, si el producto está guardado el guardado pasa a "Ya es tu ficha", y
 * se completa desde la tienda del anunciante (en el acto si ya estaba leída;
 * si no, la encola para el worker).
 */
export async function POST(req: NextRequest) {
  const user = await getUser().catch(() => null)
  if (!user) return noAuth()
  let body: { ficha?: unknown; productoId?: unknown }
  try { body = await req.json() } catch {
    return NextResponse.json({ error: 'Petición inválida' }, { status: 400 })
  }
  const parsed = fichaInputSchema.safeParse(body.ficha)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Revisa los datos de la ficha.' }, { status: 400 })
  }
  const ref = typeof body.productoId === 'string' ? parseProductoId(body.productoId) : null
  const input = { ...parsed.data, nicho: parsed.data.nicho ?? (ref ? categoryOf(ref.niche) : null) }
  try {
    let row = await createFicha(user.id, input, ref)
    if (ref) {
      await linkGuardadoFicha(user.id, ref.pageId, ref.clusterKey, row.id)
      row = await completarAlCrear(user.id, row, ref)
      // Se relee con el estado de la tienda ("Completando desde la tienda…").
      return NextResponse.json({ ficha: (await getFicha(row.id, user.id)) ?? toFicha(row) })
    }
    return NextResponse.json({ ficha: toFicha(row) })
  } catch (err) {
    console.error('[fichas POST]', err)
    return NextResponse.json({ error: 'No pudimos crear la ficha. Vuelve a intentarlo.' }, { status: 500 })
  }
}
