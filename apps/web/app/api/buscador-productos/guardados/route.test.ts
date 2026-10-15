import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@ph/shared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ph/shared')>()),
  getFilaServida: vi.fn(),
  listGuardados: vi.fn().mockResolvedValue([]),
  insertGuardado: vi.fn().mockResolvedValue(undefined),
  deleteGuardado: vi.fn().mockResolvedValue(undefined),
  pedirTienda: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/supabase/server', () => ({ getUser: vi.fn() }))
vi.mock('@/lib/fichas/db', () => ({
  fichaPorOrigen: vi.fn().mockResolvedValue(null),
  nombresDeFichas: vi.fn().mockResolvedValue(new Map()),
}))

import { NextRequest } from 'next/server'
import { DELETE, POST } from './route'
import { deleteGuardado, getFilaServida, insertGuardado, pedirTienda } from '@ph/shared'
import { getUser } from '@/lib/supabase/server'
import { fichaPorOrigen } from '@/lib/fichas/db'

const req = (method: string, body: unknown) =>
  new NextRequest('http://localhost/api/buscador-productos/guardados', { method, body: JSON.stringify(body) })

const cluster = {
  niche: 'cabello', page_id: '123', cluster_key: 'luma.co/cepillo', ad_count: 44,
  muestra_n: 26, muestra_tot: 30, titulo: 'Cepillo alisador', cuerpo: null,
  url: 'https://luma.co/cepillo', name: 'Luma Hair', country: 'CO', status: 'monoproducto',
}

beforeEach(() => {
  vi.mocked(getUser).mockResolvedValue({ id: 'u1' } as never)
  vi.mocked(insertGuardado).mockClear()
})

describe('guardados', () => {
  it('sin sesión: 401 y no escribe', async () => {
    vi.mocked(getUser).mockResolvedValueOnce(null)
    const res = await POST(req('POST', { id: 'cabello:123:luma.co/cepillo' }))
    expect(res.status).toBe(401)
    expect(insertGuardado).not.toHaveBeenCalled()
  })

  it('el snapshot sale de la fila del serving, no del cliente', async () => {
    vi.mocked(getFilaServida).mockResolvedValueOnce(cluster as never)
    const res = await POST(req('POST', { id: 'cabello:123:luma.co/cepillo', anuncios: 9999 }))
    expect(res.status).toBe(200)
    expect(insertGuardado).toHaveBeenCalledWith(expect.objectContaining({
      user_id: 'u1', page_id: '123', cluster_key: 'luma.co/cepillo', country: 'CO',
      anunciante: 'Luma Hair', anuncios_al_guardar: 44, ficha_id: null,
    }))
    const fila = vi.mocked(insertGuardado).mock.calls[0][0]
    expect(fila.proporcion).toBeCloseTo(26 / 30)
  })

  it('guardar encola la lectura de la tienda con la fila del serving', async () => {
    vi.mocked(getFilaServida).mockResolvedValueOnce(cluster as never)
    vi.mocked(pedirTienda).mockClear()
    await POST(req('POST', { id: 'cabello:123:luma.co/cepillo' }))
    expect(pedirTienda).toHaveBeenCalledWith({ niche: 'cabello', pageId: '123', clusterKey: 'luma.co/cepillo' }, cluster)
  })

  it('si encolar la tienda falla, el guardado sale igual', async () => {
    vi.mocked(getFilaServida).mockResolvedValueOnce(cluster as never)
    vi.mocked(pedirTienda).mockRejectedValueOnce(new Error('caída'))
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await POST(req('POST', { id: 'cabello:123:luma.co/cepillo' }))).status).toBe(200)
    err.mockRestore()
  })

  it('si el producto ya es ficha, nace vinculado ("Ya es tu ficha")', async () => {
    vi.mocked(getFilaServida).mockResolvedValueOnce(cluster as never)
    vi.mocked(fichaPorOrigen).mockResolvedValueOnce({ id: 'f1', nombre: 'Cepillo' })
    await POST(req('POST', { id: 'cabello:123:luma.co/cepillo' }))
    expect(vi.mocked(insertGuardado).mock.calls[0][0].ficha_id).toBe('f1')
  })

  it('un producto que ya no está en el serving: 404 con mensaje', async () => {
    vi.mocked(getFilaServida).mockResolvedValueOnce(null)
    const res = await POST(req('POST', { id: 'cabello:123:x' }))
    expect(res.status).toBe(404)
    expect((await res.json()).error).toMatch(/Recarga/)
  })

  it('un id inválido: 400', async () => {
    expect((await POST(req('POST', { id: 'basura' }))).status).toBe(400)
  })

  it('borrar ignora el nicho: el mismo producto desde otra categoría es el mismo guardado', async () => {
    await DELETE(req('DELETE', { id: 'belleza:123:luma.co/cepillo' }))
    expect(deleteGuardado).toHaveBeenCalledWith('u1', '123', 'luma.co/cepillo')
  })
})
