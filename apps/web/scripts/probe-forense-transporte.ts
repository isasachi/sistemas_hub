/**
 * Mide el FORENSE por un transporte dado, N tiradas en seco (no escribe la base), sobre el video
 * de una sesión. Compara el SDK directo de Google (`directo`, el brazo de CONTROL: lo que corría
 * antes del 2026-12-11) contra el AI SDK (`aisdk`) con el MISMO modelo, la misma instrucción y el
 * mismo system prompt: lo único que cambia es el transporte y el JSON Schema que viaja (el AI SDK
 * convierte zod con `io:'input'`, y por eso el forense viaja con su schema de SALIDA).
 *
 * ⚠️ PAGA: una llamada de video a Gemini por tirada, a cargo del hub.
 *
 *   npx tsx --env-file=.env.local scripts/probe-forense-transporte.ts <sesión|prefijo> <directo|aisdk> [tiradas=3]
 *
 * Por tirada: cortes, cortes con hechos (CRUDOS, antes de normalizar: es lo que el schema puede
 * hacer omitir), cámara con movimiento declarado, rellenos de `normalizarHechos`, defectos de
 * `defectosDelForense` y segundos. Al final, la suma. Línea base del 2026-12-11 en
 * `docs/refactors/video-ads-2026-12-11.md`.
 */
import { createClient } from '@supabase/supabase-js'
import { geminiCallStructured } from '@/lib/gemini'
import { VIDEO_SYSTEM_PROMPT, forenseCrudo } from '@/lib/video-ads/llm'
import { buildForensicInstruction, normalizarCamara, normalizarHechos, type ForensicReport } from '@/lib/video-ads/forensic'
import { ForensicReportSchema } from '@/lib/video-ads/types'
import { fetchAsBase64, headStorageFile } from '@/lib/storage'
import { MAX_VIDEO_MB } from '@/lib/video-ads/limits'
import { defectosDelForense } from '@/lib/video-ads/lotes'

// Desde la matriz de cámara el texto de `camara` arranca por el SOPORTE ("selfie sostenida…"), no por
// el movimiento: lo que se mide es que `movimientoCamara` venga declarado (no vacío ni "indeterminado").
const conMovimientoDeclarado = (c: { movimientoCamara?: string }) => !!c.movimientoCamara && !/^indeterminado$/i.test(c.movimientoCamara.trim())

async function tirar(video: { data: string; mimeType: string }, transporte: 'directo' | 'aisdk'): Promise<ForensicReport> {
  if (transporte === 'directo') {
    return geminiCallStructured('forensic_report', ForensicReportSchema, [{ inlineData: video }, { text: buildForensicInstruction() }], 3, VIDEO_SYSTEM_PROMPT)
  }
  return forenseCrudo({ data: Buffer.from(video.data, 'base64'), mediaType: video.mimeType })
}

async function main() {
  const [prefijo, transporte, n = '3'] = process.argv.slice(2)
  if (!prefijo || (transporte !== 'directo' && transporte !== 'aisdk')) {
    throw new Error('uso: probe-forense-transporte.ts <sesión|prefijo> <directo|aisdk> [tiradas]')
  }
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const { data, error } = await db
    .from('video_sessions')
    .select('id, reference_video_url')
    .not('reference_video_url', 'is', null)
    .order('created_at', { ascending: false })
    .limit(500)
  if (error) throw error
  const fila = data!.find((r) => r.id.startsWith(prefijo))
  if (!fila) throw new Error(`no hay sesión con video que empiece por ${prefijo}`)
  const url = fila.reference_video_url as string
  console.log(`sesión ${fila.id} · transporte ${transporte}`)

  await headStorageFile(url, MAX_VIDEO_MB * 1024 * 1024)
  const video = await fetchAsBase64(url, MAX_VIDEO_MB * 1024 * 1024)

  const total = { cortes: 0, conHechos: 0, conMovimiento: 0, rellenos: 0, defectos: 0 }
  for (let i = 1; i <= Number(n); i++) {
    const t0 = Date.now()
    const crudo = normalizarCamara(await tirar(video, transporte))
    const segundos = (Date.now() - t0) / 1000
    const defectos = defectosDelForense(crudo)
    const conHechos = crudo.cortes.filter((c) => c.hechos?.length).length
    const conMovimiento = crudo.cortes.filter(conMovimientoDeclarado).length
    const { rellenos } = normalizarHechos({ ...crudo, caracteresGuion: crudo.guionOriginal.length })
    console.log(
      `tirada ${i}: cortes ${crudo.cortes.length} · con hechos ${conHechos} · cámara con movimiento ${conMovimiento}` +
        ` · rellenos ${rellenos.length} · defectos ${defectos.length} · ${segundos.toFixed(0)} s`,
    )
    for (const d of defectos) console.log(`    ${d}`)
    total.cortes += crudo.cortes.length
    total.conHechos += conHechos
    total.conMovimiento += conMovimiento
    total.rellenos += rellenos.length
    total.defectos += defectos.length
  }
  console.log(
    `\nTOTAL ${transporte}: cortes ${total.cortes} · con hechos ${total.conHechos} · cámara con movimiento ${total.conMovimiento}` +
      ` · rellenos ${total.rellenos} · defectos ${total.defectos}`,
  )
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
