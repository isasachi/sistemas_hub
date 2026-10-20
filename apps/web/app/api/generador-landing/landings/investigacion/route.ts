import { NextRequest, NextResponse } from 'next/server'
import { extractResearchDocument, MAX_DOC_BYTES } from '@/lib/landing-v2/document'
import { fallo, noAuth, usuario } from '../_lib'

// POST multipart `file` (PDF o .docx, hasta 4 MB) → { texto, archivo }. Extrae el texto sin LLM y no
// guarda nada: lo guarda la landing cuando el usuario analiza o guarda.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

export async function POST(req: NextRequest) {
  const uid = await usuario()
  if (!uid) return noAuth()
  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File) || !file.size) return NextResponse.json({ error: 'No llegó ningún archivo. Vuelve a adjuntarlo.' }, { status: 400 })
  if (file.size > MAX_DOC_BYTES) return NextResponse.json({ error: 'El archivo pesa más de 4 MB. Sube uno más liviano o pega el texto.' }, { status: 400 })
  try {
    const texto = await extractResearchDocument(Buffer.from(await file.arrayBuffer()), file.name)
    return NextResponse.json({ texto, archivo: file.name })
  } catch (e) {
    return fallo('POST investigación', e, 'No pudimos leer el archivo. Pega el texto en su lugar.')
  }
}
