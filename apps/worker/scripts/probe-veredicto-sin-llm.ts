// FASE 0 del veredicto sin LLM: ¿los embeddings LOCALES separan lo que el LLM separaba?
//
//   npx tsx scripts/probe-veredicto-sin-llm.ts            # exporta (1ª vez), embebe (cacheado) y mide
//   npx tsx scripts/probe-veredicto-sin-llm.ts --refrescar  # vuelve a exportar de la base
//
// Las etiquetas son los veredictos que el LLM ya dejó en `ph_raw_clusters` (verdict_note):
//   aprobado  = status 'monoproducto'                       (físico y del nicho)
//   fuera     = 'fuera del nicho: …'                        (físico, de OTRO nicho)
//   nofisico  = 'no es producto físico (kind): …' del modelo (no la lista negra, que ya es código)
//
// Dos preguntas, medidas por separado y con validación AGRUPADA POR NICHO (un nicho entero queda
// fuera del entrenamiento): si se partiera por fila, el modelo "reconocería" productos de nichos que
// ya vio y la cifra saldría inflada.
//   A. ¿es físico?          nofisico  vs  aprobado ∪ fuera
//   B. ¿es del nicho?       fuera     vs  aprobado
//
// Embeddings: `Xenova/multilingual-e5-small` (q8) por @huggingface/transformers, en CPU, sin API.
// Solo LEE la base. La caché (export + vectores) vive en el tmp del sistema.
import './bootstrap'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { categoryOf } from '@ph/shared'

const DIR = path.join(os.tmpdir(), 'probe-veredicto-sin-llm')
const MODELO = 'Xenova/multilingual-e5-small'
const DIM = 384
const FOLDS = 5

type Etiqueta = 'aprobado' | 'fuera' | 'nofisico'
interface Fila {
  niche: string
  page_id: string
  cluster_key: string
  titulo: string | null
  cuerpo: string | null
  url: string | null
  name: string | null
  senal_nicho: string | null
  verdict_note: string | null
  etiqueta: Etiqueta
}

// ─── 1. Export ───────────────────────────────────────────────────────────────

function etiquetaDe(status: string, nota: string | null): Etiqueta | null {
  if (status === 'monoproducto') return 'aprobado'
  if (status !== 'descartado' || !nota) return null
  if (nota.startsWith('fuera del nicho:')) return 'fuera'
  // El del MODELO: "no es producto físico (kind): motivo". La lista negra escribe la misma cabeza
  // pero termina en `" en el anunciante` — esa ya es código y no es lo que se mide.
  if (nota.startsWith('no es producto físico (') && !nota.endsWith('" en el anunciante')) return 'nofisico'
  return null
}

async function exportar(): Promise<Fila[]> {
  const db = createClient((process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL)!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const out: Fila[] = []
  const pedir = async (filtro: (q: any) => any) => {
    for (let desde = 0; ; desde += 1000) {
      const { data, error } = await filtro(
        db.from('ph_raw_clusters').select('niche,page_id,cluster_key,titulo,cuerpo,url,name,senal_nicho,verdict_note,status'),
      // ⚠️ Orden ESTABLE: sin ORDER BY las páginas se saltean o repiten filas (la 1ª corrida perdió ~1.600).
      ).order('niche').order('page_id').order('cluster_key').range(desde, desde + 999)
      if (error) throw new Error(error.message)
      for (const r of data ?? []) {
        const e = etiquetaDe(r.status, r.verdict_note)
        if (e) out.push({ ...r, etiqueta: e })
      }
      if (!data || data.length < 1000) break
    }
  }
  await pedir((q) => q.eq('status', 'monoproducto'))
  await pedir((q) => q.eq('status', 'descartado').like('verdict_note', 'fuera del nicho:%'))
  await pedir((q) => q.eq('status', 'descartado').like('verdict_note', 'no es producto físico (%'))
  return out
}

// ─── 2. Embeddings (cacheados) ───────────────────────────────────────────────

const camino = (url: string | null) => {
  if (!url) return ''
  try { return decodeURIComponent(new URL(url).pathname).replace(/[/_-]+/g, ' ').trim() } catch { return '' }
}
const textoDe = (f: Fila) => `passage: ${[f.titulo, camino(f.url), f.cuerpo].filter(Boolean).join(' · ').slice(0, 900)}`
const nichoTexto = (n: string) => `query: ${n.replace(/[-_]+/g, ' ')}`

async function embeber(textos: string[], archivo: string): Promise<Float32Array[]> {
  const ruta = path.join(DIR, archivo)
  if (fs.existsSync(ruta)) {
    const buf = new Float32Array(fs.readFileSync(ruta).buffer.slice(0))
    if (buf.length === textos.length * DIM) return textos.map((_, i) => buf.subarray(i * DIM, (i + 1) * DIM))
  }
  const { pipeline } = await import('@huggingface/transformers')
  const ex = await pipeline('feature-extraction', MODELO, { dtype: 'q8' })
  const todo = new Float32Array(textos.length * DIM)
  const t0 = Date.now()
  for (let i = 0; i < textos.length; i += 32) {
    const out = await ex(textos.slice(i, i + 32), { pooling: 'mean', normalize: true })
    todo.set(out.data as Float32Array, i * DIM)
    if ((i / 32) % 20 === 0) process.stdout.write(`\r  ${archivo}: ${i + 32}/${textos.length} (${((Date.now() - t0) / 1000).toFixed(0)} s)`)
  }
  process.stdout.write('\n')
  fs.writeFileSync(ruta, Buffer.from(todo.buffer))
  return textos.map((_, i) => todo.subarray(i * DIM, (i + 1) * DIM))
}

// ─── 3. Utilidades de medición ───────────────────────────────────────────────

const cos = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s }

