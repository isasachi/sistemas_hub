import { beforeEach, describe, expect, it, vi } from 'vitest'

// La lógica de los lotes con la base, los créditos y el modelo stubeados: lo que se fija es el
// CONTRATO — qué se valida, cuándo se comprueba el saldo, qué filas se crean y qué workflow se lanza.

const m = vi.hoisted(() => ({
  creditStatus: vi.fn(),
  getFichaRow: vi.fn(),
  structured: vi.fn(),
  insertLote: vi.fn(),
  insertPiezas: vi.fn(),
  insertAngulos: vi.fn(),
  piezasDe: vi.fn(),
  angulosDe: vi.fn(),
  getLoteRow: vi.fn(),
  updatePieza: vi.fn(),
  updateAngulo: vi.fn(),
  moverPiezas: vi.fn(),
  creditosPorLote: vi.fn(),
}))

vi.mock('@/lib/credits', () => ({ creditStatus: m.creditStatus }))
vi.mock('@/lib/fichas/db', () => ({ getFichaRow: m.getFichaRow, toFicha: (r: unknown) => r, nombresDeFichas: vi.fn(async () => new Map()) }))
vi.mock('@/lib/ai-sdk', () => ({ structured: m.structured }))
vi.mock('@/lib/db', () => ({ deleteSession: vi.fn() }))
vi.mock('./referencia', () => ({ crearReferencia: vi.fn(), filaReferencia: vi.fn(), leerReferencia: vi.fn() }))
vi.mock('./lotes-db', async (orig) => {
  const real = await orig<typeof import('./lotes-db')>()
  return {
    ...real,
    insertLote: m.insertLote, insertPiezas: m.insertPiezas, insertAngulos: m.insertAngulos, piezasDe: m.piezasDe, angulosDe: m.angulosDe,
    getLoteRow: m.getLoteRow, updatePieza: m.updatePieza, updateAngulo: m.updateAngulo, moverPiezas: m.moverPiezas, creditosPorLote: m.creditosPorLote,
  }
})

import { ajustarAnuncio, crearLote, descartarAngulo } from './lotes'

const FICHA = 'f0000000-0000-4000-8000-000000000001'
const ficha = (over: Record<string, unknown> = {}) => ({
  id: FICHA, nombre: 'Corrector', problema: 'Dolor de espalda', beneficios: ['Espalda recta'], publico: 'Oficinistas', precio: 89,
  testimonios: [], fotos: [{ url: 'https://s/foto.png', origen: 'tienda' }], confianza: { pagos: [], entrega: '', envio: '', garantia: '' },
  ...over,
})
const owner = { userId: 'u1', access: null }
const lanzar = vi.fn(async () => 'run')
const ctx = { userId: 'u1', owner, lanzar }

let n = 0
const pieza = (over: Record<string, unknown>) => ({
  id: `p${++n}`, lote_id: 'L1', angulo_id: null, numero: 1, estado: 'en_cola', plantilla_id: 'antes-despues', casillas: null, instruccion: null,
  imagen_url: null, modelo: null, error: null, ...over,
})

beforeEach(() => {
  vi.clearAllMocks()
  n = 0
  m.creditStatus.mockResolvedValue({ restantes: 50 })
  m.getFichaRow.mockResolvedValue(ficha())
  m.insertLote.mockImplementation(async (row: Record<string, unknown>) => ({ ...row, id: 'L1', created_at: '2026-10-16T00:00:00Z', insumos: null }))
  m.insertPiezas.mockImplementation(async (rows: Record<string, unknown>[]) => rows.map((r) => pieza(r)))
  m.insertAngulos.mockImplementation(async (rows: Record<string, unknown>[]) => rows.map((r, i) => ({ ...r, id: `a${i + 1}`, descartado: false })))
  m.creditosPorLote.mockResolvedValue(new Map())
})

const plantilla = (over: Record<string, unknown> = {}) => ({ modo: 'plantilla' as const, plantillaId: 'antes-despues-foto', oferta: { descuento: '40', regalos: '' }, cantidad: 3, ...over })

describe('crear un lote de plantilla', () => {
  it('crea N piezas en cola, lanza UN workflow con todas y no cobra al crear', async () => {
    const lote = await crearLote(ctx, FICHA, plantilla())
    expect(lote.modo).toBe('plantilla')
    expect(lote.total).toBe(3)
    expect(lote.terminado).toBe(false)
    expect(lote.creditos).toBe(0)
    expect(m.insertPiezas.mock.calls[0][0]).toHaveLength(3)
    expect(lanzar).toHaveBeenCalledWith({ tipo: 'lote', loteId: 'L1', grupos: [{ anguloId: null, piezaIds: ['p1', 'p2', 'p3'] }], owner })
  })

  it('sin créditos suficientes no crea nada', async () => {
    m.creditStatus.mockResolvedValue({ restantes: 2 })
    await expect(crearLote(ctx, FICHA, plantilla())).rejects.toMatchObject({ status: 429 })
    expect(m.insertLote).not.toHaveBeenCalled()
    expect(lanzar).not.toHaveBeenCalled()
  })

  it('una plantilla que pide testimonios se rechaza si la ficha no los tiene', async () => {
    await expect(crearLote(ctx, FICHA, plantilla({ plantillaId: 'espejo-empanado' }))).rejects.toMatchObject({ status: 409 })
  })

  it('sin ninguna foto (ni de la tienda) no se genera', async () => {
    m.getFichaRow.mockResolvedValue(ficha({ fotos: [] }))
    await expect(crearLote(ctx, FICHA, plantilla())).rejects.toMatchObject({ status: 409 })
  })

  it('la ficha de otro usuario no existe', async () => {
    m.getFichaRow.mockResolvedValue(null)
    await expect(crearLote(ctx, FICHA, plantilla())).rejects.toMatchObject({ status: 404 })
  })

  it('una plantilla retirada ya no se puede pedir, y la que pide oferta no sale sin oferta', async () => {
    await expect(crearLote(ctx, FICHA, plantilla({ plantillaId: 'antes-despues' }))).rejects.toMatchObject({ status: 400 })
    await expect(crearLote(ctx, FICHA, plantilla({ plantillaId: 'oferta-urgencia', oferta: { descuento: '', regalos: '' } }))).rejects.toMatchObject({ status: 409 })
  })

  it('sin sesión no se genera', async () => {
    await expect(crearLote({ ...ctx, owner: null }, FICHA, plantilla())).rejects.toMatchObject({ status: 401 })
  })
})

