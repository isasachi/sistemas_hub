import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/product-hunter/session', () => ({ readUserId: vi.fn() }))
vi.mock('@/lib/fichas/db', () => ({
  esFichaDe: vi.fn().mockResolvedValue(true),
  setMargenFicha: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/calculadora-costos/db', () => ({
  listAnalisis: vi.fn().mockResolvedValue([]),
  createAnalisis: vi.fn(async (_uid: string, fichaId: string | null, inputs: unknown, titulo: string) => ({
    id: 'a1', fichaId, titulo, inputs, guardadoEn: '2026-10-14T10:00:00Z',
  })),
  getAnalisis: vi.fn(),
  updateAnalisis: vi.fn(async (id: string, _uid: string, inputs: unknown, titulo: string) => ({
    id, fichaId: 'f1', titulo, inputs, guardadoEn: '2026-10-14T11:00:00Z',
  })),
  deleteAnalisis: vi.fn(),
}))

import { NextRequest } from 'next/server'
import { GET, POST } from './route'
import { PUT } from './[id]/route'
import { readUserId } from '@/lib/product-hunter/session'
import { esFichaDe, setMargenFicha } from '@/lib/fichas/db'
import { createAnalisis, getAnalisis, listAnalisis, updateAnalisis } from '@/lib/calculadora-costos/db'
import { referenciaPrecio, referenciaRenta } from '@/lib/calculadora-costos/referencia'

const leads = { ...referenciaRenta('leads'), kind: 'rentabilidad' }
const precio = { ...referenciaPrecio(), kind: 'precio' }
const req = (url: string, method: string, body?: unknown) =>
  new NextRequest(`http://localhost${url}`, { method, body: body === undefined ? undefined : JSON.stringify(body) })
const ctx = (id: string) => ({ params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.mocked(readUserId).mockResolvedValue('u1')
  vi.mocked(setMargenFicha).mockClear()
  vi.mocked(createAnalisis).mockClear()
})

describe('análisis guardados', () => {
  it('sin sesión: 401', async () => {
    vi.mocked(readUserId).mockResolvedValueOnce(null)
    expect((await GET(req('/api/calculadora-costos/sessions', 'GET'))).status).toBe(401)
  })

  it('lista por ficha', async () => {
    await GET(req('/api/calculadora-costos/sessions?fichaId=f1&limit=1', 'GET'))
    expect(listAnalisis).toHaveBeenCalledWith('u1', 'f1', 1)
  })

  it('una hoja que el modelo no puede calcular no se guarda', async () => {
    const res = await POST(req('/api/calculadora-costos/sessions', 'POST', { fichaId: 'f1', inputs: { basura: 1 } }))
    expect(res.status).toBe(400)
    expect(createAnalisis).not.toHaveBeenCalled()
  })

  it('rentabilidad: guarda con título derivado y escribe el margen del MODELO en la ficha', async () => {
    const res = await POST(req('/api/calculadora-costos/sessions', 'POST', { fichaId: 'f1', inputs: leads, margen: 99 }))
    expect(res.status).toBe(200)
    expect(vi.mocked(createAnalisis).mock.calls[0][3]).toBe('Rentabilidad · por leads')
    expect(setMargenFicha).toHaveBeenCalledWith('f1', 'u1', 17.1)
  })

  it('precio: no toca el margen', async () => {
    await POST(req('/api/calculadora-costos/sessions', 'POST', { fichaId: 'f1', inputs: precio }))
    expect(setMargenFicha).not.toHaveBeenCalled()
  })

  it('la ficha de otro usuario: 404 y no guarda', async () => {
    vi.mocked(esFichaDe).mockResolvedValueOnce(false)
    const res = await POST(req('/api/calculadora-costos/sessions', 'POST', { fichaId: 'ajena', inputs: leads }))
    expect(res.status).toBe(404)
    expect(createAnalisis).not.toHaveBeenCalled()
  })

  it('duplicar respeta el título que manda', async () => {
    await POST(req('/api/calculadora-costos/sessions', 'POST', { fichaId: null, inputs: leads, titulo: 'Rentabilidad · por leads (copia)' }))
    expect(vi.mocked(createAnalisis).mock.calls[0][3]).toBe('Rentabilidad · por leads (copia)')
  })

  it('PUT: re-guardar por mensajes renombra y actualiza el margen', async () => {
    vi.mocked(getAnalisis).mockResolvedValueOnce({ id: 'a1', fichaId: 'f1', titulo: 'Rentabilidad · por leads', inputs: leads as never, guardadoEn: '' })
    const mensajes = { ...referenciaRenta('mensajes'), kind: 'rentabilidad' }
    const res = await PUT(req('/api/calculadora-costos/sessions/a1', 'PUT', { inputs: mensajes }), ctx('a1'))
    expect(res.status).toBe(200)
    expect(vi.mocked(updateAnalisis).mock.calls[0][3]).toBe('Rentabilidad · por mensajes')
    expect(setMargenFicha).toHaveBeenCalledWith('f1', 'u1', expect.any(Number))
  })

  it('PUT sobre un análisis ajeno o borrado: 404', async () => {
    vi.mocked(getAnalisis).mockResolvedValueOnce(null)
    expect((await PUT(req('/api/calculadora-costos/sessions/x', 'PUT', { inputs: leads }), ctx('x'))).status).toBe(404)
  })
})
