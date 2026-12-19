import { spawn } from 'node:child_process'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ffmpegPath from 'ffmpeg-static'

/**
 * LOS N CLIPS EN UN SOLO MP4.
 * ---------------------------------------------------------------------------
 * El entregable de esta tool son N clips independientes porque el spec reparte el render en
 * lotes, pero lo que el usuario pidió —y lo que se sube a una red social— es UN video.
 *
 * ⚠️ **EL MOTIVO QUE ESTE REPO REPETÍA PARA NO HACERLO ERA FALSO.** Durante mucho tiempo se
 * dijo "no hay ffmpeg en `apps/web` (Vercel)", describiendo el límite viejo de 250 MB de
 * serverless que nadie volvió a revisar: `vercel.json` tiene `"fluid": true`, o sea Fluid
 * Compute, donde el paquete llega a **5 GB** y `ffmpeg-static` pesa ~80 MB.
 *
 * ⚠️ **`-c copy`, SIN RE-ENCODE, y eso está medido, no supuesto.** Los tres clips reales
 * comprobados salen todos de grok con parámetros idénticos —h264 720x1280 yuv420p 24 fps,
 * aac 48 kHz estéreo— así que el demuxer `concat` los pega sin tocar un solo fotograma.
 * Importa por el costo: Vercel cobra **Active CPU**, y un re-encode de medio minuto de video
 * lo consumiría de verdad mientras que `-c copy` es esencialmente E/S.
 *
 * ⚠️ **EL `-map` EXPLÍCITO NO ES DECORACIÓN.** Los mp4 de grok traen un TERCER stream
 * (`mjpeg`, la miniatura) además de video y audio. Sin `-map 0:v:0 -map 0:a:0` el resultado
 * depende de qué elija el demuxer, y el modo de fallo de un concat mal mapeado es un archivo
 * corrupto —no un error—, que es exactamente lo que nadie mira antes de publicar.
 */

/**
 * Un tramo del video final, en el orden en que va: un clip ya renderizado, entero o recortado
 * (`desde`/`hasta` en segundos dentro del clip; lo arma el editor, montaje.ts). La misma URL puede
 * repetirse (un clip cortado en dos tramos separados).
 */
export type ClipListo = { videoUrl: string; desde?: number; hasta?: number }

/** Resolución y cadencia del video recodificado: las de grok (720x1280, 24 fps). */
const ANCHO = 720
const ALTO = 1280
const FPS = 24

export class SinClips extends Error {}

/**
 * Baja los clips y los pega en un mp4. Devuelve los bytes.
 *
 * ⚠️ Se PEGA EN ORDEN DEL ARRAY: `lotes` ya está ordenado por el reparto, así que quien
 * llame no debe reordenar ni filtrar los fallidos hacia el final — un lote caído se salta,
 * y saltarlo cambia el guión, cosa que la ruta tiene que decirle al usuario.
 */
export type VideoDimensiones = { ancho: number; alto: number }

/**
 * Lee el ancho y alto del primer stream de video de un mp4 usando ffmpeg.
 * Si el stream trae rotación de ±90°/270°, intercambia las dimensiones para devolver
 * la orientación visual real. Devuelve `null` si no se puede leer (fail-open).
 */