/** AUC: probabilidad de que un positivo puntúe más que un negativo. */
function auc(scores: number[], y: number[]): number {
  const idx = scores.map((s, i) => [s, y[i]] as const).sort((a, b) => a[0] - b[0])
  let rank = 0, sumPos = 0, pos = 0
  for (let i = 0; i < idx.length; i++) { rank = i + 1; if (idx[i][1]) { sumPos += rank; pos++ } }
  const neg = idx.length - pos
  return pos && neg ? (sumPos - (pos * (pos + 1)) / 2) / (pos * neg) : NaN
}

/** El recall que queda si se exige `precisionMin` sobre la clase positiva. */
function recallConPrecision(scores: number[], y: number[], precisionMin: number) {
  const orden = scores.map((s, i) => [s, y[i]] as const).sort((a, b) => b[0] - a[0])
  const totalPos = y.filter(Boolean).length
  let tp = 0, mejor = { recall: 0, umbral: Infinity, n: 0 }
  for (let i = 0; i < orden.length; i++) {
    if (orden[i][1]) tp++
    const prec = tp / (i + 1)
    if (prec >= precisionMin && tp / totalPos > mejor.recall) mejor = { recall: tp / totalPos, umbral: orden[i][0], n: i + 1 }
  }
  return mejor
}

/** Regresión logística L2 por descenso de gradiente (Adam), sin dependencias. */
function entrenar(X: Float32Array[], y: number[], l2 = 1e-3, epocas = 200): (x: Float32Array) => number {
  const d = X[0].length
  const w = new Float64Array(d), m = new Float64Array(d), v = new Float64Array(d)
  let b = 0, mb = 0, vb = 0
  // Clases desbalanceadas: cada clase pesa lo mismo.
  const pos = y.filter(Boolean).length, neg = y.length - pos
  const peso = y.map((t) => (t ? y.length / (2 * pos) : y.length / (2 * neg)))
  const lr = 0.05, b1 = 0.9, b2 = 0.999
  for (let ep = 1; ep <= epocas; ep++) {
    const g = new Float64Array(d); let gb = 0
    for (let i = 0; i < X.length; i++) {
      let z = b; const x = X[i]
      for (let j = 0; j < d; j++) z += w[j] * x[j]
      const err = (1 / (1 + Math.exp(-z)) - y[i]) * peso[i]
      for (let j = 0; j < d; j++) g[j] += err * x[j]
      gb += err
    }
    for (let j = 0; j < d; j++) {
      const gj = g[j] / X.length + l2 * w[j]
      m[j] = b1 * m[j] + (1 - b1) * gj; v[j] = b2 * v[j] + (1 - b2) * gj * gj
      w[j] -= (lr * (m[j] / (1 - b1 ** ep))) / (Math.sqrt(v[j] / (1 - b2 ** ep)) + 1e-8)
    }
    gb /= X.length; mb = b1 * mb + (1 - b1) * gb; vb = b2 * vb + (1 - b2) * gb * gb
    b -= (lr * (mb / (1 - b1 ** ep))) / (Math.sqrt(vb / (1 - b2 ** ep)) + 1e-8)
  }
  return (x) => { let z = b; for (let j = 0; j < d; j++) z += w[j] * x[j]; return 1 / (1 + Math.exp(-z)) }
}

