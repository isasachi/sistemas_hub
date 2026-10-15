import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@ph/shared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ph/shared')>()),
  getTienda: vi.fn(),
  getFilaServida: vi.fn(),
  pedirTienda: vi.fn().mockResolvedValue(undefined),
  productoPrincipal: vi.fn(),
}))
vi.mock('./db', () => ({ patchFichaRow: vi.fn(async (_id: string, _u: string, patch: object) => ({ id: 'f1', ...patch })) }))

import { getFilaServida, getTienda, pedirTienda, productoPrincipal, type TiendaRow } from '@ph/shared'
import { completarAlCrear } from './tienda'
import { patchFichaRow, type FichaRow } from './db'

const ref = { niche: 'faja', pageId: '1', clusterKey: 'x.com/faja' }
const row = {
  id: 'f1', user_id: 'u1', nombre: 'Faja del anuncio', precio: 0, costo: 0, margen: null, problema: '',
  beneficios: [], publico: '', nicho: null, fotos: [], testimonios: [], sugeridos: ['nombre'],
  confianza: { pagos: [], entrega: '', envio: '', garantia: '' }, created_at: '',
} as FichaRow
const cluster = { niche: 'faja', page_id: '1', cluster_key: 'x.com/faja', url: 'https://x.com/products/faja' }

beforeEach(() => {
  vi.mocked(patchFichaRow).mockClear()
  vi.mocked(pedirTienda).mockClear()
})

describe('ficha recién creada desde el buscador', () => {
  it('tienda ya leída (otro usuario la pidió): se aplica en el acto', async () => {
    vi.mocked(getTienda).mockResolvedValueOnce({ estado: 'listo', nombre: 'Faja moldeadora 6 zonas', problema: 'p', beneficios: ['b'], publico: 'x', fotos: ['https://s/1.jpg'] } as TiendaRow)
    const r = await completarAlCrear('u1', row, ref)
    expect(r.nombre).toBe('Faja moldeadora 6 zonas')
    expect(vi.mocked(patchFichaRow).mock.calls[0][2]).toMatchObject({ sugeridos: ['nombre', 'problema', 'beneficios', 'publico'] })
    expect(pedirTienda).not.toHaveBeenCalled()
  })

  it('tienda nunca pedida: se encola y la ficha sale como está', async () => {
    vi.mocked(getTienda).mockResolvedValueOnce(null)
    vi.mocked(getFilaServida).mockResolvedValueOnce(cluster as never)
    expect(await completarAlCrear('u1', row, ref)).toBe(row)
    expect(pedirTienda).toHaveBeenCalledWith(ref, cluster)
  })

  it('tienda en proceso: no hace nada (la aplica el worker)', async () => {
    vi.mocked(getTienda).mockResolvedValueOnce({ estado: 'procesando' } as TiendaRow)
    expect(await completarAlCrear('u1', row, ref)).toBe(row)
    expect(patchFichaRow).not.toHaveBeenCalled()
  })

  it('desde un ANUNCIANTE (serving sin clusters): la tienda sale de su producto principal', async () => {
    const anunciante = { ...ref, clusterKey: '' }
    vi.mocked(getTienda).mockResolvedValueOnce(null)
    vi.mocked(getFilaServida).mockResolvedValueOnce({ niche: 'faja', page_id: '1', product_name: 'Faja', raw_data: {} } as never)
    vi.mocked(productoPrincipal).mockResolvedValueOnce(cluster as never)
    await completarAlCrear('u1', row, anunciante)
    expect(productoPrincipal).toHaveBeenCalledWith('faja', '1', 'Faja')
    // La clave es la del anunciante: así el worker encuentra la ficha.
    expect(pedirTienda).toHaveBeenCalledWith(anunciante, cluster)
  })

  it('un anunciante sin productos se pide sin URL (el worker lo marca "sin datos")', async () => {
    vi.mocked(getTienda).mockResolvedValueOnce(null)
    vi.mocked(getFilaServida).mockResolvedValueOnce({ niche: 'faja', page_id: '1', product_name: null, raw_data: { title: 'T', body: 'B' } } as never)
    vi.mocked(productoPrincipal).mockResolvedValueOnce(null)
    await completarAlCrear('u1', row, { ...ref, clusterKey: '' })
    expect(vi.mocked(pedirTienda).mock.calls[0][1]).toEqual({ url: null, product_name: null, titulo: 'T', cuerpo: 'B' })
  })

  it('si la base falla, la ficha se crea igual', async () => {
    vi.mocked(getTienda).mockRejectedValueOnce(new Error('caída'))
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await completarAlCrear('u1', row, ref)).toBe(row)
    err.mockRestore()
  })
})
