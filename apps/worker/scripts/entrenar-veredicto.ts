// Entrena el veredicto híbrido y escribe `lib/product-hunter/veredicto-modelo.json`.
//
//   npx tsx scripts/entrenar-veredicto.ts
//
// Etiquetas: los veredictos que el LLM ya dejó en `ph_raw_clusters` (como en la Fase 0,
// `probe-veredicto-sin-llm.ts`). Solo LEE la base; escribe el artefacto, que se commitea.
//
//   · filtro "no es físico": regresión logística sobre el embedding (nofisico vs aprobado ∪ fuera).
//     El umbral sale de la validación AGRUPADA POR ANUNCIANTE al 98 % de precisión; los pesos, de
//     entrenar con todo.
//   · filtro "fuera del nicho": el puntaje de vecinos (`puntajeNicho`, el MISMO que corre en
//     producción, con los vecinos del mismo anunciante excluidos). El umbral es el que descarta con
//     97 % de precisión (decisión del dueño del 2026-10-18: al 98 % solo descartaba el 5 %).
//
// ⚠️ Re-entrenar cuando el LLM haya juzgado bastante más (la historia crece con cada barrido
// híbrido) y LEER el resumen antes de commitear: si la precisión cayó, no se publica.
import './bootstrap'
import fs from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { entrenarLogistica, recallConPrecision, validacionCruzada } from '../lib/product-hunter/clasificador'
import { embeber, MODELO_EMBEDDINGS, textoProducto } from '../lib/product-hunter/embeddings'
import { puntajeNicho, RUTA_MODELO, type ModeloVeredicto } from '../lib/product-hunter/veredicto-hibrido'

const PRECISION = 0.98
// El filtro de nicho va un punto más suelto: ver la cabecera.
const PRECISION_NICHO = 0.97
type Etiqueta = 'aprobado' | 'fuera' | 'nofisico'
interface Fila { niche: string; page_id: string; titulo: string | null; cuerpo: string | null; url: string | null; etiqueta: Etiqueta }

function etiquetaDe(status: string, nota: string | null): Etiqueta | null {
  if (status === 'monoproducto') return 'aprobado'
  if (status !== 'descartado' || !nota) return null
  if (nota.startsWith('fuera del nicho:')) return 'fuera'
  // La del MODELO; la lista negra escribe la misma cabeza pero termina en `" en el anunciante`.
  if (nota.startsWith('no es producto físico (') && !nota.endsWith('" en el anunciante')) return 'nofisico'
  return null
}

/**
 * Nicho por nicho, sobre la PK (niche, page_id, cluster_key) y con orden estable. Una sola consulta
 * con `LIKE` sobre `verdict_note` recorre ~600.000 filas sin índice y la base la corta por tiempo; y
 * paginar sin ORDER BY saltea o repite filas (la Fase 0 perdió ~1.600 "no físicos" así).
 */
async function exportar(): Promise<Fila[]> {
  const db = createClient((process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL)!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const nichos: string[] = []
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await db.from('ph_raw_niches').select('id').order('id').range(desde, desde + 999)
    if (error) throw new Error(error.message)
    nichos.push(...(data ?? []).map((r) => r.id as string))
    if (!data || data.length < 1000) break
  }
  const out: Fila[] = []
  const deNicho = async (niche: string) => {
    for (let desde = 0; ; desde += 1000) {
      const { data, error } = await db.from('ph_raw_clusters').select('niche,page_id,titulo,cuerpo,url,status,verdict_note')
        .eq('niche', niche).in('status', ['monoproducto', 'descartado'])
        .order('page_id').order('cluster_key').range(desde, desde + 999)
      if (error) throw new Error(`${niche}: ${error.message}`)
      for (const r of data ?? []) {
        const e = etiquetaDe(r.status, r.verdict_note)
        if (e && (r.titulo || r.cuerpo)) out.push({ niche: r.niche, page_id: r.page_id, titulo: r.titulo, cuerpo: r.cuerpo, url: r.url, etiqueta: e })
      }
      if (!data || data.length < 1000) break
    }
  }
  for (let i = 0; i < nichos.length; i += 8) await Promise.all(nichos.slice(i, i + 8).map(deNicho))
  return out
}

