/**
 * ¿Es ESTABLE quién habla en cada corte? Corre el storyboard N veces sobre el mismo video y cuenta,
 * corte por corte, si las tiradas coinciden en `quienHabla` (y en `persona`, que lo condiciona).
 *
 * Origen: con el booleano `vozEnOff`, dos tiradas sobre `8c50ac34` dieron 4/16 tomas en cámara y
 * 0/16. Se reemplazó por `evidenciaVoz` + `quienHabla` con verificación de contradicciones
 * (storyboard.ts); esto mide si alcanzó.
 *
 * ⚠️ PAGA: una llamada de video a Gemini por tirada, a cargo del hub. No escribe nada.
 *
 *   npx tsx --env-file=.env.local scripts/probe-storyboard-voz.ts <sesión|prefijo> [tiradas=3]
 */
import { createClient } from '@supabase/supabase-js'
import { fetchAsBase64, headStorageFile } from '@/lib/storage'
import { MAX_VIDEO_MB } from '@/lib/video-ads/limits'
import { analizarStoryboard, type Storyboard } from '@/lib/video-ads/storyboard'
import type { VideoSessionResponse } from '@/lib/video-ads/types'

async function main() {
  const [prefijo, n = '3'] = process.argv.slice(2)
  if (!prefijo) throw new Error('uso: probe-storyboard-voz.ts <sesión> [tiradas]')
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const { data, error } = await db.from('video_sessions').select('id, reference_video_url, forensic_analysis').not('forensic_analysis', 'is', null).order('created_at', { ascending: false }).limit(500)
  if (error) throw error
  const s = (data as Pick<VideoSessionResponse, 'id' | 'reference_video_url' | 'forensic_analysis'>[]).find((r) => r.id.startsWith(prefijo))
  if (!s?.reference_video_url || !s.forensic_analysis) throw new Error(`sin video o sin forense: ${prefijo}`)
  const cortes = s.forensic_analysis.cortes

  await headStorageFile(s.reference_video_url, MAX_VIDEO_MB * 1024 * 1024)
  const v = await fetchAsBase64(s.reference_video_url, MAX_VIDEO_MB * 1024 * 1024)
  const video = { data: Buffer.from(v.data, 'base64'), mediaType: v.mimeType }

  const tiradas: Storyboard[] = []
  for (let i = 1; i <= Number(n); i++) {
    const t0 = Date.now()
    tiradas.push(await analizarStoryboard(video, cortes))
    console.log(`tirada ${i}: ${((Date.now() - t0) / 1000).toFixed(0)} s`)
  }

  const corto = { persona_en_cuadro: 'CÁMARA', personaje_animado: '3D', voz_en_off: 'off', nadie: '—' } as const
  let estables = 0
  console.log(`\ncorte | ${tiradas.map((_, i) => `t${i + 1}`.padEnd(14)).join(' | ')} | estable · se oye`)
  for (const c of cortes) {
    const votos = tiradas.map((t) => t.cortes.find((x) => x.n === c.n))
    const claves = votos.map((x) => x?.quienHabla ?? '?')
    const estable = claves.every((k) => k === claves[0])
    if (estable) estables++
    console.log(
      `${String(c.n).padStart(5)} | ${votos.map((x) => `${x ? corto[x.quienHabla] : '?'}/${x?.persona ?? '?'}`.padEnd(14)).join(' | ')} | ${estable ? 'sí' : 'NO'} · ${(c.dialogo ?? '').slice(0, 50)}`,
    )
  }
  const enCamara = tiradas.map((t) => t.cortes.filter((x) => x.quienHabla === 'persona_en_cuadro').length)
  console.log(`\nestables ${estables}/${cortes.length} · en cámara por tirada: ${enCamara.join(', ')}`)
  console.log('\nevidencia de la tirada 1:')
  for (const x of tiradas[0].cortes) console.log(`  ${x.n}: [${x.quienHabla}] ${x.evidenciaVoz}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
