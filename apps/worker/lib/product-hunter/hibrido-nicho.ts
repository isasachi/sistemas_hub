// El veredicto híbrido de UN nicho, sobre los productos que acaba de medir `scan-nicho --hibrido`
// (las reglas y los umbrales viven en `veredicto-hibrido.ts`; esto es el orden y la degradación).
//
//   código (share, muestra, lista negra — ya aplicado por `clustersDeAnunciante` sin juez)
//     → lo que ya tiene juicio del LLM se deja: `conservarJuicio` lo copia al escribir
//     → filtro "no es físico" y filtro "fuera del nicho" (embeddings locales; el de nicho solo con
//       HISTORIA_MIN)
//     → el LLM para el sello: todo lo sin juzgar, por volumen, con el tope de `topeSello`
//     → el resto: nombre y descripción por nano (o los que ya tenía la fila)
//
// ⚠️ NADA DE ESTO FRENA EL BARRIDO. Si fallan los embeddings no se filtra; si la API del LLM cae
// (saldo, 429, 5xx) los que quedaban van a nano; si cae nano quedan sin nombre. Todo eso deja el
// producto `sin_verificar`, que es lo mismo que hacía el barrido sin LLM: un problema de saldo no
// puede costar las navegaciones a Meta ya hechas. Las dependencias se inyectan para el test.
import { esJuicio, type ClusterPrevio, type RawClusterRow } from '@ph/shared'
import type { Juez } from './nicho-verdict'
import { sellar, esFalloDeApi } from './scan-verify'
import { textoProducto } from './embeddings'
import {
  pNoFisico, puntajeNicho, filtrar, elegirParaSello, topeSello, HISTORIA_MIN, type ModeloVeredicto,
} from './veredicto-hibrido'

export interface DepsHibrido {
  modelo: ModeloVeredicto
  embeber: (textos: string[]) => Promise<Float32Array[]>
  /** null = sin LLM: nadie recibe el sello y todo va a nano. */
  juez: Juez | null
  redactar: (c: { niche: string; titulo: string | null; cuerpo: string | null; url: string | null }) => Promise<{ nombre: string | null; descripcion: string | null }>
  tope?: number
  log?: (s: string) => void
}

export interface ResumenHibrido {
  candidatos: number
  yaJuzgados: number
  filtroFisico: number
  filtroNicho: number
  /** El nicho no tenía HISTORIA_MIN: el filtro de nicho no aplicó. */
  sinHistoria: boolean
  /** El tope del LLM de esta corrida (`topeSello`). */
  tope: number
  alLlm: number
  sellados: number
  nano: number
  reusados: number
  degradado: string[]
}

export const NOTA_SIN_SELLO = 'sin sello: pasó los filtros del veredicto híbrido'
const clave = (r: { page_id: string; cluster_key: string }) => `${r.page_id}|${r.cluster_key}`

/** Lo que el LLM ya miró. Un "sin cita textual" no es un juicio (`juicio.ts`), pero ya se pagó. */
const yaJuzgado = (p: ClusterPrevio | undefined) => esJuicio(p) || !!p?.verdict_note?.startsWith('sin cita textual')

/** Historia del nicho para el filtro de pertenencia: solo lo que el LLM aprobó o sacó del nicho. */
function historiaDe(previos: ClusterPrevio[]) {
  return previos.filter((p) => (p.titulo || p.cuerpo) && (p.status === 'monoproducto'
    || (p.status === 'descartado' && (p.verdict_note ?? '').startsWith('fuera del nicho:'))))
}

async function enPool<T>(xs: T[], n: number, f: (x: T) => Promise<void>) {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(n, xs.length) }, async () => { while (i < xs.length) await f(xs[i++]) }))
}