const pct = (x: number) => `${(x * 100).toFixed(1)} %`

async function main() {
  const filas = await exportar()
  const cuenta = (e: Etiqueta) => filas.filter((f) => f.etiqueta === e).length
  console.log(`etiquetas: aprobado ${cuenta('aprobado')} · fuera ${cuenta('fuera')} · nofisico ${cuenta('nofisico')} · nichos ${new Set(filas.map((f) => f.niche)).size}`)
  const t0 = Date.now()
  const vec = await embeber(filas.map(textoProducto))
  console.log(`embeddings: ${vec.length} en ${((Date.now() - t0) / 1000).toFixed(0)} s`)

  // ── "no es físico" ──
  const yA = filas.map((f) => (f.etiqueta === 'nofisico' ? 1 : 0))
  const cv = validacionCruzada(vec, yA, filas.map((f) => f.page_id))
  const rA = recallConPrecision(cv, yA, PRECISION)
  const perdidosA = cv.filter((p, i) => !yA[i] && p >= rA.umbral).length / yA.filter((t) => !t).length
  const final = entrenarLogistica(vec, yA)
  console.log(`no es físico: umbral p ≥ ${rA.umbral.toFixed(3)} → descarta ${pct(rA.recall)} de los no físicos, pierde ${pct(perdidosA)} de los físicos (CV por anunciante)`)

  // ── "fuera del nicho" ──
  const idxB = filas.map((f, i) => (f.etiqueta === 'nofisico' ? -1 : i)).filter((i) => i >= 0)
  const porNicho = new Map<string, number[]>()
  for (const i of idxB) porNicho.set(filas[i].niche, [...(porNicho.get(filas[i].niche) ?? []), i])
  const puntajes: number[] = [], esFuera: number[] = []
  for (const i of idxB) {
    const historia = porNicho.get(filas[i].niche)!.filter((j) => j !== i)
      .map((j) => ({ v: vec[j], pageId: filas[j].page_id, aprobado: filas[j].etiqueta === 'aprobado' }))
    const s = puntajeNicho(vec[i], filas[i].page_id, historia)
    if (s === null) continue
    puntajes.push(s); esFuera.push(filas[i].etiqueta === 'fuera' ? 1 : 0)
  }
  const rB = recallConPrecision(puntajes.map((s) => -s), esFuera, PRECISION_NICHO)
  const umbralNicho = -rB.umbral
  const perdidosB = puntajes.filter((s, i) => !esFuera[i] && s <= umbralNicho).length / esFuera.filter((t) => !t).length
  // La curva, para decidir el punto con números (no se escribe al artefacto).
  for (const p of [0.98, 0.97, 0.95, 0.9]) {
    const r = recallConPrecision(puntajes.map((x) => -x), esFuera, p)
    const perd = puntajes.filter((x, i) => !esFuera[i] && x <= -r.umbral).length / esFuera.filter((t) => !t).length
    console.log(`  (curva) precisión ${pct(p)} → descarta ${pct(r.recall)} de los fuera, pierde ${pct(perd)} de los aprobados`)
  }
  console.log(`fuera del nicho: umbral ≤ ${umbralNicho.toFixed(4)} → descarta ${pct(rB.recall)} de los fuera, pierde ${pct(perdidosB)} de los aprobados (${puntajes.length} con historia)`)

  const r5 = (x: number) => Math.round(x * 1e5) / 1e5
  const modelo: ModeloVeredicto = {
    modelo: MODELO_EMBEDDINGS,
    entrenado: new Date().toISOString(),
    fisico: { w: final.w.map(r5), b: r5(final.b), umbral: r5(rA.umbral), precision: PRECISION, recallCv: r5(rA.recall) },
    nicho: { k: 3, umbral: r5(umbralNicho), precision: PRECISION_NICHO, recallCv: r5(rB.recall) },
    n: { aprobado: cuenta('aprobado'), fuera: cuenta('fuera'), nofisico: cuenta('nofisico') },
  }
  fs.writeFileSync(RUTA_MODELO, JSON.stringify(modelo, null, 1) + '\n')
  console.log(`\nescrito: ${RUTA_MODELO}`)
}

main().catch((e) => { console.error(e); process.exit(1) })
