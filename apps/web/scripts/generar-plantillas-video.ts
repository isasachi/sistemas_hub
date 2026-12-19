/**
 * Genera las PLANTILLAS de video del catálogo (`lib/video-ads/plantillas.ts`) con el pipeline de video
 * del repo, a partir de los guiones de `scripts/plantillas-video/guiones.ts`. PAGADO: imágenes del hub y
 * un render de grok por toma en KIE.
 *
 *   npx tsx scripts/generar-plantillas-video.ts <outDir> [id,id…]
 *   SOLO_ANCLAS=1 …  → corta antes de KIE, para revisar las imágenes antes de pagar los renders
 *
 * Por plantilla: foto del producto inventado → retrato de la persona (si sale alguien) → un ancla por
 * toma (nano-banana-2, como las anclas de producción; la primera de cada espacio es la referencia de
 * lugar de las demás) → un clip por toma en grok (`createVideoTask` con la línea de voz de
 * `armarPromptVideo`) → los clips pegados (`concatenarClips`) → el póster → el DESGLOSE del video
 * terminado (`desglosarVideo`, una sola vez). Todo sube a `ad-uploads/video-plantillas/`.
 *
 * ⚠️ REANUDABLE: cada paso deja su resultado en `<outDir>/<id>/estado.json` (URLs y taskIds) y no se
 * repite. Un render de KIE ya creado está PAGADO: perder su taskId es dinero tirado.
 *
 * ⚠️ La key de KIE es la de la cuenta que el dueño del repo autoriza para estos renders, por
 * `KIE_CUENTA=<userId>`: no hay default a propósito (pagar con la key de otro no puede ser implícito).
 */
import fs from 'fs'
import path from 'path'

const envPath = path.join(process.cwd(), '.env.local')
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf-8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^(['"])(.*)\1$/, '$2')
  }
}

const OUT = process.argv[2] ?? path.join(process.cwd(), '.plantillas-video')
const SOLO = process.argv[3]?.split(',').filter(Boolean) ?? null
/** La cuenta que paga los renders: `KIE_CUENTA=<userId>` (el dueño del repo dice cuál; ver la cabecera). */
const CUENTA_KIE = process.env.KIE_CUENTA ?? null
const ESPERA_RENDER_MS = 20 * 60_000

type Estado = {
  producto?: string
  persona?: string
  anclas: Record<number, string>
  tareas: Record<number, string>
  clips: Record<number, string>
  video?: string
  poster?: string
  forense?: string
}

