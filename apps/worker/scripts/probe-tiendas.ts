// ¿Cuántas tiendas se pueden leer? Mide `leerTienda` sobre una muestra al azar
// de productos servibles (`ph_raw_clusters`). Sin LLM ni escrituras.
//   npx tsx scripts/probe-tiendas.ts [n=100] [--mono]
// --mono: solo `monoproducto` (los verificados, los que más se guardan).
import './bootstrap'
import { createClient } from '@supabase/supabase-js'
import { leerTienda } from '../lib/product-hunter/tienda'

const n = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? 100)
const mono = process.argv.includes('--mono')

async function main() {
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  // Un offset al azar sobre el índice de ad_count: barato y suficientemente mezclado.
  const base = db.from('ph_raw_clusters').select('url, product_name', { count: 'exact', head: true })
  const { count } = await (mono ? base.eq('status', 'monoproducto') : base.not('status', 'in', '(inactivo,descartado)'))
  const filas: { url: string | null; product_name: string | null }[] = []
  while (filas.length < n) {
    const desde = Math.floor(Math.random() * Math.max(1, (count ?? 1) - 20))
    let q = db.from('ph_raw_clusters').select('url, product_name')
    q = mono ? q.eq('status', 'monoproducto') : q.not('status', 'in', '(inactivo,descartado)')
    const { data, error } = await q.order('ad_count', { ascending: false }).range(desde, desde + 4)
    if (error) throw error
    filas.push(...(data ?? []))
  }

  const conteo = new Map<string, number>()
  const conFotos = { si: 0, no: 0 }
  const fuentes = new Map<string, number>()
  let i = 0
  const cola = filas.slice(0, n)
  await Promise.all(
    Array.from({ length: Number(process.env.PROBE_CONC ?? 2) }, async () => {
      while (i < cola.length) {
        const f = cola[i++]
        const t0 = Date.now()
        const r = await leerTienda(f.url)
        const clave = r.ok ? 'ok' : r.motivo
        conteo.set(clave, (conteo.get(clave) ?? 0) + 1)
        if (r.ok) {
          fuentes.set(r.lectura.fuente, (fuentes.get(r.lectura.fuente) ?? 0) + 1)
          if (r.lectura.imagenes.length) conFotos.si++
          else conFotos.no++
          console.log(
            `✓ ${String(Date.now() - t0).padStart(5)}ms ${r.lectura.fuente.padEnd(7)} fotos=${r.lectura.imagenes.length} texto=${r.lectura.texto.length}`,
            `\n    anuncio: ${f.product_name ?? '—'}\n    tienda:  ${r.lectura.nombre}`,
          )
        } else {
          console.log(`✗ ${clave.padEnd(12)} ${(f.url ?? '').slice(0, 90)}`)
        }
      }
    }),
  )
  console.log('\n── resumen', mono ? '(monoproducto)' : '(servibles)', `n=${cola.length}`)
  for (const [k, v] of [...conteo].sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(14)} ${v}  (${Math.round((v / cola.length) * 100)} %)`)
  console.log('  fuentes:', Object.fromEntries(fuentes), '· con fotos:', conFotos)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