/** Fold de un nicho, estable entre corridas. */
const foldDe = (niche: string) => { let h = 0; for (const c of niche) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % FOLDS }

/** Predicción fuera de muestra: cada fila la puntúa un modelo que no vio su nicho. */
function validacionCruzada(X: Float32Array[], y: number[], nichos: string[], l2?: number): number[] {
  const pred = new Array<number>(X.length)
  for (let k = 0; k < FOLDS; k++) {
    const tr = X.map((_, i) => i).filter((i) => foldDe(nichos[i]) !== k)
    const te = X.map((_, i) => i).filter((i) => foldDe(nichos[i]) === k)
    const f = entrenar(tr.map((i) => X[i]), tr.map((i) => y[i]), l2)
    for (const i of te) pred[i] = f(X[i])
  }
  return pred
}

const pct = (x: number) => `${(x * 100).toFixed(1)} %`
function informe(nombre: string, scores: number[], y: number[]) {
  const r95 = recallConPrecision(scores, y, 0.95), r90 = recallConPrecision(scores, y, 0.9)
  console.log(`  ${nombre.padEnd(46)} AUC ${auc(scores, y).toFixed(3)} · recall con precisión 95 %: ${pct(r95.recall)} · con 90 %: ${pct(r90.recall)}`)
}

// ─── 4. Main ─────────────────────────────────────────────────────────────────