/** Recomprime (h264 crf creciente, audio tal cual) hasta quedar bajo 12 MB. */
async function bajoTope(mp4: Buffer): Promise<Buffer> {
  const TOPE = 12 * 1024 * 1024
  if (mp4.length <= TOPE) return mp4
  const { spawnSync } = await import('child_process')
  const ffmpeg = (await import('ffmpeg-static')).default as unknown as string
  const os = await import('os')
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plantilla-'))
  const entrada = path.join(tmp, 'in.mp4')
  fs.writeFileSync(entrada, mp4)
  try {
    for (const crf of [26, 29, 32]) {
      const salida = path.join(tmp, `out-${crf}.mp4`)
      const r = spawnSync(ffmpeg, ['-y', '-i', entrada, '-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', salida])
      if (r.status !== 0) throw new Error(`ffmpeg falló: ${r.stderr?.toString().slice(-400)}`)
      const out = fs.readFileSync(salida)
      console.log(`  recomprimido crf ${crf}: ${(mp4.length / 1e6).toFixed(1)} → ${(out.length / 1e6).toFixed(1)} MB`)
      if (out.length <= TOPE) return out
    }
    throw new Error('no bajó de 12 MB ni con crf 32')
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

async function main() {
  const sharp = (await import('sharp')).default
  const { GUIONES } = await import('./plantillas-video/guiones')
  const { CARPETA_PLANTILLAS_VIDEO } = await import('../lib/video-ads/plantillas')
  const { imagen } = await import('../lib/ai-sdk')
  const { NANO_BANANA_2, NANO_BANANA_PRO } = await import('../lib/modelos')
  const { uploadToStorage, fetchAsBase64 } = await import('../lib/storage')
  const { textoDeAncla } = await import('../lib/video-ads/anclas')
  const { armarPromptVideo } = await import('../lib/video-ads/prompts-toma')
  const { VOZ_ESTANDAR, promptDeAvatar } = await import('../lib/video-ads/character')
  const { createVideoTask, getTaskDetail, clampDuration } = await import('../lib/video-ads/kie')
  const { CPS_MAX } = await import('../lib/video-ads/forensic')
  const { concatenarClips, dimensionesDeBuffer } = await import('../lib/video-ads/concat')
  const { asegurarAnclaVertical } = await import('../lib/video-ads/vertical')
  const { desglosarVideo } = await import('../lib/video-ads/motor')
  const { getKieKey } = await import('../lib/user-settings')

  // La key se pide recién al renderizar: las imágenes no la necesitan.
  let key: string | null = null
  const keyKie = async () => {
    if (key) return key
    if (!CUENTA_KIE) throw new Error('falta KIE_CUENTA=<userId> de la cuenta que paga los renders')
    key = await getKieKey(CUENTA_KIE)
    if (!key) throw new Error(`la cuenta ${CUENTA_KIE} no tiene key de KIE`)
    return key
  }

  const bajar = async (url: string) => {
    const b = await fetchAsBase64(url, 25 * 1024 * 1024)
    return { data: Buffer.from(b.data, 'base64'), mediaType: b.mimeType }
  }

  const correr = async (g: (typeof GUIONES)[number]) => {
    const dir = path.join(OUT, g.id)
    fs.mkdirSync(dir, { recursive: true })
    const archivo = path.join(dir, 'estado.json')
    const e: Estado = fs.existsSync(archivo) ? JSON.parse(fs.readFileSync(archivo, 'utf-8')) : { anclas: {}, tareas: {}, clips: {} }
    const guardar = () => fs.writeFileSync(archivo, JSON.stringify(e, null, 2))
    const log = (m: string) => console.log(`[${g.id}] ${m}`)
    const carpeta = `${CARPETA_PLANTILLAS_VIDEO}/${g.id}`

    // ── Producto y persona (inventados) ──
    if (!e.producto) {
      const r = await imagen({ name: 'plantilla_producto', imagenes: [], texto: g.producto.imagen, aspectRatio: '1:1', respaldo: NANO_BANANA_PRO, maxRetries: 0 })
      e.producto = await uploadToStorage(carpeta, r.data, r.mediaType, 'producto')
      guardar(); log(`producto por ${r.model}`)
    }
    if (g.persona && !e.persona) {
      // El acabado de foto real es el del avatar de producción.
      const r = await imagen({ name: 'plantilla_persona', imagenes: [], texto: promptDeAvatar(g.persona), aspectRatio: '9:16', respaldo: NANO_BANANA_PRO, reglaIdioma: false, maxRetries: 0, imageSizeGoogle: '2K' })
      e.persona = await uploadToStorage(carpeta, r.data, r.mediaType, 'persona')
      guardar(); log(`persona por ${r.model}`)
    }

    // ── Un ancla por toma, en orden: la primera de cada espacio es el lugar de las demás ──
    const primeraDe = new Map<number, number>()
    g.tomas.forEach((t, i) => { if (!primeraDe.has(t.espacio)) primeraDe.set(t.espacio, i + 1) })
    for (const [i, t] of g.tomas.entries()) {
      const n = i + 1
      if (e.anclas[n]) continue
      const refs: { tipo: 'persona' | 'producto' | 'lugar'; url: string }[] = []
      if (t.persona !== 'ninguna' && e.persona) refs.push({ tipo: 'persona', url: e.persona })
      if (t.producto) refs.push({ tipo: 'producto', url: e.producto! })
      const lugar = primeraDe.get(t.espacio)!
      if (lugar !== n) refs.push({ tipo: 'lugar', url: e.anclas[lugar] })
      const estiloVisual = g.id === 'motion-graphics' ? 'motion_graphics' : g.estilo === '3d' ? 'animacion_3d' : 'foto'
      const texto = textoDeAncla(t.imagen, refs.map((r) => r.tipo), estiloVisual)
      const r = await imagen({
        name: 'plantilla_ancla', imagenes: await Promise.all(refs.map((x) => bajar(x.url))), texto,
        aspectRatio: '9:16', primarioGoogle: NANO_BANANA_2, respaldo: NANO_BANANA_PRO,
        reglaIdioma: false, maxRetries: 0, imageSizeGoogle: '2K', timeoutGoogleMs: 60_000,
      })
      const vertical = await asegurarAnclaVertical(r.data)
      e.anclas[n] = await uploadToStorage(carpeta, vertical, 'image/jpeg', `ancla-${n}`)
      fs.writeFileSync(path.join(dir, `ancla-${n}.jpg`), vertical)
      guardar(); log(`ancla ${n} por ${r.model} (1080x1920)`)
    }

    if (process.env.SOLO_ANCLAS) { log('anclas listas (SOLO_ANCLAS: sin render)'); return }

    // ── Un clip por toma en grok ──
    const key = await keyKie()
    const voz = { ...VOZ_ESTANDAR[g.voz], acento: `español ${g.acento}` }
    await Promise.all(g.tomas.map(async (t, i) => {
      const n = i + 1
      if (e.clips[n]) return
      if (!e.tareas[n]) {
        const promptBase = t.hablante
          ? [`${t.movimiento.replace(/\.?$/, '.')} ${t.hablante} mueve la boca y dice en voz alta, en español, con una voz aguda, alegre y caricaturesca, con acento ${g.acento}: "${t.locucion}"`, 'Sin texto ni subtítulos en pantalla.'].join('\n\n')
          : armarPromptVideo({ locucion: t.locucion, vozEnOff: t.vozEnOff }, t.movimiento, voz)
        const prompt = promptBase.replace('Sin texto ni subtítulos en pantalla.', 'Formato vertical 9:16. Sin texto ni subtítulos en pantalla.')
        const durationSec = clampDuration(Math.max(t.duracionSeg, t.locucion.length / CPS_MAX))
        e.tareas[n] = await createVideoTask({ images: [{ url: e.anclas[n], role: 'el primer cuadro' }], prompt, durationSec }, key)
        fs.writeFileSync(path.join(dir, `prompt-${n}.txt`), `${durationSec}s\n\n${prompt}`)
        guardar(); log(`toma ${n}: tarea ${e.tareas[n]} (${durationSec}s)`)
      }
      const hasta = Date.now() + ESPERA_RENDER_MS
      while (Date.now() < hasta) {
        await new Promise((r) => setTimeout(r, 15_000))
        const d = await getTaskDetail(e.tareas[n], key).catch(() => null)
        if (d?.state === 'success' && d.videoUrl) {
          const res = await fetch(d.videoUrl, { signal: AbortSignal.timeout(120_000) })
          if (!res.ok) throw new Error(`no se pudo verificar el clip ${n}: HTTP ${res.status}`)
          const buf = Buffer.from(await res.arrayBuffer())
          const dims = await dimensionesDeBuffer(buf)
          if (dims && dims.ancho >= dims.alto) {
            log(`toma ${n}: KIE devolvió horizontal (${dims.ancho}x${dims.alto}) — se descarta para reintentar`)
            delete e.tareas[n]; guardar(); return
          }
          e.clips[n] = d.videoUrl
          guardar()
          log(`toma ${n}: clip listo (${dims ? `${dims.ancho}x${dims.alto}` : '?'})`)
          return
        }
        if (d?.state === 'fail') {
          log(`toma ${n}: FALLÓ (${d.failMsg}) — se borra la tarea para reintentar en la próxima corrida`)
          delete e.tareas[n]; guardar(); return
        }
      }
      log(`toma ${n}: sigue renderizando; vuelve a correr para seguir esperando`)
    }))
    const faltan = g.tomas.map((_, i) => i + 1).filter((n) => !e.clips[n])
    if (faltan.length) { log(`faltan los clips ${faltan.join(', ')}: se corta acá`); return }

    // ── El video, el póster y el desglose ──
    if (!e.video) {
      // El storyboard lee la referencia INLINE con el tope `MAX_VIDEO_MB` (14): un UGC de 4 clips salió
      // de 19 MB. Se recomprime por debajo de 12 MB, con margen.
      // Si ya está pegado en disco se reusa: las URLs de los clips de KIE caducan.
      const local = path.join(dir, `${g.id}.mp4`)
      const mp4 = await bajoTope(fs.existsSync(local) ? fs.readFileSync(local) : await concatenarClips(g.tomas.map((_, i) => ({ videoUrl: e.clips[i + 1] }))))
      fs.writeFileSync(path.join(dir, `${g.id}.mp4`), mp4)
      e.video = await uploadToStorage(CARPETA_PLANTILLAS_VIDEO, mp4, 'video/mp4', g.id)
      guardar(); log(`video ${(mp4.length / 1e6).toFixed(1)} MB`)
    }
    if (!e.poster) {
      const jpg = await sharp((await bajar(e.anclas[1])).data).resize(540, 960, { fit: 'cover' }).jpeg({ quality: 85 }).toBuffer()
      e.poster = await uploadToStorage(CARPETA_PLANTILLAS_VIDEO, jpg, 'image/jpeg', g.id)
      guardar()
    }
    if (!e.forense) {
      const mp4 = fs.readFileSync(path.join(dir, `${g.id}.mp4`))
      const forense = await desglosarVideo({ data: mp4, mediaType: 'video/mp4' }, `plantilla ${g.id}`)
      const json = Buffer.from(JSON.stringify(forense))
      fs.writeFileSync(path.join(dir, 'forense.json'), JSON.stringify(forense, null, 2))
      e.forense = await uploadToStorage(CARPETA_PLANTILLAS_VIDEO, json, 'application/json', `${g.id}.forense`)
      guardar(); log(`desglose: ${forense.cortes.length} cortes`)
    }
    log('LISTA')
  }

  const elegidos = GUIONES.filter((g) => !SOLO || SOLO.includes(g.id))
  const r = await Promise.allSettled(elegidos.map(correr))
  r.forEach((x, i) => { if (x.status === 'rejected') console.error(`[${elegidos[i].id}] ERROR`, x.reason) })
}

main().catch((e) => { console.error(e); process.exit(1) })
