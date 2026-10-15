import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@ph/shared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ph/shared')>()),
  linkGuardadoFicha: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/supabase/server', () => ({ getUser: vi.fn() }))
vi.mock('@/lib/fichas/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/fichas/db')>()),
  createFicha: vi.fn(async (_uid: string, input: { nombre: string; nicho: string | null }) => ({
    id: 'f1', user_id: 'u1', precio: 0, costo: 0, margen: null, problema: '', beneficios: [], publico: '',
    fotos: [], testimonios: [], confianza: null, created_at: '2026-10-14T00:00:00Z', ...input,
  })),
  getFicha: vi.fn(async () => ({ id: 'f1', tienda: 'leyendo' })),
  listFichas: vi.fn().mockResolvedValue([]),
}))
vi.mock('@/lib/fichas/tienda', () => ({
  completarAlCrear: vi.fn(async (_uid: string, row: unknown) => row),
}))

import { NextRequest } from 'next/server'
import { GET, POST } from './route'
import { categoryOf, linkGuardadoFicha } from '@ph/shared'
import { getUser } from '@/lib/supabase/server'
import { createFicha } from '@/lib/fichas/db'
import { completarAlCrear } from '@/lib/fichas/tienda'

const ficha = {
  nombre: 'Cepillo alisador de vapor', precio: 0, costo: 0, problema: '', beneficios: [],
  publico: '', nicho: null, fotos: [], testimonios: [],
  confianza: { pagos: [], entrega: '', envio: '', garantia: '' },
}
const req = (body: unknown) => new NextRequest('http://localhost/api/fichas', { method: 'POST', body: JSON.stringify(body) })

beforeEach(() => {
  vi.mocked(getUser).mockResolvedValue({ id: 'u1' } as never)
  vi.mocked(createFicha).mockClear()
  vi.mocked(linkGuardadoFicha).mockClear()
})

describe('fichas', () => {
  it('sin sesión: 401', async () => {
    vi.mocked(getUser).mockResolvedValueOnce(null)
    expect((await GET()).status).toBe(401)
  })

  it('datos inválidos: 400 con el mensaje del schema', async () => {
    const res = await POST(req({ ficha: { ...ficha, nombre: '' } }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('Ponle un nombre a la ficha.')
  })

  it('desde un producto del buscador: guarda el origen, hereda la categoría y vincula el guardado', async () => {
    const res = await POST(req({ ficha, productoId: 'masajeador cervical:123:calma.mx/masajeador' }))
    expect(res.status).toBe(200)
    const [uid, input, origen] = vi.mocked(createFicha).mock.calls[0]
    expect(uid).toBe('u1')
    expect(input.nicho).toBe(categoryOf('masajeador cervical'))
    expect(input.nicho).not.toBeNull()
    expect(origen).toEqual({ niche: 'masajeador cervical', pageId: '123', clusterKey: 'calma.mx/masajeador' })
    expect(linkGuardadoFicha).toHaveBeenCalledWith('u1', '123', 'calma.mx/masajeador', 'f1')
    // Se completa desde la tienda y vuelve con su estado ("Completando…").
    expect(vi.mocked(completarAlCrear).mock.calls[0][2]).toEqual(origen)
    expect((await res.json()).ficha.tienda).toBe('leyendo')
  })

  it('sin producto: no vincula nada ni lee tienda', async () => {
    vi.mocked(completarAlCrear).mockClear()
    const res = await POST(req({ ficha }))
    expect(linkGuardadoFicha).not.toHaveBeenCalled()
    expect(completarAlCrear).not.toHaveBeenCalled()
    expect((await res.json()).ficha.tienda).toBeNull()
  })
})
