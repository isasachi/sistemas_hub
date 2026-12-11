/**
 * ¿Arranca el clip de grok desde su imagen ANCLA cuando es la ÚNICA imagen, dice la voz literal y
 * mueve los labios en sincronía? Es la medición que decide si el render por toma se cablea
 * (P10 de docs/refactors/video-ads-2026-12-11.md).
 *
 * La prueba del dueño fuera del hub (grok por KIE + nano-banana) dio n = 1 y en off, que es el caso
 * fácil. Acá: 2 tomas EN CÁMARA (sincronía de labios) + 1 EN OFF, 2 draws por toma (n = 1 no es
 * una medición: ley del repo).
 *
 * Dos fases, para mirar las anclas y los prompts ANTES de gastar renders:
 *
 *   npx tsx --env-file=.env.local scripts/probe-toma-ancla.ts <sesión|prefijo> --preparar
 *     storyboard (1 llamada de video) + prompts (1 de texto) + 3 anclas (nano-banana-2): PAGA EL HUB.
 *     Sube las anclas al bucket de la sesión; NO escribe la fila. Deja todo en $TMPDIR.
 *
 *   npx tsx --env-file=.env.local scripts/probe-toma-ancla.ts <sesión|prefijo> --reescribir [--tomas 5,7]
 *     Re-redacta SOLO el movimiento de las elegidas con las reglas actuales, con las MISMAS anclas
 *     (para medir un cambio de prompt sin regenerar imágenes). 1 llamada de texto del hub.
 *
 *   npx tsx --env-file=.env.local scripts/probe-toma-ancla.ts <sesión|prefijo> --renderizar [draws=2] [--tomas 5,7] [--ronda r2] [--key-de <userId>]
 *     3 tomas × draws renders en KIE con la key DEL USUARIO dueño de la sesión. Sondea hasta que
 *     terminan (tope 20 min) y baja los mp4 a $TMPDIR. No escribe la fila.
 *
 * Qué mirar en cada mp4: (1) el primer cuadro ES el ancla; (2) la locución sale literal; (3) en las
 * tomas en cámara, los labios van con la voz; en la de off, nadie habla en cuadro.
 */
import { createClient } from '@supabase/supabase-js'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { headStorageFile, fetchAsBase64 } from '@/lib/storage'
import { getKieKey } from '@/lib/user-settings'
import { MAX_VIDEO_MB } from '@/lib/video-ads/limits'
import { productoFisico } from '@/lib/video-ads/lotes'
import { analizarStoryboard } from '@/lib/video-ads/storyboard'
import { escribirPromptsToma, tomasVistas } from '@/lib/video-ads/prompts-toma'
import { generarAnclas, type TomaVisual, type TomasVisuales } from '@/lib/video-ads/anclas'
import { depsDeProduccion, huellaVisual } from '@/lib/video-ads/visuales'
import { insumosPorToma, promptDeToma } from '@/lib/video-ads/render-toma'
import { createVideoTask, getTaskDetail } from '@/lib/video-ads/kie'
import type { AdaptedScript } from '@/lib/video-ads/adapt'
import type { VideoSessionResponse } from '@/lib/video-ads/types'

type Fila = VideoSessionResponse & { user_id: string | null }

const aImagen = async (url: string) => {
  const b = await fetchAsBase64(url, 20 * 1024 * 1024)
  return { data: Buffer.from(b.data, 'base64'), mediaType: b.mimeType }
}

/** 2 en cámara (con habla, cara a la vista; lugares distintos si se puede) + 1 en off. */
function elegir(tomas: TomaVisual[], adapted: AdaptedScript): number[] {
  const habla = new Set(adapted.tomas.filter((t) => t.locucion.trim()).map((t) => t.n))
  const enCamara = tomas.filter((t) => habla.has(t.n) && !t.vozEnOff && t.persona === 'rostro')
  const dos: TomaVisual[] = []
  for (const t of enCamara) if (dos.length < 2 && !dos.some((d) => d.espacio === t.espacio)) dos.push(t)
  for (const t of enCamara) if (dos.length < 2 && !dos.includes(t)) dos.push(t)
  const off = tomas.find((t) => habla.has(t.n) && t.vozEnOff)
  if (!off) console.log('⚠️ el storyboard no marcó ninguna toma en off: se miden solo las de cámara')
  return [...dos, ...(off ? [off] : [])].map((t) => t.n)
}

