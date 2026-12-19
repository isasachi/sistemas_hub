import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClonadorSesionRow } from '@ph/shared'

const mocks = vi.hoisted(() => ({
  crearClonadorRow: vi.fn(),
  getClonadorRow: vi.fn(),
  listarClonadorRows: vi.fn(),
  actualizarClonador: vi.fn(),
  reclamarAnalisisClonador: vi.fn(),
  borrarClonador: vi.fn(),
  getFichaRow: vi.fn(),
  toFicha: vi.fn(),
  fetchAsBuffer: vi.fn(),
}))

vi.mock('./db', () => ({
  crearClonadorRow: mocks.crearClonadorRow,
  getClonadorRow: mocks.getClonadorRow,
  listarClonadorRows: mocks.listarClonadorRows,
  actualizarClonador: mocks.actualizarClonador,
  reclamarAnalisisClonador: mocks.reclamarAnalisisClonador,
  borrarClonador: mocks.borrarClonador,
}))

vi.mock('@/lib/fichas/db', () => ({
  getFichaRow: mocks.getFichaRow,
  toFicha: mocks.toFicha,
}))

vi.mock('@/lib/storage', () => ({
  fetchAsBuffer: mocks.fetchAsBuffer,
}))

import { aClonadorVista, ClonadorError, crearSesion, estadoClonadorDe, obtener, type Ctx } from './sesiones'

const FICHA_CON_FOTO = {
  id: 'f1',
  nombre: 'Sérum C',
  precio: 129,
  fotos: [{ url: 'https://storage.test/prod.png', origen: 'branding' }],
  testimonios: [],
}

const rowBase = (o: Partial<ClonadorSesionRow> = {}): ClonadorSesionRow => ({
  id: 'c1',
  user_id: 'u1',
  ficha_id: 'f1',
  source_url: 'https://mitienda.pe/products/serum',
  source_domain: 'mitienda.pe',
  titulo: 'Sérum C · mitienda.pe',
  opciones: { estiloPaleta: 'marca', incluirStickyBar: true },
  captura_estado: 'pendiente',
  captura_intentos: 0,
  captura_desde: null,
  captura_error: null,
  captura: null,
  analisis_estado: null,
  analisis_desde: null,
  analisis_error: null,
  blueprint: null,
  generacion_estado: null,
  generacion_desde: null,
  generacion_error: null,
  assets: null,
  secciones_codigo: null,
  preview_html: null,
  creada_en: '2026-12-19T15:00:00Z',
  actualizada_en: '2026-12-19T15:00:00Z',
  ...o,
})

const ctxDe = () => {
  const lanzar = vi.fn(async () => 'run-1')
  const ctx: Ctx = { userId: 'u1', lanzar }
  return { ctx, lanzar }
}

describe('clonador sesiones', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getFichaRow.mockResolvedValue({ id: 'f1' })
    mocks.toFicha.mockReturnValue(FICHA_CON_FOTO)
  })

  it('rechaza URL privada o ficha sin foto propia al crearSesion', async () => {
    const { ctx } = ctxDe()
    await expect(crearSesion(ctx, { fichaId: 'f1', url: 'http://127.0.0.1/products/x' })).rejects.toSatisfy(
      (e: unknown) => e instanceof ClonadorError && e.status === 400,
    )

    mocks.toFicha.mockReturnValueOnce({ ...FICHA_CON_FOTO, fotos: [{ url: 'https://x.com/t.jpg', origen: 'tienda' }] })
    await expect(crearSesion(ctx, { fichaId: 'f1', url: 'https://mitienda.pe/products/serum' })).rejects.toSatisfy(
      (e: unknown) => e instanceof ClonadorError && e.status === 409,
    )
  })

  it('dispara análisis de forma atómica cuando la captura ya terminó', async () => {
    const lista = rowBase({ captura_estado: 'lista', analisis_estado: null })
    const analizando = rowBase({ captura_estado: 'lista', analisis_estado: 'analizando', analisis_desde: new Date().toISOString() })
    mocks.getClonadorRow.mockResolvedValueOnce(lista).mockResolvedValueOnce(analizando)
    mocks.reclamarAnalisisClonador.mockResolvedValueOnce(true)

    const { ctx, lanzar } = ctxDe()
    const v = await obtener(ctx, 'c1')
    expect(mocks.reclamarAnalisisClonador).toHaveBeenCalledWith('c1')
    expect(lanzar).toHaveBeenCalledWith({ tipo: 'analisis', id: 'c1' })
    expect(v.estado).toBe('analizando')
  })

  it('estadoClonadorDe devuelve error (nunca revisando) si el análisis venció sin blueprint', () => {
    const hace20Min = new Date(Date.now() - 20 * 60_000).toISOString()
    const vencida = rowBase({
      captura_estado: 'lista',
      analisis_estado: 'analizando',
      analisis_desde: hace20Min,
      blueprint: null,
    })
    expect(estadoClonadorDe(vencida)).toBe('error')
    expect(aClonadorVista(vencida).error).toMatch(/interrumpió/)

    const sinBp = rowBase({
      captura_estado: 'lista',
      analisis_estado: 'listo',
      blueprint: null,
    })
    expect(estadoClonadorDe(sinBp)).toBe('error')
  })
})
