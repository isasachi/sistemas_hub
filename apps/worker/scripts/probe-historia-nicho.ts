// ¿Cuánta HISTORIA necesita el filtro "fuera del nicho" para funcionar? Base para un tope del LLM
// que se regule por nicho según crezca su historia (2026-10-19).
//
//   npx tsx scripts/probe-historia-nicho.ts
//
// Solo LEE la base. Sobre los nichos que ya tienen mucha historia se SIMULA una historia chica:
// para cada producto etiquetado se sortean A aprobados y F "fuera" del mismo nicho (de OTROS
// anunciantes, como en producción) y se aplica el umbral publicado (`veredicto-modelo.json`).
// Así se ve con qué historia el filtro empieza a descartar sin perder buenos.
//
// Imprime además: la historia que tiene cada nicho hoy y cuánto rinde el LLM (qué fracción de sus
// veredictos son aprobados / fuera).
import './bootstrap'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createClient } from '@supabase/supabase-js'
import { embeber, textoProducto } from '../lib/product-hunter/embeddings'
import { cargarModelo, puntajeNicho } from '../lib/product-hunter/veredicto-hibrido'

type Etiqueta = 'aprobado' | 'fuera' | 'nofisico'
interface Fila { niche: string; page_id: string; titulo: string | null; cuerpo: string | null; url: string | null; etiqueta: Etiqueta }

const db = createClient((process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL)!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

// Misma regla de etiqueta que `entrenar-veredicto.ts`.
function etiquetaDe(status: string, nota: string | null): Etiqueta | null {
  if (status === 'monoproducto') return 'aprobado'
  if (status !== 'descartado' || !nota) return null
  if (nota.startsWith('fuera del nicho:')) return 'fuera'
  if (nota.startsWith('no es producto físico (') && !nota.endsWith('" en el anunciante')) return 'nofisico'
  return null
}

async function nichos(): Promise<string[]> {
  const out: string[] = []
  for (let d = 0; ; d += 1000) {
    const { data, error } = await db.from('ph_raw_niches').select('id').order('id').range(d, d + 999)
    if (error) throw new Error(error.message)
    out.push(...(data ?? []).map((r) => r.id as string))
    if (!data || data.length < 1000) break
  }
  return out
}

/** Las etiquetas, nicho por nicho sobre la PK y con orden estable (ver `entrenar-veredicto.ts`). */
async function exportar(ns: string[]) {
  const filas: Fila[] = []
  const deNicho = async (niche: string) => {
    for (let d = 0; ; d += 1000) {
      const { data, error } = await db.from('ph_raw_clusters').select('niche,page_id,titulo,cuerpo,url,status,verdict_note')
        .eq('niche', niche).in('status', ['monoproducto', 'descartado']).order('page_id').order('cluster_key').range(d, d + 999)
      if (error) throw new Error(`${niche}: ${error.message}`)
      for (const r of data ?? []) {
        const e = etiquetaDe(r.status, r.verdict_note)
        if (e && (r.titulo || r.cuerpo)) filas.push({ niche: r.niche, page_id: r.page_id, titulo: r.titulo, cuerpo: r.cuerpo, url: r.url, etiqueta: e })
      }
      if (!data || data.length < 1000) break
    }
  }
  for (let i = 0; i < ns.length; i += 8) await Promise.all(ns.slice(i, i + 8).map(deNicho))
  return filas
}

/** Los vectores se guardan en el tmp del sistema para poder re-correr la sonda sin re-embeber. */
async function vectores(filas: Fila[]): Promise<Float32Array[]> {
  const cache = path.join(os.tmpdir(), 'probe-historia-nicho.bin')
  const textos = filas.map(textoProducto)
  const firma = `${textos.length}:${textos.slice(0, 50).join('|').length}`
  if (fs.existsSync(cache) && fs.existsSync(cache + '.firma') && fs.readFileSync(cache + '.firma', 'utf8') === firma) {
    const buf = fs.readFileSync(cache), all = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4)
    return filas.map((_, i) => all.slice(i * 384, (i + 1) * 384))
  }
  const v = await embeber(textos)
  const all = new Float32Array(v.length * 384); v.forEach((x, i) => all.set(x, i * 384))
  fs.writeFileSync(cache, Buffer.from(all.buffer)); fs.writeFileSync(cache + '.firma', firma)
  return v
}

// PRNG con semilla: la sonda es re-corrible y da lo mismo.
let semilla = 12345
const azar = () => ((semilla = (semilla * 1103515245 + 12345) >>> 0) / 2 ** 32)
const sortear = <T>(xs: T[], n: number) => { const c = [...xs]; for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(azar() * (i + 1)); [c[i], c[j]] = [c[j], c[i]] }; return c.slice(0, n) }
const pct = (x: number) => `${(x * 100).toFixed(1).padStart(5)} %`