export async function dimensionesDeMp4(ruta: string): Promise<VideoDimensiones | null> {
  if (!ffmpegPath) return null
  const stderr = await leerStderr(ffmpegPath, ['-i', ruta]).catch(() => '')
  const videoLine = stderr.split(/\r?\n/).find((l) => /Stream #.*Video:/.test(l))
  if (!videoLine) return null
  const m = videoLine.match(/,\s*(\d{2,5})x(\d{2,5})(?:[\s,]|$)/)
  if (!m) return null
  const ancho = Number(m[1])
  const alto = Number(m[2])
  if (!Number.isFinite(ancho) || !Number.isFinite(alto) || ancho <= 0 || alto <= 0) return null
  const rot = stderr.match(/rotation of\s+(-?\d+(?:\.\d+)?)\s*degrees/i)
  if (rot) {
    const deg = Math.abs(Math.round(Number(rot[1]))) % 360
    if (deg === 90 || deg === 270) return { ancho: alto, alto: ancho }
  }
  return { ancho, alto }
}

/** Versión sobre Buffer: escribe a un archivo temporal y limpia al salir. */
export async function dimensionesDeBuffer(buf: Buffer): Promise<VideoDimensiones | null> {
  if (!ffmpegPath || !buf.length) return null
  const dir = await mkdtemp(join(tmpdir(), 'video-ads-probe-'))
  try {
    const ruta = join(dir, 'clip.mp4')
    await writeFile(ruta, buf)
    return await dimensionesDeMp4(ruta)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export async function concatenarClips(clips: ClipListo[]): Promise<Buffer> {
  if (!clips.length) throw new SinClips('No hay ningún clip renderizado todavía')
  if (!ffmpegPath) throw new Error('ffmpeg-static no resolvió un binario en esta plataforma')

  const dir = await mkdtemp(join(tmpdir(), 'video-ads-concat-'))
  try {
    // Cada URL se baja UNA vez aunque el montaje la use en varios tramos.
    const rutaDe = new Map<string, string>()
    for (const c of clips) {
      if (rutaDe.has(c.videoUrl)) continue
      const i = rutaDe.size
      const res = await fetch(c.videoUrl, { signal: AbortSignal.timeout(120_000) })
      if (!res.ok) throw new Error(`No se pudo bajar el clip ${i + 1}: ${res.status}`)
      const ruta = join(dir, `clip-${i}.mp4`)
      await writeFile(ruta, Buffer.from(await res.arrayBuffer()))
      rutaDe.set(c.videoUrl, ruta)
    }
    const rutas = clips.map((c) => rutaDe.get(c.videoUrl)!)

    if (clips.some((c) => c.desde !== undefined || c.hasta !== undefined)) return await recortarYPegar(clips, rutas, dir)

    // Verifica dimensiones antes de `-c copy`: si algún clip salió horizontal o con otra
    // resolución, el demuxer concat produce un MP4 corrupto con frames de tamaños mezclados.
    const unicas = [...rutaDe.values()]
    const dims = await Promise.all(unicas.map((r) => dimensionesDeMp4(r)))
    const todasConocidas = dims.every((d): d is VideoDimensiones => d !== null)
    const primero = dims[0]
    const igualesYVerticales =
      todasConocidas &&
      !!primero &&
      dims.every((d) => d.ancho < d.alto && d.ancho === primero.ancho && d.alto === primero.alto)
    if (!igualesYVerticales) {
      console.warn('[video-ads/concat] clips con distinta resolución u orientación; se normaliza a 720x1280:', dims)
      return await recortarYPegar(clips, rutas, dir)
    }

    // El formato de la lista del demuxer escapa la comilla simple como '\''.
    const lista = join(dir, 'lista.txt')
    await writeFile(lista, rutas.map((r) => `file '${r.replace(/'/g, "'\\''")}'`).join('\n'))

    const salida = join(dir, 'final.mp4')
    await correr(ffmpegPath, [
      '-y', '-loglevel', 'error',
      '-f', 'concat', '-safe', '0', '-i', lista,
      '-map', '0:v:0', '-map', '0:a:0',
      '-c', 'copy',
      // Mueve el índice al principio: sin esto el video no empieza a reproducirse hasta
      // haberse descargado entero, que es lo que hace parecer roto un mp4 que está bien.
      '-movflags', '+faststart',
      salida,
    ])
    return await readFile(salida)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/**
 * CON RECORTES: re-encode. Cortar con `-c copy` solo puede hacerse en keyframes (cada ~2 s en los
 * clips de grok): el corte saldría hasta 2 s corrido de donde el usuario lo puso. Por eso, y SOLO
 * cuando hay un recorte, cada tramo pasa por `trim`/`atrim` y se pega con el filtro `concat`.
 * Cuesta Active CPU (ver arriba): un anuncio de ~45 s en `veryfast` son segundos, no minutos. Escala
 * y rellena a 720x1280 por si un clip viniera con otra resolución (el filtro `concat` exige iguales).
 */
async function recortarYPegar(clips: ClipListo[], rutas: string[], dir: string): Promise<Buffer> {
  const entradas = [...new Set(rutas)]
  const idx = new Map(entradas.map((r, i) => [r, i]))
  const filtros: string[] = []
  const pares: string[] = []
  clips.forEach((c, k) => {
    const i = idx.get(rutas[k])!
    const rango = [c.desde !== undefined ? `start=${c.desde.toFixed(3)}` : '', c.hasta !== undefined ? `end=${c.hasta.toFixed(3)}` : '']
      .filter(Boolean).join(':')
    const t = rango ? `trim=${rango},` : ''
    const at = rango ? `atrim=${rango},` : ''
    filtros.push(
      `[${i}:v:0]${t}setpts=PTS-STARTPTS,scale=${ANCHO}:${ALTO}:force_original_aspect_ratio=decrease,` +
        `pad=${ANCHO}:${ALTO}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${FPS}[v${k}]`,
      `[${i}:a:0]${at}asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo[a${k}]`,
    )
    pares.push(`[v${k}][a${k}]`)
  })
  filtros.push(`${pares.join('')}concat=n=${clips.length}:v=1:a=1[v][a]`)

  const salida = join(dir, 'final.mp4')
  await correr(ffmpegPath!, [
    '-y', '-loglevel', 'error',
    ...entradas.flatMap((r) => ['-i', r]),
    '-filter_complex', filtros.join(';'),
    '-map', '[v]', '-map', '[a]',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k',
    '-movflags', '+faststart',
    salida,
  ])
  return readFile(salida)
}

function leerStderr(bin: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args)
    let err = ''
    p.stderr.on('data', (d) => { err += String(d) })
    p.on('error', reject)
    p.on('close', () => resolve(err))
  })
}

function correr(bin: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args)
    let err = ''
    p.stderr.on('data', (d) => { err += String(d) })
    p.on('error', reject)
    p.on('close', (code) => {
      code === 0 ? resolve() : reject(new Error(`ffmpeg salió con ${code}: ${err.slice(0, 500)}`))
    })
  })
}
