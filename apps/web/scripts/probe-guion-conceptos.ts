/**
 * ¿El guion suelta las palabras FIJAS que pertenecen al producto original? Re-escribe el guion de una
 * sesión por el camino real (`escribirGuion`, sin escribir la base) y muestra, toma por toma, lo
 * guardado contra lo nuevo y los ajustes de concepto que pasaron (o por qué se rechazaron: van al
 * log como `concepto de la toma N rechazado`).
 *
 * Origen (2026-12-11): con la adaptación visual, la imagen de la toma 2 de `bb530417` mostraba dedos
 * aplicando un sérum mientras la voz seguía diciendo "…y con la espátula que" — palabra fija de la
 * plantilla de una crema depilatoria.
 *
 * ⚠️ PAGA: una llamada de texto por tirada, a cargo del hub. No escribe nada.
 *
 *   npx tsx --env-file=.env.local scripts/probe-guion-conceptos.ts <sesión|prefijo> [tiradas=2]
 */
import { createClient } from '@supabase/supabase-js'
import { escribirGuion } from '@/lib/video-ads/motor'
import type { VideoSessionResponse } from '@/lib/video-ads/types'

async function main() {
  const [prefijo, n = '2'] = process.argv.slice(2)
  if (!prefijo) throw new Error('uso: probe-guion-conceptos.ts <sesión> [tiradas]')
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const { data, error } = await db.from('video_sessions').select('*').not('template', 'is', null).order('created_at', { ascending: false }).limit(500)
  if (error) throw error
  const s = (data as VideoSessionResponse[]).find((r) => r.id.startsWith(prefijo))
  if (!s?.template || !s.forensic_analysis) throw new Error(`la sesión ${prefijo} no tiene plantilla ni forense`)

  for (let i = 1; i <= Number(n); i++) {
    const nuevo = await escribirGuion(s.id, s as Parameters<typeof escribirGuion>[1])
    const conceptos = (nuevo.ajustesAndamiaje ?? []).filter((a) => a.motivo.startsWith('concepto:'))
    console.log(`\n═══ tirada ${i}: ${conceptos.length} ajuste(s) de concepto ═══`)
    for (const a of conceptos) console.log(`  toma ${a.n} · ${a.motivo}\n    antes: ${a.antes}\n    ahora: ${a.ahora}`)
    console.log('  guion nuevo:')
    for (const t of nuevo.tomas) console.log(`    ${t.n}: ${t.locucion}`)
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
