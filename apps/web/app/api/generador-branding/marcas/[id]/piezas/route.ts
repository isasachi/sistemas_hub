import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { generarPiezas } from '@/lib/branding/marcas'
import { contexto, cuerpo, fallo, noAuth, usuario } from '../../../_lib'

// POST { fotoReferencia, envaseUrl } → { marca }   Etiqueta y mockup con el logo elegido. La FORMA del
// producto sale de `envaseUrl` (el envase que el usuario subió en Branding: solo su formato) o, si no
// viene, de `fotoReferencia` (una foto de la ficha); ninguna = desde la descripción. No espera las
// imágenes: lanza el workflow.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type P = { params: Promise<{ id: string }> }

const Body = z.object({
  fotoReferencia: z.string().url().max(1000).nullable(),
  envaseUrl: z.string().url().max(1000).nullable().optional(),
})

export async function POST(req: NextRequest, { params }: P) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const { id } = await params
  const b = await cuerpo(req, Body)
  if (!b.ok) return b.res
  try {
    return NextResponse.json({ marca: await generarPiezas(await contexto(uid), id, b.data.fotoReferencia, b.data.envaseUrl ?? null) })
  } catch (e) {
    return fallo('POST piezas', e, 'No pudimos empezar la etiqueta y el mockup. No se cobró: vuelve a intentarlo.')
  }
}