describe('crear un lote sin base', () => {
  const sinBase = (angulo: string | null, cantidad = 6) => ({ modo: 'sin_base' as const, nicho: 'ortopedia' as const, conciencia: 'frio' as const, angulo, cantidad })
  const angulo = (formato: string) => ({ formato, titulo: 'T', descripcion: 'D', gancho: 'G' })

  it('propone 3 ángulos (gratis), reparte las piezas y lanza un grupo por ángulo', async () => {
    m.structured.mockResolvedValue({ output: { resumen: 'Abre con el problema.', angulos: [angulo('antes-despues-foto'), angulo('pizarra-marcador'), angulo('libre')] }, model: 'g' })
    const lote = await crearLote(ctx, FICHA, sinBase(null, 6))
    if (lote.modo !== 'sin_base') throw new Error('modo')
    expect(lote.angulos.map((a) => a.formato)).toEqual(['Antes y después', 'Pizarra', 'Formato libre'])
    expect(lote.angulos.every((a) => a.anuncios.length === 2)).toBe(true)
    // Sin testimonios: las plantillas que los piden quedan fuera del enum Y se dice en el resumen.
    expect(lote.resumen.faltanTestimonios).toBe(true)
    expect(lote.resumen.texto).toMatch(/testimonios quedaron fuera/)
    const grupos = (lanzar.mock.calls[0] as unknown as [{ grupos: { anguloId: string }[] }])[0].grupos
    expect(grupos.map((g) => g.anguloId)).toEqual(['a1', 'a2', 'a3'])
  })

  it('con un ángulo propio: un solo ángulo con todas las piezas y el título del usuario', async () => {
    m.structured.mockResolvedValue({ output: { resumen: 'r', angulos: [{ ...angulo('pizarra-marcador'), titulo: 'otro' }] }, model: 'g' })
    const lote = await crearLote(ctx, FICHA, sinBase('Nadie nota que lo llevas', 3))
    if (lote.modo !== 'sin_base') throw new Error('modo')
    expect(lote.angulos).toHaveLength(1)
    expect(lote.angulos[0]).toMatchObject({ titulo: 'Nadie nota que lo llevas', propio: true })
    expect(lote.angulos[0].anuncios).toHaveLength(3)
  })
})

describe('acciones sobre un lote', () => {
  const lote = { id: 'L1', user_id: 'u1', ficha_id: FICHA, modo: 'plantilla', titulo: 't', entrada: plantilla(), plantilla_id: 'antes-despues', resumen: null, insumos: null, sesion_id: null, created_at: '' }

  it('ajustar exige un anuncio listo con ajustes, lo pasa a generando y lanza el ajuste', async () => {
    m.getLoteRow.mockResolvedValue(lote)
    m.piezasDe.mockResolvedValue([pieza({ id: 'pz', estado: 'listo', imagen_url: 'https://s/a.png' })])
    await ajustarAnuncio(ctx, 'L1', 'pz', 'titular más grande')
    expect(m.updatePieza).toHaveBeenCalledWith('pz', { estado: 'generando', error: null })
    expect(lanzar).toHaveBeenCalledWith({ tipo: 'ajuste', piezaId: 'pz', instruccion: 'titular más grande', owner })
  })

  // Los créditos son el ÚNICO tope del ajuste (2026-11-23): no hay "N ajustes por anuncio".
  it('sin créditos no se lanza el ajuste, y es lo único que lo frena', async () => {
    m.getLoteRow.mockResolvedValue(lote)
    m.piezasDe.mockResolvedValue([pieza({ id: 'pz', estado: 'listo', imagen_url: 'x' })])
    m.creditStatus.mockResolvedValue({ restantes: 0 })
    await expect(ajustarAnuncio(ctx, 'L1', 'pz', 'algo')).rejects.toMatchObject({ status: 429 })
    expect(lanzar).not.toHaveBeenCalled()
  })

  it('descartar cancela SOLO lo que seguía en cola: eso es lo que no se cobra', async () => {
    m.getLoteRow.mockResolvedValue({ ...lote, modo: 'sin_base', entrada: { modo: 'sin_base', nicho: 'ortopedia', conciencia: 'frio', angulo: null, cantidad: 6 } })
    m.angulosDe.mockResolvedValue([{ id: 'a1', lote_id: 'L1', numero: 1, plantilla_id: null, titulo: 't', descripcion: 'd', gancho: 'g', propio: false, descartado: false }])
    m.piezasDe.mockResolvedValue([pieza({ id: 'x1', angulo_id: 'a1', estado: 'listo' }), pieza({ id: 'x2', angulo_id: 'a1' })])
    m.moverPiezas.mockResolvedValue(['x2'])
    const r = await descartarAngulo('u1', 'L1', 'a1')
    expect(m.moverPiezas).toHaveBeenCalledWith(['x1', 'x2'], 'en_cola', 'cancelado')
    expect(r.devueltos).toBe(1)
  })
})