async function main() {
  const args = process.argv.slice(2)
  // `--key-de <userId>`: renderizar con la key de KIE de OTRA cuenta (la del dueño del repo, con su
  // permiso explícito), cuando el dueño de la sesión no tiene una cargada.
  const iKey = args.indexOf('--key-de')
  const keyDe = iKey >= 0 ? args[iKey + 1] : null
  if (iKey >= 0) args.splice(iKey, 2)
  // `--tomas 5,7`: solo esas (de las elegidas). `--ronda r2`: sufijo de los mp4, para no pisar la anterior.
  const iTomas = args.indexOf('--tomas')
  const soloTomas = iTomas >= 0 ? args[iTomas + 1].split(',').map(Number) : null
  if (iTomas >= 0) args.splice(iTomas, 2)
  // `--recuperar 5:2:<taskId>,7:1:<taskId>`: NO crea tareas; sondea y baja las que ya existen (pagadas)
  // cuando una corrida anterior se cayó a mitad del sondeo.
  const iRec = args.indexOf('--recuperar')
  const recuperar = iRec >= 0
    ? args[iRec + 1].split(',').map((x) => { const [toma, draw, taskId] = x.split(':'); return { toma: Number(toma), draw: Number(draw), taskId } })
    : null
  if (iRec >= 0) args.splice(iRec, 2)
  const iRonda = args.indexOf('--ronda')
  const ronda = iRonda >= 0 ? `-${args[iRonda + 1]}` : ''
  if (iRonda >= 0) args.splice(iRonda, 2)
  const [prefijo, fase, draws = '2'] = args
  if (!prefijo || !['--preparar', '--reescribir', '--renderizar'].includes(fase)) {
    throw new Error('uso: probe-toma-ancla.ts <sesión> --preparar | --reescribir | --renderizar [draws] [--tomas 5,7] [--ronda r2] [--key-de <userId>]')
  }
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const { data, error } = await db.from('video_sessions').select('*').not('adapted', 'is', null).order('created_at', { ascending: false }).limit(500)
  if (error) throw error
  const s = (data as Fila[]).find((r) => r.id.startsWith(prefijo))
  if (!s?.adapted || !s.forensic_analysis || !s.avatar_url || !s.product_url || !s.voice_profile || !s.reference_video_url) {
    throw new Error(`la sesión ${prefijo} no tiene guion adaptado, avatar, producto, voz y video de referencia`)
  }
  const dir = join(tmpdir(), `toma-ancla-${s.id.slice(0, 8)}`)
  await mkdir(dir, { recursive: true })
  const guardado = join(dir, 'visuales.json')

  if (fase === '--preparar') {
    await headStorageFile(s.reference_video_url, MAX_VIDEO_MB * 1024 * 1024)
    const v = await fetchAsBase64(s.reference_video_url, MAX_VIDEO_MB * 1024 * 1024)
    const storyboard = await analizarStoryboard({ data: Buffer.from(v.data, 'base64'), mediaType: v.mimeType }, s.forensic_analysis.cortes)
    const vistas = tomasVistas(s.adapted, s.forensic_analysis.cortes, storyboard)
    const prompts = await escribirPromptsToma({
      tomas: vistas,
      producto: { nombre: s.product_name ?? 'el producto', descripcion: productoFisico(s.product_scan?.productDescription ?? '') },
      personaje: s.consistency_block ?? '',
    })
    const porN = new Map(prompts.tomas.map((p) => [p.n, p]))
    const tomas: TomaVisual[] = vistas.map((x) => ({
      n: x.n, espacio: x.corte.espacio, persona: x.corte.persona, producto: x.corte.producto, vozEnOff: x.corte.vozEnOff,
      promptImagen: porN.get(x.n)!.promptImagen, promptMovimiento: porN.get(x.n)!.promptMovimiento, ancla: null, anclaModelo: null,
    }))
    const elegidas = elegir(tomas, s.adapted)
    const r = await generarAnclas(tomas.filter((t) => elegidas.includes(t.n)), { persona: await aImagen(s.avatar_url), producto: await aImagen(s.product_url) }, depsDeProduccion(s.id))
    const final = tomas.map((t) => r.tomas.find((x) => x.n === t.n) ?? t)
    const tv: TomasVisuales = { version: 1, huella: huellaVisual(s), storyboard, tomas: final }
    await writeFile(guardado, JSON.stringify({ tv, elegidas }, null, 2))

    for (const t of final) {
      const marca = elegidas.includes(t.n) ? '★' : ' '
      console.log(`\n${marca} toma ${t.n} · lugar ${t.espacio} · ${t.persona} · producto ${t.producto} · ${t.vozEnOff ? 'EN OFF' : 'en cámara'}`)
      console.log(`  imagen:     ${t.promptImagen}`)
      console.log(`  movimiento: ${t.promptMovimiento}`)
      if (t.ancla) console.log(`  ANCLA (${t.anclaModelo}): ${t.ancla}`)
    }
    console.log(`\nanclas: ${r.generadas} generadas · fallidas: ${r.fallidas.join(', ') || 'ninguna'}`)
    console.log(`guardado en ${guardado} — revisa las anclas y corre --renderizar`)
    return
  }

  const leido = JSON.parse(await readFile(guardado, 'utf8')) as { tv: TomasVisuales; elegidas: number[] }
  const { tv } = leido
  const elegidas = soloTomas ? leido.elegidas.filter((n) => soloTomas.includes(n)) : leido.elegidas

  if (fase === '--reescribir') {
    // Vuelve a redactar SOLO el movimiento de las elegidas con las reglas actuales de
    // `prompts-toma.ts`, conservando su ancla (la imagen ya existe y es la que se mide). La entrada
    // "al arrancar" es el prompt de su ancla; "después", el movimiento guardado. Una llamada de texto.
    const locucion = new Map(s.adapted.tomas.map((t) => [t.n, t]))
    const vistas = tv.tomas.filter((t) => elegidas.includes(t.n)).map((t) => ({
      n: t.n,
      locucion: locucion.get(t.n)?.locucion ?? '',
      duracionSeg: locucion.get(t.n)?.duracionSeg ?? 0,
      corte: {
        n: t.n, quienHabla: t.vozEnOff ? ('voz_en_off' as const) : ('persona_en_cuadro' as const), evidenciaVoz: '', vozEnOff: t.vozEnOff,
        espacio: t.espacio, persona: t.persona, producto: t.producto, primerCuadro: t.promptImagen, movimiento: t.promptMovimiento,
      },
    }))
    const p = await escribirPromptsToma({
      tomas: vistas,
      producto: { nombre: s.product_name ?? 'el producto', descripcion: productoFisico(s.product_scan?.productDescription ?? '') },
      personaje: s.consistency_block ?? '',
    })
    const nuevo = new Map(p.tomas.map((x) => [x.n, x.promptMovimiento]))
    tv.tomas = tv.tomas.map((t) => (nuevo.has(t.n) ? { ...t, promptMovimiento: nuevo.get(t.n)! } : t))
    await writeFile(guardado, JSON.stringify({ tv, elegidas: leido.elegidas }, null, 2))
    for (const v of vistas) console.log(`toma ${v.n}\n  antes:  ${v.corte.movimiento}\n  ahora:  ${nuevo.get(v.n)}`)
    return
  }

  const pagador = keyDe ?? s.user_id
  const key = pagador ? await getKieKey(pagador) : null
  if (!key) throw new Error(keyDe ? `la cuenta ${keyDe} no tiene key de KIE` : 'el dueño de la sesión no tiene key de KIE (usa --key-de <userId>)')
  console.log(`renders con la key de KIE de ${keyDe ? `la cuenta ${keyDe}` : 'el dueño de la sesión'}`)
  const sub: AdaptedScript = { ...s.adapted, tomas: s.adapted.tomas.filter((t) => elegidas.includes(t.n)) }
  const ins = insumosPorToma(sub, tv, s.voice_profile)

  const tareas: { toma: number; draw: number; taskId: string; prompt: string; durationSec: number }[] =
    recuperar?.map((r) => ({ ...r, prompt: '(recuperada)', durationSec: 0 })) ?? []
  for (let i = 0; !recuperar && i < ins.lotes.length; i++) {
    const p = promptDeToma(i, ins)
    for (let d = 1; d <= Number(draws); d++) {
      const taskId = await createVideoTask({ images: p.images, prompt: p.prompt, durationSec: p.durationSec }, key)
      tareas.push({ toma: ins.lotes[i].tomas[0].n, draw: d, taskId, prompt: p.prompt, durationSec: p.durationSec })
      console.log(`toma ${ins.lotes[i].tomas[0].n} draw ${d}: ${taskId} (${p.durationSec} s)`)
    }
  }
  console.log(`\nPROMPTS:\n${[...new Map(tareas.map((t) => [t.toma, t])).values()].map((t) => `── toma ${t.toma}\n${t.prompt}`).join('\n')}`)

  const fin = Date.now() + 20 * 60_000
  const pendientes = new Set(tareas.map((t) => t.taskId))
  while (pendientes.size) {
    // Ley del repo: el presupuesto se comprueba ANTES del await.
    if (Date.now() > fin) { console.log(`⚠️ tope de 20 min: quedan ${pendientes.size} en curso`); break }
    await new Promise((r) => setTimeout(r, 15_000))
    for (const t of tareas.filter((x) => pendientes.has(x.taskId))) {
      // Un corte de red al consultar o al bajar NO tumba la sonda: las otras tareas ya están pagadas
      // (medido: un ECONNRESET a mitad de la ronda 3 dejó 3 tareas corriendo sin quién las bajara).
      try {
        const d = await getTaskDetail(t.taskId, key)
        if (d.state === 'success' && d.videoUrl) {
          const res = await fetch(d.videoUrl, { signal: AbortSignal.timeout(60_000) })
          const archivo = join(dir, `toma${t.toma}${ronda}-draw${t.draw}.mp4`)
          await writeFile(archivo, Buffer.from(await res.arrayBuffer()))
          pendientes.delete(t.taskId)
          console.log(`✓ toma ${t.toma} draw ${t.draw}: ${archivo}`)
        } else if (d.state === 'fail') {
          pendientes.delete(t.taskId)
          console.log(`✗ toma ${t.toma} draw ${t.draw}: ${d.failMsg}`)
        }
      } catch (e) {
        console.log(`… toma ${t.toma} draw ${t.draw}: ${(e as Error).message} — se reintenta en la próxima vuelta`)
      }
    }
  }
  const ancla = new Map(tv.tomas.map((t) => [t.n, t.ancla]))
  console.log(`\nanclas para comparar con el primer cuadro:\n${elegidas.map((n) => `  toma ${n}: ${ancla.get(n)}`).join('\n')}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
