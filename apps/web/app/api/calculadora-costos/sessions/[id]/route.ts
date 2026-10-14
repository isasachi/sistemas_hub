import { NextRequest, NextResponse } from 'next/server'
import { deleteAnalisis, getAnalisis, updateAnalisis } from '@/lib/calculadora-costos/db'
import { tituloAlGuardar } from '@/lib/calculadora-costos/historial'
import { readUserId } from '@/lib/product-hunter/session'
import { actualizarMargen, fallo, hojaInvalida, leerInputs, noAuth } from '../_lib'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type Ctx = { params: Promise<{ id: string }> }

const noEncontrado = () =>
  NextResponse.json({ error: 'No encontramos ese análisis. Puede que lo hayas eliminado; revisa el historial.' }, { status: 404 })

export async function GET(_req: NextRequest, { params }: Ctx) {
  const uid = await readUserId()
  if (!uid) return noAuth()
  const { id } = await params
  try {
    const analisis = await getAnalisis(id, uid)
    return analisis ? NextResponse.json({ analisis }) : noEncontrado()
  } catch (err) {
    return fallo('GET', err, 'No pudimos abrir el análisis. Vuelve a intentarlo.')
  }
}

/**
 * PUT { inputs } → { analisis }. Sobrescribe el análisis abierto. El título
 * sigue al tipo de hoja salvo que el usuario lo haya cambiado (`tituloAlGuardar`).
 */
export async function PUT(req: NextRequest, { params }: Ctx) {
  const uid = await readUserId()
  if (!uid) return noAuth()
  const { id } = await params
  let body: { inputs?: unknown }
  try { body = await req.json() } catch {
    return NextResponse.json({ error: 'Petición inválida' }, { status: 400 })
  }
  const inputs = leerInputs(body.inputs)
  if (!inputs) return hojaInvalida()
  try {
    // Se lee antes para el título; la pertenencia la vuelve a exigir el UPDATE.
    const actual = await getAnalisis(id, uid)
    if (!actual) return noEncontrado()
    const analisis = await updateAnalisis(id, uid, inputs, tituloAlGuardar(actual.titulo, inputs))
    if (!analisis) return noEncontrado()
    await actualizarMargen(analisis, uid)
    return NextResponse.json({ analisis })
  } catch (err) {
    return fallo('PUT', err)
  }
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const uid = await readUserId()
  if (!uid) return noAuth()
  const { id } = await params
  try {
    return (await deleteAnalisis(id, uid)) ? NextResponse.json({ ok: true }) : noEncontrado()
  } catch (err) {
    return fallo('DELETE', err, 'No pudimos eliminar el análisis. Vuelve a intentarlo.')
  }
}
