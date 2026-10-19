import { describe, expect, it } from 'vitest'
import { conservaJuicio, type ClusterPrevio, type RawClusterRow } from '@ph/shared'
import { elegirParaSello, filtrar, guardNombre, guardDescripcion, puntajeNicho, topeSello, PREFIJO_FILTRO, TOPE_MAX, TOPE_MIN, type ModeloVeredicto } from './veredicto-hibrido'
import { veredictoHibrido, NOTA_SIN_SELLO, type DepsHibrido } from './hibrido-nicho'
import type { Juez } from './nicho-verdict'

const v = (...xs: number[]) => Float32Array.from(xs)

describe('guardNombre (los nombres malos medidos en la Fase 0)', () => {
  const fuente = 'Crema de baba de caracol para el acné. Ver catálogo. welcome-offer-1'
  it('el slug de la URL se arregla', () => {
    expect(guardNombre('crema-baba-de-caracol', fuente)).toBe('Crema baba de caracol')
  })
  it('una ruta, un slug numerado o un botón se descartan', () => {
    expect(guardNombre('/send', fuente)).toBeNull()
    expect(guardNombre('welcome-offer-1', fuente)).toBeNull()
    expect(guardNombre('Ver catálogo', fuente)).toBeNull()
    expect(guardNombre('90 DÍAS GARANTÍA REEMBOLSO', '90 DÍAS GARANTÍA REEMBOLSO')).toBeNull()
    expect(guardNombre('Firm Body or Money Back', 'Firm Body or Money Back!')).toBeNull()
    expect(guardNombre('Empieza tu cambio', 'Empieza tu cambio')).toBeNull()
    // Un nombre de producto en inglés sigue pasando.
    expect(guardNombre('Lift & Tone Flabby Arms', 'Lift & Tone Flabby Arms 💪')).toBe('Lift & Tone Flabby Arms')
  })
  it('un nombre que no sale del anuncio se descarta', () => {
    expect(guardNombre('Sérum de vitamina C', fuente)).toBeNull()
    expect(guardNombre('Crema de caracol', fuente)).toBe('Crema de caracol')
  })
  it('la descripción no puede traer cifras que el anuncio no tiene', () => {
    expect(guardDescripcion('Reduce el acné en 7 días', fuente)).toBeNull()
    expect(guardDescripcion('Crema que ayuda a cuidar la piel con acné', fuente)).not.toBeNull()
  })
})

describe('filtrar y puntajeNicho', () => {
  const m = { fisico: { umbral: 0.8 }, nicho: { k: 3, umbral: -0.05 } } as ModeloVeredicto
  it('las notas empiezan con el prefijo que `juicio.ts` re-mide', () => {
    expect(filtrar(m, 0.9, null)).toMatch(new RegExp(`^${PREFIJO_FILTRO} no es producto físico`))
    expect(filtrar(m, 0.1, -0.2)).toMatch(new RegExp(`^${PREFIJO_FILTRO} fuera del nicho`))
    expect(filtrar(m, 0.1, 0)).toBeNull()
    expect(filtrar(m, 0.1, null)).toBeNull()   // sin historia, no filtra
  })
  it('sin historia de los dos lados no hay puntaje, y el mismo anunciante no cuenta', () => {
    const h = [{ v: v(1, 0), pageId: 'a', aprobado: true }, { v: v(0, 1), pageId: 'b', aprobado: false }]
    expect(puntajeNicho(v(1, 0), 'x', h)).toBeCloseTo(1)
    expect(puntajeNicho(v(1, 0), 'a', h)).toBeNull()
    expect(puntajeNicho(v(1, 0), 'x', h.slice(0, 1))).toBeNull()
  })
  it('elegirParaSello toma los de más volumen sin juicio previo', () => {
    const cs = [{ estimado: 10, yaJuzgado: false }, { estimado: 99, yaJuzgado: true }, { estimado: 50, yaJuzgado: false }, { estimado: 5, yaJuzgado: false }]
    expect(elegirParaSello(cs, 2)).toEqual([2, 0])
  })
  it('el tope es lo sin juzgar, entre el mínimo y el máximo', () => {
    expect(topeSello(3)).toBe(TOPE_MIN)
    expect(topeSello(45)).toBe(45)
    expect(topeSello(500)).toBe(TOPE_MAX)
  })
})