async function main() {
  fs.mkdirSync(DIR, { recursive: true })
  const cache = path.join(DIR, 'filas.json')
  let filas: Fila[]
  if (!process.argv.includes('--refrescar') && fs.existsSync(cache)) filas = JSON.parse(fs.readFileSync(cache, 'utf8'))
  else { filas = await exportar(); fs.writeFileSync(cache, JSON.stringify(filas)) }
  filas = filas.filter((f) => (f.titulo || f.cuerpo))
  const cuenta = (e: Etiqueta) => filas.filter((f) => f.etiqueta === e).length
  console.log(`\nfilas: ${filas.length} · aprobado ${cuenta('aprobado')} · fuera ${cuenta('fuera')} · nofisico ${cuenta('nofisico')} · nichos ${new Set(filas.map((f) => f.niche)).size}`)
  console.log(`caché: ${DIR}\n`)

  const vec = await embeber(filas.map(textoDe), 'productos.f32')
  const nichos = [...new Set(filas.map((f) => f.niche))]
  const nv = await embeber(nichos.map(nichoTexto), 'nichos.f32')
  const vNicho = new Map(nichos.map((n, i) => [n, nv[i]]))

  // ── A. ¿Es físico? ──
  console.log('A. ¿ES FÍSICO?  (positivo = no físico, según el LLM) — validación agrupada por ANUNCIANTE (el mismo está en muchos nichos)')
  const yA = filas.map((f) => (f.etiqueta === 'nofisico' ? 1 : 0))
  informe('clasificador sobre el embedding', validacionCruzada(vec, yA, filas.map((f) => f.page_id)), yA)

  // ── B. ¿Es del nicho? (solo físicos) ──
  console.log('\nB. ¿ES DEL NICHO?  (positivo = aprobado; negativo = fuera del nicho) — agrupada por nicho')
  const idxB = filas.map((f, i) => (f.etiqueta === 'nofisico' ? -1 : i)).filter((i) => i >= 0)
  const fB = idxB.map((i) => filas[i]), vB = idxB.map((i) => vec[i])
  const yB = fB.map((f) => (f.etiqueta === 'aprobado' ? 1 : 0))

  const SENAL: Record<string, number> = { path: 3, titulo: 2, cuerpo: 1, ninguna: 0 }
  informe('línea base: senal_nicho (path>título>cuerpo)', fB.map((f) => SENAL[f.senal_nicho ?? 'ninguna'] ?? 0), yB)
  const simNombre = fB.map((f, i) => cos(vB[i], vNicho.get(f.niche)!))
  informe('similitud con el NOMBRE del nicho', simNombre, yB)

  // Centroide de lo aprobado en el mismo nicho, sin la fila misma (lo que habría en producción
  // para un nicho con historia). Las filas de nichos sin otro aprobado quedan sin centroide.
  const suma = new Map<string, { s: Float64Array; n: number }>()
  fB.forEach((f, i) => {
    if (f.etiqueta !== 'aprobado') return
    const c = suma.get(f.niche) ?? { s: new Float64Array(DIM), n: 0 }
    for (let j = 0; j < DIM; j++) c.s[j] += vB[i][j]
    c.n++; suma.set(f.niche, c)
  })
  const simCentro = fB.map((f, i) => {
    const c = suma.get(f.niche); if (!c) return null
    const n = c.n - (f.etiqueta === 'aprobado' ? 1 : 0); if (n < 1) return null
    const cen = new Float32Array(DIM)
    for (let j = 0; j < DIM; j++) cen[j] = (c.s[j] - (f.etiqueta === 'aprobado' ? vB[i][j] : 0)) / n
    const norma = Math.hypot(...cen) || 1
    return cos(vB[i], cen) / norma
  })
  const conC = simCentro.map((s, i) => (s === null ? -1 : i)).filter((i) => i >= 0)
  informe(`similitud con lo APROBADO del nicho (${conC.length} filas)`, conC.map((i) => simCentro[i]!), conC.map((i) => yB[i]))

  // Clasificador: producto ⊙ nicho (la interacción "este texto CON este nicho"), + similitudes + señal.
  const feats = fB.map((f, i) => {
    const nvv = vNicho.get(f.niche)!, x = new Float32Array(DIM + 6)
    for (let j = 0; j < DIM; j++) x[j] = vB[i][j] * nvv[j] * 20
    x[DIM] = simNombre[i] * 5; x[DIM + 1] = (simCentro[i] ?? 0) * 5; x[DIM + 2] = simCentro[i] === null ? 0 : 1
    x[DIM + 3] = f.senal_nicho === 'path' ? 1 : 0; x[DIM + 4] = f.senal_nicho === 'titulo' ? 1 : 0; x[DIM + 5] = f.senal_nicho === 'cuerpo' ? 1 : 0
    return x
  })
  const predB = validacionCruzada(feats, yB, fB.map((f) => f.niche))
  informe('clasificador (producto⊙nicho + similitudes + señal)', predB, yB)
  // Por categoría: ¿hay rubros donde funciona y otros donde no?
  const porCat = new Map<string, number[]>()
  fB.forEach((f, i) => { const c = categoryOf(f.niche) ?? 'sin_categoria'; porCat.set(c, [...(porCat.get(c) ?? []), i]) })
  console.log('\n  por categoría (clasificador):')
  for (const [c, is] of [...porCat].sort((a, b) => b[1].length - a[1].length).slice(0, 10)) {
    const ys = is.map((i) => yB[i])
    if (ys.some(Boolean) && ys.some((t) => !t)) console.log(`    ${c.padEnd(18)} n=${String(is.length).padStart(5)} · AUC ${auc(is.map((i) => predB[i]), ys).toFixed(3)}`)
  }

  // ── B2. Nicho CON historia: vecinos del mismo nicho (aprobados contra fuera), sin la fila misma ──
  // Es el caso de los próximos barridos: casi todo nicho ya tiene veredictos del LLM guardados.
  // Puntaje = parecido a los aprobados del nicho − parecido a los descartados del nicho (top-3).
  console.log('\nB2. ¿ES DEL NICHO? con la HISTORIA del nicho (vecinos aprobados vs fuera, dejando la fila afuera)')
  const porNicho = new Map<string, number[]>()
  fB.forEach((f, i) => porNicho.set(f.niche, [...(porNicho.get(f.niche) ?? []), i]))
  const topk = (xs: number[], k: number) => { const s = [...xs].sort((a, b) => b - a).slice(0, k); return s.length ? s.reduce((a, b) => a + b, 0) / s.length : NaN }
  const vecinal: (number | null)[] = fB.map((f, i) => {
    // Sin la fila Y sin las del mismo anunciante: sus clusters repiten el copy y se "reconocerían".
    const otros = porNicho.get(f.niche)!.filter((j) => j !== i && fB[j].page_id !== f.page_id)
    const ap = otros.filter((j) => yB[j] === 1).map((j) => cos(vB[i], vB[j]))
    const fu = otros.filter((j) => yB[j] === 0).map((j) => cos(vB[i], vB[j]))
    return ap.length && fu.length ? topk(ap, 3) - topk(fu, 3) : null
  })
  const conV = vecinal.map((s, i) => (s === null ? -1 : i)).filter((i) => i >= 0)
  const sV = conV.map((i) => vecinal[i]!), yV = conV.map((i) => yB[i])
  informe(`vecinos del nicho (${conV.length} filas con historia de ambos lados)`, sV, yV)
  // La dirección INVERSA: descartar con confianza (no da sellos; limpia la vitrina).
  const inv = recallConPrecision(sV.map((s) => -s), yV.map((t) => 1 - t), 0.95)
  const inv90 = recallConPrecision(sV.map((s) => -s), yV.map((t) => 1 - t), 0.9)
  console.log(`  descartar "fuera del nicho" con precisión 95 %: atrapa ${pct(inv.recall)} de los fuera · con 90 %: ${pct(inv90.recall)}`)
  // La curva del DESCARTE: a cada precisión, cuánto saca y cuántos buenos se lleva puestos.
  const curva = (nombre: string, malo: number[], esMalo: number[]) => {
    console.log(`  curva · ${nombre}`)
    for (const p of [0.98, 0.95, 0.9, 0.85]) {
      const r = recallConPrecision(malo, esMalo, p)
      const buenos = esMalo.filter((t) => !t).length
      const perdidos = malo.filter((s, i) => !esMalo[i] && s >= r.umbral).length
      console.log(`    precisión ${pct(p)} → descarta ${pct(r.recall)} de los malos · se lleva ${perdidos} buenos (${pct(perdidos / buenos)} de los buenos)`)
    }
  }
  curva('fuera del nicho (vecinos del nicho)', sV.map((s) => -s), yV.map((t) => 1 - t))
  curva('no es físico (clasificador)', validacionCruzada(vec, yA, filas.map((f) => f.page_id)), yA)
  const invB = recallConPrecision(simCentro.map((s, i) => (s === null ? -Infinity : -s)).filter((s) => s !== Infinity), conC.map((i) => 1 - yB[i]), 0.95)
  console.log(`  (con solo el centroide de aprobados, sin vecinos descartados: ${pct(invB.recall)} con precisión 95 %)`)
  const invA = recallConPrecision(validacionCruzada(vec, yA, filas.map((f) => f.page_id)), yA, 0.95)
  console.log(`  y "no es físico" (A) con precisión 95 %: atrapa ${pct(invA.recall)} — ya medido arriba`)

  // ── C. Los casos de aceptación de la doctrina ──
  console.log('\nC. CASOS DE ACEPTACIÓN (tienen que puntuar BAJO: el LLM los descartó)')
  const casos: [string, RegExp][] = [
    ['cabezal de ducha "anti-acné"', /ducha|cabezal|regadera/i],
    ['crema para manchas solares / melasma', /melasma|manchas solares/i],
    ['jabón despigmentante', /despigment/i],
  ]
  const r95 = recallConPrecision(predB, yB, 0.95)
  for (const [nombre, re] of casos) {
    const hits = fB.map((f, i) => [f, i] as const).filter(([f]) => /acn|grano|espinill/i.test(f.niche) && f.etiqueta === 'fuera' && re.test(`${f.titulo} ${f.cuerpo} ${f.url}`))
    if (!hits.length) { console.log(`  ${nombre}: no está en las etiquetas`); continue }
    for (const [f, i] of hits.slice(0, 3))
      console.log(`  ${nombre.padEnd(38)} p=${predB[i].toFixed(3)} ${predB[i] >= r95.umbral ? '❌ recibiría sello' : '✓ no recibe sello'} · ${f.niche} · ${(f.titulo ?? '').slice(0, 50)}`)
  }
  console.log(`\n  umbral del sello (precisión 95 %): p ≥ ${r95.umbral.toFixed(3)} → ${r95.n} filas, ${pct(r95.recall)} de los aprobados`)

  // ── D. Muestras para leer (la métrica sola no alcanza) ──
  console.log('\nD. PARA LEER: los 8 "fuera del nicho" que el clasificador puntúa MÁS ALTO (sus peores errores)')
  fB.map((f, i) => [f, i] as const).filter(([f]) => f.etiqueta === 'fuera').sort((a, b) => predB[b[1]] - predB[a[1]]).slice(0, 8)
    .forEach(([f, i]) => console.log(`  p=${predB[i].toFixed(3)} · ${f.niche.padEnd(22)} · ${(f.titulo ?? f.cuerpo ?? '').slice(0, 60)} · LLM: ${(f.verdict_note ?? '').slice(16, 90)}`))
}

main().catch((e) => { console.error(e); process.exit(1) })
