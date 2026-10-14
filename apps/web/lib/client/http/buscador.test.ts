import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RawProductEntry } from '@ph/shared'
import { createHttpBuscador, paginar, rangosDelPlan, toProducto } from './buscador'

const entry = (over: Partial<RawProductEntry> = {}): RawProductEntry => ({
  id: 'acne:123:tienda.com/serum',
  advertiser: 'Dermaluz',
  productName: 'Sérum de vitamina C',
  title: 'OFERTA 2x1',
  body: 'Ilumina en 7 días.',
  country: 'MX',
  adCount: 37,
  adsUrl: 'https://www.facebook.com/ads/library/?view_all_page_id=123',
  verificado: false,
  share: 0.15,
  senal: 'ninguna',
  diasCorriendo: 84,
  ...over,
})

describe('toProducto', () => {
  it('sin veredicto NO hay cuadro de monoproducto, aunque haya share', () => {
    // Sirviendo clusters, un 15 % es "este producto es el 15 % de la pauta":
    // pintarlo como "Monoproducto 15 %" diría lo contrario de lo que es.
    expect(toProducto(entry()).monoproducto).toBeNull()
  })

  it('con veredicto: share en % y la señal "ninguna" no se muestra', () => {
    expect(toProducto(entry({ verificado: true, share: 0.86 })).monoproducto).toEqual({ share: 86, senal: null })
    expect(toProducto(entry({ verificado: true, share: 0.86, senal: 'path' })).monoproducto?.senal).toBe('path')
  })

  it('el nombre cae a título y después al anunciante', () => {
    expect(toProducto(entry({ productName: null })).nombre).toBe('OFERTA 2x1')
    expect(toProducto(entry({ productName: null, title: null })).nombre).toBe('Dermaluz')
  })

  it('un país fuera de la lista cerrada queda en null; guardado por defecto false', () => {
    const p = toProducto(entry({ country: 'BR' }))
    expect(p.pais).toBeNull()
    expect(p.guardado).toBe(false)
    expect(toProducto(entry({ guardado: true })).guardado).toBe(true)
  })
})

describe('rangosDelPlan', () => {
  it('Scale (2) bloquea 100+ y ofrece el primer plan que lo desbloquea', () => {
    const r = rangosDelPlan(2)
    expect(r.map((x) => x.bloqueado)).toEqual([false, false, true])
    expect(r[2].upsell?.plan).toBe('Legacy Empire')
    expect(r[2].upsell?.precio).toBe('$89.90 al mes')
  })

  it('Start (1) bloquea 50-100 con oferta de Scale', () => {
    const r = rangosDelPlan(1)
    expect(r[1].upsell?.plan).toBe('Legacy Scale')
  })

  it('Empire (3) no bloquea nada', () => {
    expect(rangosDelPlan(3).every((x) => !x.bloqueado)).toBe(true)
  })
})

describe('paginar', () => {
  const items = [5, 47, 12, 33, 41, 8, 22, 19, 36, 28, 31, 44].map((n, i) =>
    toProducto(entry({ id: `n:${i}`, adCount: n })))

  it('ordena por anuncios (decisión 2026-10-14) y corta de a 10', () => {
    const p1 = paginar(items, 1)
    expect(p1.items.map((p) => p.anunciosActivos)).toEqual([47, 44, 41, 36, 33, 31, 28, 22, 19, 12])
    expect(p1).toMatchObject({ total: 12, page: 1, pages: 2 })
    expect(paginar(items, 2).items.map((p) => p.anunciosActivos)).toEqual([8, 5])
  })

  it('una página fuera de rango se acota', () => {
    expect(paginar(items, 9).page).toBe(2)
    expect(paginar([], 1)).toMatchObject({ total: 0, page: 1, pages: 1 })
  })
})

describe('createHttpBuscador', () => {
  afterEach(() => vi.unstubAllGlobals())

  const respuesta = (products: RawProductEntry[]) =>
    new Response(JSON.stringify({ niche: 'todos', status: 'ready', groups: [{ bucket: '0-50', label: '', products }], total: products.length }), { status: 200 })

  it('una consulta por combinación de filtros: cambiar de página NO vuelve a pedir', async () => {
    // El serving baraja en cada consulta; pedir la página 2 al servidor
    // devolvería otra vitrina y repetiría productos de la 1.
    const fetchMock = vi.fn(async () => respuesta(Array.from({ length: 20 }, (_, i) => entry({ id: `n:${i}`, adCount: 40 - i }))))
    vi.stubGlobal('fetch', fetchMock)
    const b = createHttpBuscador(2)
    const f = { bucket: '0-50' as const, categoria: null, pais: null, antiguedad: 0 as const, page: 1 }
    const p1 = await b.buscar(f)
    const p2 = await b.buscar({ ...f, page: 2 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(new Set([...p1.items, ...p2.items].map((p) => p.id)).size).toBe(20)

    await b.buscar({ ...f, pais: 'MX' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const body = JSON.parse((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body as string)
    expect(body).toEqual({ category: 'todos', bucket: '0-50', country: 'MX' })
  })

  it('un error de la ruta se lanza con el mensaje de la ruta', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'No pudimos completar la búsqueda. Vuelve a intentar en un momento.' }), { status: 500 })))
    const b = createHttpBuscador(2)
    await expect(b.buscar({ bucket: '0-50', categoria: null, pais: null, antiguedad: 0, page: 1 }))
      .rejects.toThrow('No pudimos completar la búsqueda')
  })

  it('un cuerpo vacío es un fallo, no una vitrina vacía', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 200 })))
    await expect(createHttpBuscador(2).guardados()).rejects.toThrow('vacía')
  })

  it('guardar marca la fila en la vitrina cacheada, aunque venga de otro nicho', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'POST' && String(_url).endsWith('/guardados')
        ? new Response(JSON.stringify({ ok: true }), { status: 200 })
        : respuesta([entry({ id: 'acne:123:tienda.com/serum' })]))
    vi.stubGlobal('fetch', fetchMock)
    const b = createHttpBuscador(2)
    const f = { bucket: '0-50' as const, categoria: null, pais: null, antiguedad: 0 as const, page: 1 }
    await b.buscar(f)
    await b.guardar('belleza:123:tienda.com/serum')
    expect((await b.buscar(f)).items[0].guardado).toBe(true)
  })
})