// ── El orquestador, con dependencias falsas ──
const fila = (page_id: string, cluster_key: string, ad_count: number, status = 'sin_verificar'): RawClusterRow => ({
  niche: 'acne', page_id, cluster_key, ad_count, muestra_n: 5, muestra_tot: 30,
  titulo: cluster_key, cuerpo: null, url: null, name: page_id, country: 'MX',
  status, kind: 'indeterminado', product_name: null, descripcion: null,
  verdict_note: 'medido sin verificación de nicho', senal_nicho: 'titulo', ad_start_date: null, verified_at: '',
} as unknown as RawClusterRow)
const previo = (page_id: string, cluster_key: string, status: string, verdict_note: string, extra: Partial<ClusterPrevio> = {}): ClusterPrevio => ({
  page_id, cluster_key, status, verdict_note, product_name: null, descripcion: null, titulo: cluster_key, cuerpo: null, url: null, ...extra,
})

// El "embedding" es el título: `no-fisico` va al eje 0, `ducha` (fuera) al 1, lo demás al 2.
const embeber = async (ts: string[]) => ts.map((t) => (t.includes('no-fisico') ? v(1, 0, 0) : t.includes('ducha') ? v(0, 1, 0) : v(0, 0, 1)))
const modelo = { fisico: { w: [10, 0, 0], b: -5, umbral: 0.9 }, nicho: { k: 3, umbral: -0.05 } } as unknown as ModeloVeredicto
const juezAprueba: Juez = async () => ({ kind: 'fisico', perteneceAlNicho: true, citaVerificada: true, motivo: 'crema', productName: 'Crema LLM', descripcion: 'desc LLM' } as Awaited<ReturnType<Juez>>)
const deps = (o: Partial<DepsHibrido> = {}): DepsHibrido => ({
  modelo, embeber, juez: juezAprueba, redactar: async () => ({ nombre: 'Nombre nano', descripcion: 'desc nano' }), ...o,
})
// Justo la historia mínima (HISTORIA_MIN): 5 aprobados y 3 fuera, cada uno de otro anunciante.
const historia = [
  ...[1, 2, 3, 4, 5].map((k) => previo(`ha${k}`, `crema buena ${k}`, 'monoproducto', 'crema')),
  ...[1, 2, 3].map((k) => previo(`hf${k}`, `ducha filtro ${k}`, 'descartado', 'fuera del nicho: filtra agua')),
]

