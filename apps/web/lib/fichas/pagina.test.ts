import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  leerTienda: vi.fn(),
  traer: vi.fn(),
  structured: vi.fn(),
  uploadToStorage: vi.fn(),
}))
vi.mock('@ph/shared/tienda', () => ({ leerTienda: m.leerTienda, traer: m.traer }))
vi.mock('@/lib/ai-sdk', () => ({ structured: m.structured }))
vi.mock('@/lib/storage', () => ({ uploadToStorage: m.uploadToStorage }))

import { leerPagina, MENSAJE_SIN_PAGINA, PaginaError } from './pagina'

const LECTURA = {
  fuente: 'shopify' as const,
  nombre: 'Masajeador Cervical Eléctrico | Tienda Ejemplo',
  texto: 'Masajeador cervical eléctrico con calor. Alivia la tensión del cuello.',
  imagenes: ['https://tienda.test/a.jpg', 'https://tienda.test/b.jpg', 'https://tienda.test/icono.png'],
}

beforeEach(() => {
  vi.clearAllMocks()
  m.leerTienda.mockResolvedValue({ ok: true, lectura: LECTURA, url: 'https://tienda.test/products/masajeador' })
  m.traer.mockImplementation(async (url: string) =>
    url.includes('icono') ? { url, tipo: 'image/png', cuerpo: Buffer.alloc(500) } : { url, tipo: 'image/jpeg', cuerpo: Buffer.alloc(20_000) },
  )
  m.uploadToStorage.mockImplementation(async (carpeta: string, _b: Buffer, _t: string, nombre: string) => `https://x.supabase.co/storage/v1/object/public/ad-uploads/${carpeta}/${nombre}.jpg`)
  m.structured.mockResolvedValue({
    output: { nombre: 'Masajeador cervical eléctrico', problema: 'La tensión del cuello', beneficios: ['Alivia la tensión', 'Alivia la tensión', 'Calor suave'], publico: 'Personas que trabajan sentadas' },
    model: 'x',
  })
})

describe('leerPagina', () => {
  it('redacta, verifica y copia las fotos a la carpeta del usuario (sin miniaturas)', async () => {
    const p = await leerPagina('u1', '  https://tienda.test/products/masajeador ', 'Salud')
    expect(m.leerTienda).toHaveBeenCalledWith('https://tienda.test/products/masajeador')
    expect(p.nombre).toBe('Masajeador cervical eléctrico')
    expect(p.beneficios).toEqual(['Alivia la tensión', 'Calor suave'])
    expect(p.fotos).toHaveLength(2)
    expect(p.fotos.every((f) => f.origen === 'tienda' && f.url.includes('/fichas/u1/pagina-'))).toBe(true)
  })

  it('un nombre que no sale de la página se cae al de la página, limpio', async () => {
    m.structured.mockResolvedValueOnce({ output: { nombre: 'Almohada mágica premium', problema: 'p', beneficios: [], publico: 'q' }, model: 'x' })
    expect((await leerPagina('u1', 'https://tienda.test/p', null)).nombre).toBe('Masajeador Cervical Eléctrico')
  })

  it('si la redacción falla, igual devuelve el nombre y las fotos', async () => {
    m.structured.mockRejectedValueOnce(new Error('timeout'))
    const p = await leerPagina('u1', 'https://tienda.test/p', null)
    expect(p).toMatchObject({ nombre: 'Masajeador Cervical Eléctrico', problema: null, beneficios: [], publico: null })
    expect(p.fotos).toHaveLength(2)
  })

  it('una página que no se puede leer se dice en palabras del usuario', async () => {
    m.leerTienda.mockResolvedValueOnce({ ok: false, motivo: 'whatsapp' })
    await expect(leerPagina('u1', 'https://wa.me/51999', null)).rejects.toThrow(MENSAJE_SIN_PAGINA.whatsapp)
    m.leerTienda.mockResolvedValueOnce({ ok: false, motivo: 'inaccesible' })
    await expect(leerPagina('u1', 'https://tienda.test/p', null)).rejects.toBeInstanceOf(PaginaError)
  })
})
