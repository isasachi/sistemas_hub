import { NextRequest, NextResponse } from 'next/server'
import {
  parseProductoId, getFilaServida, listGuardados, insertGuardado, deleteGuardado,
} from '@ph/shared'
import { getUser } from '@/lib/supabase/server'
import { toEntry } from '@/lib/product-hunter/entry'
import { toGuardado } from '@/lib/product-hunter/guardados'
import { fichaPorOrigen, nombresDeFichas } from '@/lib/fichas/db'
import { anticiparTienda } from '@/lib/fichas/tienda'

// Guardados del buscador. ⚠️ Es la ÚNICA escritura del buscador desde Vercel, y
// es chica y por acción del usuario: una fila por click. Ni LLM ni Playwright
// (la regla de costo sigue intacta); re-medir los guardados lo hace el worker
// (`apps/worker/scripts/refresh-guardados.ts`).
//
// Sesión obligatoria con `getUser()` (no la cookie anónima de `readUserId`):
// guardar es personal y no tiene sentido sin cuenta.

export const dynamic = 'force-dynamic'

const noAuth = () => NextResponse.json({ error: 'Inicia sesión para guardar productos.' }, { status: 401 })
const fallo = (where: string, err: unknown) => {
  console.error(`[buscador-productos/guardados ${where}]`, err)
  return NextResponse.json({ error: 'No pudimos actualizar tus guardados. Vuelve a intentarlo.' }, { status: 500 })
}

async function leerId(req: NextRequest): Promise<string | null> {
  try {
    const body = (await req.json()) as { id?: unknown }
    return typeof body.id === 'string' ? body.id : null
  } catch {
    return null
  }
}

export async function GET() {
  const user = await getUser().catch(() => null)
  if (!user) return noAuth()
  try {
    const rows = await listGuardados(user.id)
    // Una ficha archivada no cuenta: el guardado vuelve a ofrecer "Crear ficha".
    const nombres = await nombresDeFichas(user.id, rows.flatMap((r) => (r.ficha_id ? [r.ficha_id] : [])), { activas: true })
    return NextResponse.json({ guardados: rows.map((r) => toGuardado(r, r.ficha_id ? nombres.get(r.ficha_id) ?? null : null)) })
  } catch (err) {
    return fallo('GET', err)
  }
}

export async function POST(req: NextRequest) {
  const user = await getUser().catch(() => null)
  if (!user) return noAuth()
  const ref = parseProductoId((await leerId(req)) ?? '')
  if (!ref) return NextResponse.json({ error: 'Ese producto no existe. Recarga la búsqueda.' }, { status: 400 })
  try {
    // El snapshot sale de la fila del serving, nunca del cliente: el número
    // "al guardar" es contra el que se mide el delta.
    const fila = await getFilaServida(ref)
    if (!fila) return NextResponse.json({ error: 'Ese producto ya no está en el buscador. Recarga la búsqueda.' }, { status: 404 })
    const e = toEntry(fila)
    const ficha = await fichaPorOrigen(user.id, ref.pageId, ref.clusterKey)
    await insertGuardado({
      user_id: user.id,
      page_id: ref.pageId,
      cluster_key: ref.clusterKey,
      niche: ref.niche,
      country: e.country,
      nombre: e.productName ?? e.title ?? e.advertiser,
      anunciante: e.advertiser,
      anuncios_al_guardar: e.adCount,
      // Del cluster: qué parte de la pauta del anunciante es este producto. Con
      // esto el worker re-estima sin re-clusterizar (ver la migración).
      proporcion: 'cluster_key' in fila && fila.muestra_tot > 0 ? fila.muestra_n / fila.muestra_tot : 1,
      ficha_id: ficha?.id ?? null,
    })
    // Quien guarda un producto suele hacer su ficha después: se lee la tienda ya.
    await anticiparTienda(ref, fila)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return fallo('POST', err)
  }
}

export async function DELETE(req: NextRequest) {
  const user = await getUser().catch(() => null)
  if (!user) return noAuth()
  // Se borra por página + producto, sin el nicho: el mismo producto guardado
  // desde otra categoría tiene otro id pero es el mismo guardado.
  const ref = parseProductoId((await leerId(req)) ?? '')
  if (!ref) return NextResponse.json({ error: 'Petición inválida' }, { status: 400 })
  try {
    await deleteGuardado(user.id, ref.pageId, ref.clusterKey)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return fallo('DELETE', err)
  }
}
