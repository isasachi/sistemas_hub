// ¿Node puede leer la Ad Library por HTTP/2 puro (sin navegador, sin undici)?
// GET → 403 challenge → POST /__rd_verify → cookie → GET 200 con SSR. Solo lecturas.
import http2 from 'node:http2'
import zlib from 'node:zlib'

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const NAV = {
  'user-agent': UA,
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'accept-language': 'es-419,es;q=0.9',
  'accept-encoding': 'gzip, deflate, br',
  'sec-fetch-dest': 'document', 'sec-fetch-mode': 'navigate', 'sec-fetch-site': 'none', 'upgrade-insecure-requests': '1',
}
const session = http2.connect('https://www.facebook.com')
const t0 = Date.now()

function pedir(path, headers, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = session.request({ ':method': method, ':path': path, ...headers })
    const chunks = []
    let resHeaders
    req.on('response', (h) => (resHeaders = h))
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      let body = Buffer.concat(chunks)
      const enc = resHeaders['content-encoding']
      if (enc === 'gzip') body = zlib.gunzipSync(body)
      else if (enc === 'br') body = zlib.brotliDecompressSync(body)
      else if (enc === 'deflate') body = zlib.inflateSync(body)
      resolve({ status: resHeaders[':status'], headers: resHeaders, bytesRed: Buffer.concat(chunks).length, body: body.toString('utf8') })
    })
    req.on('error', reject)
    req.end()
  })
}

const q = (kw, c) => '/ads/library/?' + new URLSearchParams({ active_status: 'active', ad_type: 'all', country: c, is_targeted_country: 'false', media_type: 'all', q: kw, search_type: 'keyword_unordered' })
const p1 = q('faja reductora', 'MX')
const g1 = await pedir(p1, NAV)
const ch = g1.body.match(/\/__rd_verify_[^'"]*/)?.[0]
console.log('get1', g1.status, 'challenge', !!ch)
const post = await pedir(ch, { 'user-agent': UA, accept: '*/*', referer: 'https://www.facebook.com' + p1, origin: 'https://www.facebook.com', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' }, 'POST')
const sc = post.headers['set-cookie']
const cookie = (Array.isArray(sc) ? sc.join(';') : sc ?? '').match(/rd_challenge=[^;]+/)?.[0]
console.log('post', post.status, 'cookie', !!cookie)
let total = 0, okN = 0
for (const [kw, c] of [['faja reductora', 'MX'], ['almohada cervical', 'CO'], ['mopa giratoria', 'CL'], ['corrector de postura', 'AR'], ['masajeador cervical', 'PE']]) {
  const r = await pedir(q(kw, c), { ...NAV, cookie })
  const ssr = r.body.includes('"search_results_connection":')
  const ads = (r.body.match(/"ad_archive_id"/g) ?? []).length
  const count = /"search_results_connection":\{[^{]*?"count":(\d+)/.exec(r.body)?.[1]
  total += r.bytesRed; if (r.status === 200 && ssr) okN++
  console.log(`  ${c} ${kw.padEnd(22)} ${r.status} ssr=${ssr} ads=${ads} count=${count ?? '-'} red=${Math.round(r.bytesRed / 1024)}KB`)
}
console.log(`ok ${okN}/5 · ${Math.round(total / 1024)} KB por la red · ${Date.now() - t0} ms · node ${process.version}`)
session.close()