async function main() {
  const m = cargarModelo()
  const ns = await nichos()
  const filas = await exportar(ns)
  console.log(`etiquetas: ${filas.length} en ${new Set(filas.map((f) => f.niche)).size} nichos · umbral publicado ≤ ${m.nicho.umbral}`)

  // ── 1. La historia de hoy, por nicho ──
  const hist = new Map<string, { ap: number; fu: number; nf: number }>()
  for (const n of ns) hist.set(n, { ap: 0, fu: 0, nf: 0 })
  for (const f of filas) { const h = hist.get(f.niche)!; if (f.etiqueta === 'aprobado') h.ap++; else if (f.etiqueta === 'fuera') h.fu++; else h.nf++ }
  const tramos = [[0, 0], [1, 2], [3, 5], [6, 10], [11, 20], [21, 1e9]] as const
  console.log('\n── historia de hoy: nichos por (aprobados × fuera) ──')
  console.log('ap \\ fu   ' + tramos.map(([a, b]) => (b > 1e8 ? `${a}+` : a === b ? `${a}` : `${a}-${b}`).padStart(7)).join(''))
  for (const [a0, a1] of tramos) {
    const fila = tramos.map(([f0, f1]) => [...hist.values()].filter((h) => h.ap >= a0 && h.ap <= a1 && h.fu >= f0 && h.fu <= f1).length)
    console.log(`${(a1 > 1e8 ? `${a0}+` : a0 === a1 ? `${a0}` : `${a0}-${a1}`).padEnd(9)}` + fila.map((x) => String(x).padStart(7)).join(''))
  }

  // ── 2. El rendimiento del LLM: qué fracción de sus veredictos son aprobados ──
  const tot = [...hist.values()].reduce((s, h) => ({ ap: s.ap + h.ap, fu: s.fu + h.fu, nf: s.nf + h.nf }), { ap: 0, fu: 0, nf: 0 })
  const n = tot.ap + tot.fu + tot.nf
  console.log(`\n── rendimiento del LLM (todos los veredictos) ── aprobado ${pct(tot.ap / n)} · fuera ${pct(tot.fu / n)} · no físico ${pct(tot.nf / n)}`)
  const tasas = [...hist.entries()].filter(([, h]) => h.ap + h.fu + h.nf >= 10).map(([, h]) => h.ap / (h.ap + h.fu + h.nf)).sort((a, b) => a - b)
  const q = (p: number) => tasas[Math.floor(p * (tasas.length - 1))]
  console.log(`   tasa de aprobados por nicho (nichos con ≥10 veredictos, n=${tasas.length}): p10 ${pct(q(0.1))} · p25 ${pct(q(0.25))} · mediana ${pct(q(0.5))} · p75 ${pct(q(0.75))} · p90 ${pct(q(0.9))}`)

  // ── 3. La simulación: el filtro con una historia de A aprobados × F fuera ──
  const vec = await vectores(filas)
  const porNicho = new Map<string, number[]>()
  for (const [i, f] of filas.entries()) if (f.etiqueta !== 'nofisico') porNicho.set(f.niche, [...(porNicho.get(f.niche) ?? []), i])
  const tam = [1, 2, 3, 5, 8, 12, 20]
  const DRAWS = 3
  console.log('\n── el filtro con historia simulada (A aprobados × F fuera; nichos que tienen ≥A+1 y ≥F+1) ──')
  console.log('cada celda: % de los fuera que descarta / % de los aprobados que pierde / precisión del descarte  [nichos]')
  console.log('A \\ F'.padEnd(6) + tam.map((f) => String(f).padStart(26)).join(''))
  for (const A of tam) {
    const celdas: string[] = []
    for (const F of tam) {
      let tpFu = 0, nFu = 0, fpAp = 0, nAp = 0, nNichos = 0
      for (const idx of porNicho.values()) {
        const ap = idx.filter((i) => filas[i].etiqueta === 'aprobado'), fu = idx.filter((i) => filas[i].etiqueta === 'fuera')
        if (ap.length < A + 1 || fu.length < F + 1) continue
        nNichos++
        for (const i of idx) {
          for (let d = 0; d < DRAWS; d++) {
            const otrosAp = ap.filter((j) => j !== i && filas[j].page_id !== filas[i].page_id)
            const otrosFu = fu.filter((j) => j !== i && filas[j].page_id !== filas[i].page_id)
            if (otrosAp.length < A || otrosFu.length < F) continue
            const h = [...sortear(otrosAp, A), ...sortear(otrosFu, F)].map((j) => ({ v: vec[j], pageId: filas[j].page_id, aprobado: filas[j].etiqueta === 'aprobado' }))
            const s = puntajeNicho(vec[i], filas[i].page_id, h, m.nicho.k)
            if (s === null) continue
            const corta = s <= m.nicho.umbral
            if (filas[i].etiqueta === 'fuera') { nFu++; if (corta) tpFu++ } else { nAp++; if (corta) fpAp++ }
          }
        }
      }
      // La precisión se reporta con la proporción REAL de la base (fuera:aprobado ≈ 3,4:1), no la
      // de la muestra simulada, para que sea comparable con el 97 % publicado.
      const r = nFu ? tpFu / nFu : 0, perd = nAp ? fpAp / nAp : 0
      const prec = r + perd ? (r * tot.fu) / (r * tot.fu + perd * tot.ap) : NaN
      celdas.push(nNichos ? `${pct(r)}/${pct(perd)}/${pct(prec)} [${String(nNichos).padStart(3)}]`.padStart(26) : '—'.padStart(26))
    }
    console.log(String(A).padEnd(6) + celdas.join(''))
  }
}

main().catch((e) => { console.error(e); process.exit(1) })
