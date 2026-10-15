import http2 from 'node:http2'
import zlib from 'node:zlib'
import { EXTRACTOR_JS, type SsrResult } from './ssr-fetch'

// Lectura de la Ad Library por HTTP/2 puro, SIN navegador.
//
// Medido el 2026-10-14 (ver apps/worker/deploy/PLAN-worker-sin-navegador.md):
// el "403 al fetch plano" que documentaba la doctrina no es un bloqueo de IP,
// es un challenge JS, y la segunda condición es que la petición vaya por HTTP/2:
//
//   GET  /ads/library/?…            → 403 con un script que hace POST a /__rd_verify_<token>
//   POST /__rd_verify_<token>       → 200 + Set-Cookie: rd_challenge=… (Max-Age 86400)
//   GET  /ads/library/?… (+cookie)  → 200 con el HTML SSR ("search_results_connection")
//
// Con HTTP/1.1 (el `fetch` de Node) Meta responde 400 aunque la cookie sea
// válida. Por eso `node:http2` y no `fetch`.
//
// Es la semilla de la Fase 1 del plan: la misma salida que `readConnection`
// (`SsrResult`), para que los call sites de `ssr-fetch.ts` puedan cambiar de
// camino sin cambiar de contrato. ⚠️ Igual que allá: `null` es INCONCLUSO,
// nunca "no tiene anuncios".

const ORIGIN = 'https://www.facebook.com'
const TIMEOUT_MS = 25_000
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const NAV: Record<string, string> = {
  'user-agent': UA,
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'accept-language': 'es-419,es;q=0.9',
  'accept-encoding': 'gzip, deflate, br',
  'sec-fetch-dest': 'document',
  'sec-fetch-mode': 'navigate',
  'sec-fetch-site': 'none',
  'upgrade-insecure-requests': '1',
}

// El extractor vive como texto en ssr-fetch.ts (para pasarlo al browser); acá
// se evalúa una vez. Es la MISMA función, no una copia.
const extraer = new Function(`return (${EXTRACTOR_JS})`)() as (html: string) => SsrResult | null

export interface RespuestaHttp {
  status: number
  html: string
  /** Bytes que viajaron por la red (comprimidos). */
  bytesRed: number
  ms: number
}

export class MetaHttp {
  private session: http2.ClientHttp2Session | null = null
  private cookie: string | null = null
  /** Cuántas veces hubo que resolver el challenge con una cookie ya puesta (señal de que Meta la invalidó). */
  rechallenges = 0

  private sesion(): http2.ClientHttp2Session {
    if (!this.session || this.session.closed || this.session.destroyed) {
      this.session = http2.connect(ORIGIN)
      this.session.on('error', () => {
        /* la próxima petición reconecta */
      })
    }
    return this.session
  }

  private pedir(path: string, headers: Record<string, string>): Promise<RespuestaHttp> {
    const t0 = Date.now()
    return new Promise((resolve, reject) => {
      const req = this.sesion().request({ ':method': 'GET', ':path': path, ...headers })
      const chunks: Buffer[] = []
      let res: http2.IncomingHttpHeaders = {}
      const timer = setTimeout(() => {
        req.close(http2.constants.NGHTTP2_CANCEL)
        reject(new Error(`timeout ${TIMEOUT_MS} ms en GET ${path.slice(0, 60)}`))
      }, TIMEOUT_MS)
      req.on('response', (h) => (res = h))
      req.on('data', (c: Buffer) => chunks.push(c))
      req.on('end', () => {
        clearTimeout(timer)
        const crudo = Buffer.concat(chunks)
        let body = crudo
        try {
          const enc = res['content-encoding']
          if (enc === 'gzip') body = zlib.gunzipSync(crudo)
          else if (enc === 'br') body = zlib.brotliDecompressSync(crudo)
          else if (enc === 'deflate') body = zlib.inflateSync(crudo)
        } catch (e) {
          return reject(e)
        }
        resolve({ status: Number(res[':status'] ?? 0), html: body.toString('utf8'), bytesRed: crudo.length, ms: Date.now() - t0 })
      })
      req.on('error', (e) => {
        clearTimeout(timer)
        reject(e)
      })
      req.end()
    })
  }

  /** GET de una URL de la Ad Library, resolviendo el challenge si aparece. */
  async get(url: string): Promise<RespuestaHttp> {
    const path = url.startsWith(ORIGIN) ? url.slice(ORIGIN.length) : url
    let r = await this.pedir(path, this.cookie ? { ...NAV, cookie: this.cookie } : NAV)
    const ch = r.html.match(/\/__rd_verify_[^'"]*/)?.[0]
    if (r.status === 403 && ch) {
      if (this.cookie) this.rechallenges++
      this.cookie = await this.cookieDelChallenge(path, ch)
      r = await this.pedir(path, { ...NAV, cookie: this.cookie })
    }
    return r
  }

  private cookieDelChallenge(path: string, challengePath: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const req = this.sesion().request({
        ':method': 'POST',
        ':path': challengePath,
        'user-agent': UA,
        accept: '*/*',
        referer: ORIGIN + path,
        origin: ORIGIN,
        'sec-fetch-site': 'same-origin',
        'sec-fetch-mode': 'cors',
        'sec-fetch-dest': 'empty',
      })
      const timer = setTimeout(() => {
        req.close(http2.constants.NGHTTP2_CANCEL)
        reject(new Error('timeout en el challenge'))
      }, TIMEOUT_MS)
      req.on('response', (h) => {
        clearTimeout(timer)
        const sc = h['set-cookie']
        const ck = (Array.isArray(sc) ? sc.join(';') : (sc ?? '')).match(/rd_challenge=[^;]+/)?.[0]
        req.resume()
        if (h[':status'] !== 200 || !ck) reject(new Error(`challenge devolvió ${h[':status']} sin cookie`))
        else resolve(ck)
      })
      req.on('error', (e) => {
        clearTimeout(timer)
        reject(e)
      })
      req.end()
    })
  }

  /**
   * Lee una URL de la Ad Library y devuelve lo mismo que `readConnection`.
   * ⚠️ El body se parsea aunque el status no sea 200 (medido en ssr-fetch:
   * Meta a veces manda 403 con el contenido completo adentro).
   */
  async leerConnection(url: string): Promise<SsrResult | null> {
    try {
      const r = await this.get(url)
      return extraer(r.html)
    } catch {
      return null
    }
  }

  close(): void {
    this.session?.close()
    this.session = null
  }
}
