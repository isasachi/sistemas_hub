// Lecturas SOSTENIDAS de la Ad Library por HTTP/2 puro desde la IP de donde corra:
// mitad búsquedas keyword×país, mitad páginas de anunciante. Reporta cuántas vienen
// completas, cuántas RETENIDAS (count>0 con edges vacío) y cuántas fallan, más la IP
// de salida y su ASN. Es el mismo probe que corre en Edge Functions, para comparar
// una IP (VPN, VPS, casa) contra lo medido en AWS. Solo lee.
//   node scripts/probe-meta-sostenido.mjs [n=90] [pausaMs=0]
import http2 from 'node:http2'
import zlib from 'node:zlib'

const n = Number(process.argv[2] ?? 90)
const pausa = Number(process.argv[3] ?? 0)
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const NAV = { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'accept-language': 'es-419,es;q=0.9', 'accept-encoding': 'gzip, deflate, br', 'sec-fetch-dest': 'document', 'sec-fetch-mode': 'navigate', 'sec-fetch-site': 'none', 'upgrade-insecure-requests': '1' }
const KW = ['faja reductora', 'almohada cervical', 'mopa giratoria', 'corrector de postura', 'masajeador cervical', 'plantillas ortopedicas', 'crema antiarrugas', 'serum facial', 'cepillo alisador', 'collarin cervical', 'rodillera', 'humidificador', 'organizador cocina', 'freidora de aire', 'lampara led', 'audifonos inalambricos', 'reloj inteligente', 'botella termica', 'mochila antirrobo', 'zapatillas ortopedicas', 'colageno', 'magnesio', 'te detox', 'shampoo anticaida', 'blanqueador dental', 'parches detox', 'corrector juanetes', 'faja lumbar', 'cojin coxis', 'almohada embarazo', 'monitor bebe', 'rascador gato', 'arnes perro', 'fuente agua gato', 'limpiador vapor', 'aspiradora portatil', 'sabanas antiacaros', 'difusor aromas', 'pulsera magnetica', 'gafas lectura', 'masajeador pies', 'rodillo abdominal', 'proteina', 'creatina', 'quemador grasa', 'faja postparto', 'copa menstrual']
const PAISES = ['MX', 'CO', 'CL', 'AR', 'EC', 'PE']
const PAGES = [['826896670510977', 'CO'], ['118238868041739', 'EC'], ['104596531663355', 'CO'], ['745464435309213', 'CO'], ['864680953726411', 'PE'], ['210668532299877', 'AR'], ['755085814361206', 'MX'], ['117926224583735', 'MX'], ['100949929583266', 'AR'], ['382643222475032', 'MX'], ['179322725256492', 'CL'], ['925077947364361', 'MX']]

const base = (country) => ({ active_status: 'active', ad_type: 'all', country, is_targeted_country: 'false', media_type: 'all' })
const urlBusqueda = (q, c) => '/ads/library/?' + new URLSearchParams({ ...base(c), q, search_type: 'keyword_unordered' })
const urlAnunciante = (id, c) => '/ads/library/?' + new URLSearchParams({ ...base(c), search_type: 'page', view_all_page_id: id })

// Una sesión HTTP/2 larga se corta (ECONNRESET: Meta o el túnel la cierran);
// se reconecta sola y se cuenta como `reconexiones`, no como lectura fallida.
let session = null, reconexiones = -1
function sesion() {
  if (!session || session.closed || session.destroyed) {
    session = http2.connect('https://www.facebook.com')
    session.on('error', () => {})
    reconexiones++
  }
  return session
}
function pedir(path, headers, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = sesion().request({ ':method': method, ':path': path, ...headers })
    const chunks = []
    let h
    const t = setTimeout(() => { req.close(http2.constants.NGHTTP2_CANCEL); reject(new Error('timeout')) }, 25_000)
    req.on('response', (x) => (h = x))
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      clearTimeout(t)
      let body = Buffer.concat(chunks)
      const enc = h['content-encoding']
      try { if (enc === 'gzip') body = zlib.gunzipSync(body); else if (enc === 'br') body = zlib.brotliDecompressSync(body) } catch (e) { return reject(e) }
      resolve({ status: Number(h[':status']), headers: h, body: body.toString('utf8') })
    })
    req.on('error', (e) => { clearTimeout(t); reject(e) })
    req.end()
  })
}

let cookie = null, rechallenges = 0
async function leer(path) {
  const t0 = Date.now()
  let r = await pedir(path, cookie ? { ...NAV, cookie } : NAV)
  const ch = r.body.match(/\/__rd_verify_[^'"]*/)?.[0]
  if (r.status === 403 && ch) {
    if (cookie) rechallenges++
    const p = await pedir(ch, { 'user-agent': UA, accept: '*/*', referer: 'https://www.facebook.com' + path, origin: 'https://www.facebook.com', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' }, 'POST')
    const sc = p.headers['set-cookie']
    cookie = (Array.isArray(sc) ? sc.join(';') : sc ?? '').match(/rd_challenge=[^;]+/)?.[0]
    r = await pedir(path, { ...NAV, cookie })
  }
  const ssr = r.body.includes('"search_results_connection":')
  const count = Number(/"search_results_connection":\{[^{]*?"count":(\d+)/.exec(r.body)?.[1] ?? -1)
  const ads = (r.body.match(/"ad_archive_id"/g) ?? []).length
  return { status: r.status, ssr, count, ads, ms: Date.now() - t0 }
}

const ip = await fetch('https://ipinfo.io/json', { signal: AbortSignal.timeout(8000) }).then((r) => r.json()).catch(() => ({}))
console.log(`salida: ${ip.ip ?? '?'} · ${ip.org ?? 'ASN ?'} · ${ip.city ?? ''} ${ip.country ?? ''}`)
const res = { completas: 0, retenidas: 0, vacias_reales: 0, sin_ssr: 0, errores: 0 }
const ms = []
const t0 = Date.now()
for (let i = 0; i < n; i++) {
  const busq = i % 2 === 0
  const path = busq ? urlBusqueda(KW[i % KW.length], PAISES[i % PAISES.length]) : urlAnunciante(...PAGES[(i >> 1) % PAGES.length])
  try {
    const l = await leer(path)
    ms.push(l.ms)
    const k = !l.ssr ? 'sin_ssr' : l.ads > 0 ? 'completas' : l.count > 0 ? 'retenidas' : 'vacias_reales'
    res[k]++
    if (k !== 'completas') console.log(`  ${String(i).padStart(3)} ${busq ? 'busq' : 'anun'} ${l.status} ${k} count=${l.count} ads=${l.ads}`)
  } catch (e) {
    res.errores++
    console.log(`  ${String(i).padStart(3)} error ${String(e).slice(0, 60)}`)
  }
  if (pausa) await new Promise((r) => setTimeout(r, pausa))
  if ((i + 1) % 50 === 0) console.log(`  … ${i + 1}/${n} · ${JSON.stringify(res)} · reconexiones ${reconexiones}`)
}
ms.sort((a, b) => a - b)
console.log(`\n${n} lecturas en ${Math.round((Date.now() - t0) / 1000)} s · ${JSON.stringify(res)} · retenidas ${Math.round((100 * res.retenidas) / n)} % · rechallenges ${rechallenges} · reconexiones ${reconexiones} · ms mediana ${ms[ms.length >> 1] ?? '-'} p90 ${ms[Math.floor(ms.length * 0.9)] ?? '-'}`)
session?.close()