export async function veredictoHibrido(
  niche: string, filas: RawClusterRow[], previos: ClusterPrevio[], deps: DepsHibrido,
): Promise<{ filas: RawClusterRow[]; resumen: ResumenHibrido }> {
  const log = deps.log ?? (() => {})
  const prev = new Map(previos.map((p) => [clave(p), p]))
  const out = filas.map((f) => ({ ...f }))
  const r: ResumenHibrido = {
    candidatos: 0, yaJuzgados: 0, filtroFisico: 0, filtroNicho: 0, sinHistoria: false, tope: 0,
    alLlm: 0, sellados: 0, nano: 0, reusados: 0, degradado: [],
  }

  // Solo lo que el código dejó pasar (`sin_verificar`): los descartes por share, muestra o lista
  // negra ya están decididos.
  const nuevos: number[] = []
  for (const [i, f] of out.entries()) {
    if (f.status !== 'sin_verificar') continue
    r.candidatos++
    const p = prev.get(clave(f))
    if (yaJuzgado(p)) {
      r.yaJuzgados++
      // Un juicio lo copia `conservarJuicio` al escribir; un "sin cita" no es juicio y hay que
      // copiarlo acá, o la fila perdería el nombre que redactó el LLM y se le volvería a pagar.
      if (!esJuicio(p)) Object.assign(f, { status: p!.status, verdict_note: p!.verdict_note, product_name: p!.product_name, descripcion: p!.descripcion })
      continue
    }
    nuevos.push(i)
  }

  // ── Filtros ──
  let vivos = nuevos
  const historia = historiaDe(previos)
  try {
    const vec = await deps.embeber([...nuevos.map((i) => out[i]), ...historia].map(textoProducto))
    const h = historia.map((p, j) => ({ v: vec[nuevos.length + j], pageId: p.page_id, aprobado: p.status === 'monoproducto' }))
    const nAp = h.filter((x) => x.aprobado).length
    r.sinHistoria = nAp < HISTORIA_MIN.aprobados || h.length - nAp < HISTORIA_MIN.fuera
    vivos = []
    for (const [j, i] of nuevos.entries()) {
      const nicho = r.sinHistoria ? null : puntajeNicho(vec[j], out[i].page_id, h, deps.modelo.nicho.k)
      const nota = filtrar(deps.modelo, pNoFisico(deps.modelo, vec[j]), nicho)
      if (!nota) { vivos.push(i); continue }
      if (nota.includes('no es producto físico')) r.filtroFisico++; else r.filtroNicho++
      Object.assign(out[i], { status: 'descartado', kind: 'indeterminado', product_name: null, descripcion: null, verdict_note: nota })
    }
  } catch (e) {
    r.degradado.push(`embeddings: ${(e as Error).message.slice(0, 120)}`)
    log(`⚠ sin filtros del híbrido (embeddings): ${(e as Error).message.slice(0, 160)}`)
  }

  // ── El sello ──
  const conSello = new Set<number>()
  // El tope se cuenta sobre lo SIN JUZGAR antes de los filtros: lo que el filtro saca ya está
  // decidido y no gasta tope.
  r.tope = deps.tope ?? topeSello(nuevos.length)
  if (deps.juez) {
    const elegidos = elegirParaSello(vivos.map((i) => ({ estimado: out[i].ad_count ?? 0, yaJuzgado: false })), r.tope).map((k) => vivos[k])
    let caido = false
    await enPool(elegidos, 4, async (i) => {
      if (caido) return
      const f = out[i]
      r.alLlm++
      try {
        const v = await sellar(deps.juez!, niche, f.name ?? null, { key: f.cluster_key, titulo: f.titulo ?? null, cuerpo: f.cuerpo ?? null })
        Object.assign(f, { status: v.status, kind: v.kind, product_name: v.productName, descripcion: v.descripcion ?? null, verdict_note: v.nota })
        conSello.add(i)
        if (v.status === 'monoproducto') r.sellados++
      } catch (e) {
        const msg = (e as Error).message
        if (esFalloDeApi(msg)) {
          if (caido) return
          caido = true
          r.degradado.push(`llm: ${msg.split('\n')[0].slice(0, 120)}`)
          log(`⚠ el LLM no responde (${msg.split('\n')[0].slice(0, 120)}) — el resto va sin sello`)
        } else log(`✗ sello de ${f.cluster_key}: ${msg.split('\n')[0].slice(0, 120)}`)
      }
    })
  }

  // ── Nombre y descripción del resto ──
  const resto = vivos.filter((i) => !conSello.has(i))
  const aNano: number[] = []
  for (const i of resto) {
    const p = prev.get(clave(out[i]))
    Object.assign(out[i], { kind: 'indeterminado', verdict_note: NOTA_SIN_SELLO })
    // Ya redactado en un barrido anterior: no se paga dos veces.
    if (p?.product_name) { Object.assign(out[i], { product_name: p.product_name, descripcion: p.descripcion }); r.reusados++ }
    else aNano.push(i)
  }
  let nanoCaido = false
  await enPool(aNano, 6, async (i) => {
    if (nanoCaido) return
    const f = out[i]
    try {
      const d = await deps.redactar({ niche, titulo: f.titulo ?? null, cuerpo: f.cuerpo ?? null, url: f.url ?? null })
      Object.assign(f, { product_name: d.nombre, descripcion: d.descripcion })
      r.nano++
    } catch (e) {
      const msg = (e as Error).message
      if (esFalloDeApi(msg)) {
        if (nanoCaido) return
        nanoCaido = true
        r.degradado.push(`nano: ${msg.slice(0, 120)}`)
        log(`⚠ nano no responde (${msg.slice(0, 120)}) — el resto queda sin nombre`)
      } else log(`✗ nano en ${f.cluster_key}: ${msg.slice(0, 120)}`)
    }
  })

  return { filas: out, resumen: r }
}
