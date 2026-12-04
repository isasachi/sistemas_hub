import { NextResponse } from 'next/server'
import { getUser } from '@/lib/supabase/server'
import { listFichasArchivadas } from '@/lib/fichas/db'

// GET → { fichas }   Las fichas que el usuario eliminó (archivadas), para restaurarlas.

export const dynamic = 'force-dynamic'

export async function GET() {
  const user = await getUser().catch(() => null)
  if (!user) return NextResponse.json({ error: 'Inicia sesión para ver tus fichas.' }, { status: 401 })
  try {
    return NextResponse.json({ fichas: await listFichasArchivadas(user.id) })
  } catch (err) {
    console.error('[fichas archivadas GET]', err)
    return NextResponse.json({ error: 'No pudimos cargar tus fichas eliminadas. Recarga la página.' }, { status: 500 })
  }
}