describe('veredictoHibrido', () => {
  it('filtra, sella los de más volumen y redacta el resto', async () => {
    const filas = [
      fila('p1', 'no-fisico curso', 100), fila('p2', 'ducha nueva', 90),
      fila('p3', 'crema a', 80), fila('p4', 'crema b', 70), fila('p5', 'crema c', 60),
      fila('p6', 'crema mala', 50, 'descartado'),
    ]
    const { filas: out, resumen } = await veredictoHibrido('acne', filas, historia, deps({ tope: 2 }))
    expect(out[0].verdict_note).toMatch(/^filtro: no es producto físico/)
    expect(out[1].verdict_note).toMatch(/^filtro: fuera del nicho/)
    expect(out[2].status).toBe('monoproducto')
    expect(out[3].status).toBe('monoproducto')
    expect(out[4]).toMatchObject({ status: 'sin_verificar', product_name: 'Nombre nano', verdict_note: NOTA_SIN_SELLO })
    expect(out[5].status).toBe('descartado')   // lo decidido por el código no se toca
    expect(resumen).toMatchObject({ candidatos: 5, filtroFisico: 1, filtroNicho: 1, alLlm: 2, sellados: 2, nano: 1 })
  })

  it('sin la historia mínima el filtro de nicho no aplica (con poca historia se equivoca más)', async () => {
    const corta = [...historia.slice(0, 4), ...historia.slice(5)]   // 4 aprobados
    const { filas: out, resumen } = await veredictoHibrido('acne', [fila('p2', 'ducha nueva', 90)], corta, deps({ juez: null }))
    expect(out[0].status).toBe('sin_verificar')
    expect(resumen).toMatchObject({ sinHistoria: true, filtroNicho: 0 })
  })

  it('sin tope explícito, el LLM ve todo lo sin juzgar', async () => {
    const filas = Array.from({ length: 15 }, (_, k) => fila(`q${k}`, `crema ${k}`, 100 - k))
    const { resumen } = await veredictoHibrido('acne', filas, historia, deps())
    expect(resumen).toMatchObject({ tope: 15, alLlm: 15, nano: 0 })
  })

  it('lo ya juzgado no va al LLM, y un nombre previo no se vuelve a pagar', async () => {
    let llamadas = 0
    const juez: Juez = async (i) => { llamadas++; return juezAprueba(i) }
    const previos = [...historia,
      previo('p1', 'crema a', 'monoproducto', 'crema'),
      previo('p2', 'crema b', 'sin_verificar', NOTA_SIN_SELLO, { product_name: 'Ya nombrada' })]
    const { filas: out, resumen } = await veredictoHibrido('acne', [fila('p1', 'crema a', 99), fila('p2', 'crema b', 1)], previos, deps({ juez, tope: 1 }))
    // p1 ya tenía sello: queda sin_verificar acá y `conservarJuicio` le copia el juicio al escribir.
    expect(conservaJuicio({ status: out[0].status ?? null, verdict_note: out[0].verdict_note ?? null }, previos[2])).toBe(true)
    expect(out[1].status).toBe('monoproducto')   // p2 no tenía juicio: es el único candidato
    expect(llamadas).toBe(1)
    expect(resumen).toMatchObject({ yaJuzgados: 1, alLlm: 1 })
  })

  it('un nombre que nano ya redactó en otro barrido se reusa', async () => {
    let nano = 0
    const previos = [...historia, previo('p2', 'crema b', 'sin_verificar', NOTA_SIN_SELLO, { product_name: 'Ya nombrada', descripcion: 'd' })]
    const { filas: out, resumen } = await veredictoHibrido('acne', [fila('p2', 'crema b', 1)], previos,
      deps({ juez: null, redactar: async () => { nano++; return { nombre: 'x', descripcion: 'x' } } }))
    expect(out[0].product_name).toBe('Ya nombrada')
    expect(nano).toBe(0)
    expect(resumen.reusados).toBe(1)
  })

  it('un fallo de API DEGRADA: sin sellos y sin nombres, pero el barrido sigue', async () => {
    const juez: Juez = async () => { throw new Error('openai 429: insufficient_quota') }
    const redactar = async () => { throw new Error('openai 429: insufficient_quota') }
    const { filas: out, resumen } = await veredictoHibrido('acne', [fila('p3', 'crema a', 80), fila('p4', 'crema b', 70)], historia, deps({ juez, redactar }))
    expect(out.map((f) => f.status)).toEqual(['sin_verificar', 'sin_verificar'])
    expect(resumen.degradado.length).toBe(2)
  })

  it('sin embeddings no se filtra (falla abierto)', async () => {
    const embeber = async () => { throw new Error('no bajó el modelo') }
    const { filas: out, resumen } = await veredictoHibrido('acne', [fila('p1', 'no-fisico curso', 100)], historia, deps({ embeber, juez: null }))
    expect(out[0]).toMatchObject({ status: 'sin_verificar', product_name: 'Nombre nano' })
    expect(resumen.degradado[0]).toMatch(/^embeddings/)
  })
})
