import { NextResponse } from 'next/server'
import { plantillasParaElFront } from '@/lib/anuncios/lotes-db'

// GET → { plantillas: PlantillaAnuncio[] }. El catálogo (`lib/anuncios/catalogo.ts`), con la URL de
// la miniatura: el PNG exportado del canvas de Claude Design.

export const dynamic = 'force-dynamic'

export function GET() {
  return NextResponse.json({ plantillas: plantillasParaElFront() })
}
