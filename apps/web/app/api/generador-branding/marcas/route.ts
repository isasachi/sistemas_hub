import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { kitsDe, listarMarcas, marcaActual, proponerDireccion } from '@/lib/branding/marcas'
import { nombresDeFichas } from '@/lib/fichas/db'
import { BriefSchema, contexto, cuerpo, fallo, noAuth, usuario } from '../_lib'

// Las marcas de la herramienta nueva de branding (`branding_sessions` con `ficha_id`).
//
// GET  ?fichaId=…&actual=1  → { marca: Marca | null }        (lo que se abre al entrar)
// GET  ?fichaId=…&kits=1    → { kits: BrandKitResumen[] }    (landing y anuncios)
// GET  ?fichaId=…&limit=…   → { marcas: [...] }              (historial; sin fichaId = todas)
// POST { fichaId, brief }   → { marca }                      (proponer dirección = marca NUEVA)
//
// El POST no espera la imagen: crea la marca, lanza el workflow y responde. La vista relee la marca.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(req: NextRequest) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const sp = req.nextUrl.searchParams
  const fichaId = sp.get('fichaId')
  try {
    if (sp.get('actual')) return NextResponse.json({ marca: fichaId ? await marcaActual(uid, fichaId) : null })
    if (sp.get('kits')) return NextResponse.json({ kits: fichaId ? await kitsDe(uid, fichaId) : [] })
    const limit = Math.min(100, Math.max(1, Number(sp.get('limit')) || 50))
    const marcas = await listarMarcas(uid, fichaId, limit)
    const nombres = await nombresDeFichas(uid, [...new Set(marcas.map((m) => m.fichaId))])
    return NextResponse.json({ marcas: marcas.map((m) => ({ ...m, fichaNombre: nombres.get(m.fichaId) ?? null })) })
  } catch (e) {
    return fallo('GET marcas', e, 'No pudimos cargar tus marcas. Recarga la página.')
  }
}

const Body = z.object({ fichaId: z.string().uuid(), brief: BriefSchema })

export async function POST(req: NextRequest) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const b = await cuerpo(req, Body)
  if (!b.ok) return b.res
  try {
    return NextResponse.json({ marca: await proponerDireccion(await contexto(uid), b.data.fichaId, b.data.brief) })
  } catch (e) {
    return fallo('POST marcas', e, 'No pudimos empezar tu marca. No se cobró: vuelve a intentarlo.')
  }
}
