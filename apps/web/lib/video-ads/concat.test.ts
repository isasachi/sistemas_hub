import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createServer, type Server } from 'node:http'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ffmpegPath from 'ffmpeg-static'
import { concatenarClips, dimensionesDeMp4, SinClips } from './concat'

/**
 * Corre el ffmpeg REAL sobre mp4 de verdad, no sobre un mock. El modo de fallo de un concat
 * mal armado es un ARCHIVO CORRUPTO y no una excepción, así que un test con `spawn` mockeado
 * pasaría exactamente igual con el bug puesto — que es el motivo de que esto exista.
 */

const dur = (ruta: string): number => {
  const r = spawnSync(ffmpegPath!, ['-i', ruta, '-f', 'null', '-'], { encoding: 'utf8' })
  const m = r.stderr.match(/time=(\d+):(\d+):(\d+\.\d+)/g)?.pop()?.match(/(\d+):(\d+):(\d+\.\d+)/)
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : NaN
}

/** Un mp4 mínimo con los MISMOS parámetros que devuelve grok, más el stream mjpeg. */
function generar(ruta: string, segundos: number, color: string, size = '180x320') {
  const r = spawnSync(ffmpegPath!, [
    '-y', '-loglevel', 'error',
    '-f', 'lavfi', '-i', `color=c=${color}:s=${size}:r=24:d=${segundos}`,
    '-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${segundos}`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '2',
    ruta,
  ])
  if (r.status !== 0) throw new Error(r.stderr?.toString().slice(0, 300))
}

