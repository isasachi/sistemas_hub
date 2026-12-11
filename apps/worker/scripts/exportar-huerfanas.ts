// Exporta a CSV (gzip) las filas HUÉRFANAS de `ph_raw_products` antes de purgarlas
// (migración 20261211000004): `pendiente`/`inactivo` sin ningún cluster y con más de
// N días sin volver a verse. Solo LEE.
//   npx tsx scripts/exportar-huerfanas.ts <salida.csv.gz> [dias=30]
//
// Pagina de a 1000 por la clave (niche, page_id): PostgREST corta en 1000 filas.
// `raw_data` (jsonb) va como JSON en su celda.
import './bootstrap'
import { createWriteStream } from 'node:fs'
import { createGzip } from 'node:zlib'
import { createClient } from '@supabase/supabase-js'

const celda = (v: unknown): string => {
  if (v === null || v === undefined) return ''
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

async function main() {
  const [salida, diasArg = '30'] = process.argv.slice(2)
  if (!salida) throw new Error('uso: exportar-huerfanas.ts <salida.csv.gz> [dias]')
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } })
  const gz = createGzip()
  const out = createWriteStream(salida)
  gz.pipe(out)

  let columnas: string[] | null = null
  let despues: { niche: string; page_id: string } | null = null
  let total = 0
  for (;;) {
    const { data, error } = await db.rpc('ph_raw_huerfanas', {
      p_dias: Number(diasArg),
      p_despues_niche: despues?.niche ?? null,
      p_despues_page: despues?.page_id ?? null,
      p_limite: 1000,
    })
    if (error) throw new Error(error.message)
    const filas = (data ?? []) as Record<string, unknown>[]
    if (!filas.length) break
    if (!columnas) {
      columnas = Object.keys(filas[0])
      gz.write(columnas.join(',') + '\n')
    }
    for (const f of filas) gz.write(columnas.map((c) => celda(f[c])).join(',') + '\n')
    total += filas.length
    const ultima = filas[filas.length - 1]
    despues = { niche: String(ultima.niche), page_id: String(ultima.page_id) }
    if (total % 20000 < 1000) console.log(`· ${total} filas`)
  }
  gz.end()
  await new Promise<void>((ok) => out.on('finish', () => ok()))
  console.log(`listo: ${total} filas → ${salida}`)
}

main().catch((e) => { console.error(e); process.exit(1) })
