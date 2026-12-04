import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ structured: vi.fn(), fetchAsBuffer: vi.fn(), isFlagged: vi.fn() }))
vi.mock('@/lib/ai-sdk', () => ({ structured: m.structured }))
vi.mock('@/lib/storage', () => ({ fetchAsBuffer: m.fetchAsBuffer }))
vi.mock('@/lib/branding/moderation', () => ({ isFlagged: m.isFlagged }))

import { esFotoDeFichaDe, redactarFicha, rellenoDe } from './redactar'

const previo = process.env.SUPABASE_URL
const FOTO = 'https://proyecto.supabase.co/storage/v1/object/public/ad-uploads/fichas/u1/abc.jpg?v=1'
const SALIDA = {
  esProducto: true,
  nombre: 'Faja lumbar ®',
  problema: 'El dolor de espalda baja',
  beneficios: ['Sostiene la espalda', 'Sostiene la espalda', 'Se ajusta rápido'],
  publico: 'Conductores',
}

beforeEach(() => {
  process.env.SUPABASE_URL = 'https://proyecto.supabase.co'
  vi.clearAllMocks()
  m.isFlagged.mockResolvedValue(false)
  m.fetchAsBuffer.mockResolvedValue({ buffer: Buffer.from('x'), mimeType: 'image/jpeg' })
  m.structured.mockResolvedValue({ output: SALIDA, model: 'x' })
})
afterEach(() => {
  process.env.SUPABASE_URL = previo
})

describe('redactarFicha', () => {
  it('con foto: la manda como imagen y vuelve como foto propia de la ficha', async () => {
    const r = await redactarFicha('u1', { fotoUrl: FOTO, descripcion: '  faja   para manejar ', nicho: 'Salud' })
    const content = m.structured.mock.calls[0][0].content
    expect(content[0]).toMatchObject({ type: 'image', mediaType: 'image/jpeg' })
    expect(content[1].text).toContain('Lo que dice el emprendedor de su producto: faja para manejar')
    expect(r).toMatchObject({ nombre: 'Faja lumbar', beneficios: ['Sostiene la espalda', 'Se ajusta rápido'], fotos: [{ url: FOTO, origen: 'subida' }] })
  })
  it('solo con descripción: sin imagen y sin fotos', async () => {
    const r = await redactarFicha('u1', { fotoUrl: null, descripcion: 'faja lumbar', nicho: null })
    expect(m.fetchAsBuffer).not.toHaveBeenCalled()
    expect(m.structured.mock.calls[0][0].content).toHaveLength(1)
    expect(r.fotos).toEqual([])
  })
  it('sin foto ni descripción, o con la foto de otro usuario, no llama al modelo', async () => {
    await expect(redactarFicha('u1', { fotoUrl: null, descripcion: '   ', nicho: null })).rejects.toThrow(/Sube una foto/)
    await expect(redactarFicha('u2', { fotoUrl: FOTO, descripcion: null, nicho: null })).rejects.toThrow(/no se subió desde el hub/)
    expect(m.structured).not.toHaveBeenCalled()
  })
  it('una descripción que modera mal se rechaza antes de redactar', async () => {
    m.isFlagged.mockResolvedValueOnce(true)
    await expect(redactarFicha('u1', { fotoUrl: null, descripcion: 'x', nicho: null })).rejects.toThrow(/no se puede usar/)
    expect(m.structured).not.toHaveBeenCalled()
  })
})

describe('rellenoDe', () => {
  it('si la foto no es un producto, lo dice en vez de inventar una ficha', () => {
    expect(() => rellenoDe({ ...SALIDA, esProducto: false }, FOTO)).toThrow(/no reconocimos un producto/)
  })
})

describe('esFotoDeFichaDe', () => {
  it('solo fotos de la carpeta de fichas de ese usuario en nuestro Storage', () => {
    expect(esFotoDeFichaDe(FOTO, 'u1')).toBe(true)
    expect(esFotoDeFichaDe(FOTO, 'u2')).toBe(false)
    expect(esFotoDeFichaDe('https://otro.com/storage/v1/object/public/ad-uploads/fichas/u1/a.jpg', 'u1')).toBe(false)
  })
})
