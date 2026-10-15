// Lee URLs de la Ad Library por HTTP/2 puro desde la IP de donde corra y muestra
// status, count y anuncios — y si count>0 con 0 anuncios, un recorte del JSON.
//   node scripts/probe-meta-url.mjs "<url>" ["<url>" …]
// Sirve para contrastar una lectura del datacenter con la IP residencial.
import http2 from 'node:http2'
import zlib from 'node:zlib'

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const NAV = { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'accept-language': 'es-419,es;q=0.9', 'accept-encoding': 'gzip, deflate, br', 'sec-fetch-dest': 'document', 'sec-fetch-mode': 'navigate', 'sec-fetch-site': 'none', 'upgrade-insecure-requests': '1' }
const session = http2.connect('https://www.facebook.com')

function pedir(path, headers, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = session.request({ ':method': method, ':path': path, ...headers })
    const chunks = []
    let h
    req.on('response', (x) => (h = x))
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      let body = Buffer.concat(chunks)
      const enc = h['content-encoding']
      if (enc === 'gzip') body = zlib.gunzipSync(body)
      else if (enc === 'br') body = zlib.brotliDecompressSync(body)
      resolve({ status: h[':status'], headers: h, body: body.toString('utf8') })
    })
    req.on('error', reject)
    req.end()
  })
}

let cookie = null
async function leer(url) {
  const path = url.replace('https://www.facebook.com', '')
  let r = await pedir(path, cookie ? { ...NAV, cookie } : NAV)
  const ch = r.body.match(/\/__rd_verify_[^'"]*/)?.[0]
  if (r.status === 403 && ch) {
    const p = await pedir(ch, { 'user-agent': UA, accept: '*/*', referer: url, origin: 'https://www.facebook.com', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' }, 'POST')
    const sc = p.headers['set-cookie']
    cookie = (Array.isArray(sc) ? sc.join(';') : sc ?? '').match(/rd_challenge=[^;]+/)?.[0]
    r = await pedir(path, { ...NAV, cookie })
  }
  const k = r.body.indexOf('"search_results_connection":')
  const count = /"search_results_connection":\{[^{]*?"count":(\d+)/.exec(r.body)?.[1]
  const ads = (r.body.match(/"ad_archive_id"/g) ?? []).length
  console.log(`${r.status} ssr=${k >= 0} count=${count ?? '-'} ads=${ads}  ${decodeURIComponent(url).slice(40, 130)}`)
  if (k >= 0 && ads === 0 && Number(count) > 0) console.log('   SSR> ' + r.body.slice(k, k + 400).replace(/\s+/g, ' '))
}

for (const u of process.argv.slice(2)) await leer(u)
session.close()