describe('concatenarClips', () => {
  let dir: string
  let server: Server
  let base: string

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'concat-test-'))
    generar(join(dir, 'a.mp4'), 2, 'red')
    generar(join(dir, 'b.mp4'), 3, 'blue')
    generar(join(dir, 'horiz.mp4'), 2, 'green', '320x180')
    server = createServer(async (req, res) => {
      // Se lee ANTES de mandar la cabecera: al revés, un 404 llega con los headers ya
      // enviados y el servidor muere con ERR_HTTP_HEADERS_SENT en vez de responder 404.
      let bytes: Buffer | null = null
      try { bytes = await readFile(join(dir, (req.url ?? '').replace(/^\//, ''))) } catch { /* 404 */ }
      if (!bytes) { res.writeHead(404); res.end(); return }
      res.writeHead(200, { 'Content-Type': 'video/mp4' })
      res.end(bytes)
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  }, 60_000)

  afterAll(async () => {
    await new Promise<void>((r) => server.close(() => r()))
    await rm(dir, { recursive: true, force: true })
  })

  it('pega los clips en orden y conserva la duración total', async () => {
    const bytes = await concatenarClips([{ videoUrl: `${base}/a.mp4` }, { videoUrl: `${base}/b.mp4` }])
    const salida = join(dir, 'out.mp4')
    await writeFile(salida, bytes)
    // 2 s + 3 s. La tolerancia es de un fotograma a 24 fps, no de medio segundo.
    expect(dur(salida)).toBeGreaterThan(4.9)
    expect(dur(salida)).toBeLessThan(5.15)
  }, 60_000)

  // ⚠️ Los mp4 de grok traen un tercer stream (mjpeg, la miniatura). Sin el `-map` explícito
  // el resultado depende de qué elija el demuxer y sale un archivo que nadie mira.
  it('devuelve exactamente un stream de video y uno de audio', async () => {
    const bytes = await concatenarClips([{ videoUrl: `${base}/a.mp4` }])
    const salida = join(dir, 'uno.mp4')
    await writeFile(salida, bytes)
    const err = spawnSync(ffmpegPath!, ['-i', salida], { encoding: 'utf8' }).stderr
    expect(err.match(/Stream #0:\d/g) ?? []).toHaveLength(2)
    expect(err).toMatch(/Video: h264/)
    expect(err).toMatch(/Audio: aac/)
  }, 60_000)

  // EL MONTAJE DEL EDITOR (2026-12-11). Con un recorte se recodifica: `-c copy` solo corta en
  // keyframes. Se mide la duración REAL del archivo, que es lo que un corte mal hecho rompe.
  it('recorta: cada tramo dura lo que dice su desde/hasta', async () => {
    const bytes = await concatenarClips([
      { videoUrl: `${base}/a.mp4`, desde: 0.5, hasta: 1.5 },
      { videoUrl: `${base}/b.mp4`, desde: 0, hasta: 2 },
    ])
    const salida = join(dir, 'recorte.mp4')
    await writeFile(salida, bytes)
    // 1 s + 2 s, con un fotograma de tolerancia.
    expect(dur(salida)).toBeGreaterThan(2.9)
    expect(dur(salida)).toBeLessThan(3.1)
    const err = spawnSync(ffmpegPath!, ['-i', salida], { encoding: 'utf8' }).stderr
    expect(err.match(/Stream #0:\d/g) ?? []).toHaveLength(2)
    expect(err).toMatch(/720x1280/)
  }, 120_000)

  it('el mismo clip en dos tramos separados (cortar y mover una parte)', async () => {
    const bytes = await concatenarClips([
      { videoUrl: `${base}/b.mp4`, desde: 0, hasta: 1 },
      { videoUrl: `${base}/a.mp4`, desde: 0, hasta: 2 },
      { videoUrl: `${base}/b.mp4`, desde: 2, hasta: 3 },
    ])
    const salida = join(dir, 'repetido.mp4')
    await writeFile(salida, bytes)
    expect(dur(salida)).toBeGreaterThan(3.9)
    expect(dur(salida)).toBeLessThan(4.1)
  }, 120_000)

  it('reordenar sin recortes sigue sin recodificar y respeta el orden nuevo', async () => {
    const bytes = await concatenarClips([{ videoUrl: `${base}/b.mp4` }, { videoUrl: `${base}/a.mp4` }])
    const salida = join(dir, 'invertido.mp4')
    await writeFile(salida, bytes)
    expect(dur(salida)).toBeGreaterThan(4.9)
    // El primer cuadro es AZUL (b), no rojo (a): el orden del array manda.
    const px = spawnSync(ffmpegPath!, ['-loglevel', 'error', '-i', salida, '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
    const [r, , b] = px.stdout
    expect(b).toBeGreaterThan(r)
  }, 60_000)

  it('dimensionesDeMp4 lee ancho y alto reales', async () => {
    expect(await dimensionesDeMp4(join(dir, 'a.mp4'))).toEqual({ ancho: 180, alto: 320 })
    expect(await dimensionesDeMp4(join(dir, 'horiz.mp4'))).toEqual({ ancho: 320, alto: 180 })
  }, 60_000)

  it('si un clip viene horizontal (16:9) sin recortes, normaliza todo a 720x1280 en vez de mezclar resoluciones', async () => {
    const bytes = await concatenarClips([{ videoUrl: `${base}/a.mp4` }, { videoUrl: `${base}/horiz.mp4` }])
    const salida = join(dir, 'normalizado.mp4')
    await writeFile(salida, bytes)
    expect(await dimensionesDeMp4(salida)).toEqual({ ancho: 720, alto: 1280 })
    const err = spawnSync(ffmpegPath!, ['-i', salida], { encoding: 'utf8' }).stderr
    expect(err.match(/Stream #0:\d/g) ?? []).toHaveLength(2)
    expect(dur(salida)).toBeGreaterThan(3.9)
    expect(dur(salida)).toBeLessThan(4.15)
  }, 120_000)

  it('sin clips lanza SinClips y no un error genérico', async () => {
    await expect(concatenarClips([])).rejects.toBeInstanceOf(SinClips)
  })

  it('un clip que no se puede bajar falla en vez de devolver un mp4 a medias', async () => {
    await expect(
      concatenarClips([{ videoUrl: `${base}/a.mp4` }, { videoUrl: `${base}/no-existe.mp4` }])
    ).rejects.toThrow(/clip 2/)
  }, 60_000)
})
