import { describe, expect, it, vi } from 'vitest'
import { esUrlDeStorage, fichaInputSchema, fichaPatchSchema, tiendaDeFicha, toFicha } from './db'

const valida = {
  nombre: 'Corrector de postura',
  precio: 149,
  costo: 40,
  problema: 'El dolor de espalda al final del día',
  beneficios: ['Hombros alineados'],
  publico: 'Personas de 25 a 45',
  nicho: 'ortopedia',
  fotos: [],
  testimonios: [],
  confianza: { pagos: ['Yape'], entrega: '24/48 horas', envio: 'Envío gratis', garantia: '30 días' },
}

describe('fichaInputSchema', () => {
  it('acepta una ficha completa', () => {
    expect(fichaInputSchema.safeParse(valida).success).toBe(true)
  })

  it('exige nombre, con el mensaje que ve el usuario', () => {
    const r = fichaInputSchema.safeParse({ ...valida, nombre: '  ' })
    expect(r.success).toBe(false)
    expect(r.error?.issues[0]?.message).toBe('Ponle un nombre a la ficha.')
  })

  it('rechaza un nicho que no es una categoría', () => {
    expect(fichaInputSchema.safeParse({ ...valida, nicho: 'inventado' }).success).toBe(false)
    expect(fichaInputSchema.safeParse({ ...valida, nicho: null }).success).toBe(true)
  })

  it('el margen NO se escribe desde el editor (lo escribe la calculadora)', () => {
    const r = fichaPatchSchema.safeParse({ margen: 40, precio: 120 })
    expect(r.success).toBe(true)
    expect(r.data).toEqual({ precio: 120 })
  })
})

describe('toFicha', () => {
  it('normaliza los numeric que PostgREST devuelve como string', () => {
    const f = toFicha({
      id: 'f1', user_id: 'u1', nombre: 'X', precio: '149.00', costo: '40.00', margen: '17.10',
      problema: '', beneficios: [], publico: '', nicho: 'ortopedia', fotos: [], testimonios: [],
      confianza: { pagos: [], entrega: '', envio: '', garantia: '' }, created_at: '2026-10-14T00:00:00Z',
    })
    expect([f.precio, f.costo, f.margen]).toEqual([149, 40, 17.1])
  })

  it('confianza incompleta en la fila se completa con vacíos', () => {
    const f = toFicha({
      id: 'f1', user_id: 'u1', nombre: 'X', precio: 0, costo: 0, margen: null,
      problema: '', beneficios: [], publico: '', nicho: null, fotos: [], testimonios: [],
      confianza: { pagos: ['Yape'] } as never, created_at: '2026-10-14T00:00:00Z',
    })
    expect(f.confianza).toEqual({ pagos: ['Yape'], entrega: '', envio: '', garantia: '' })
  })
})

describe('fotos de la ficha', () => {
  const host = 'https://abc.supabase.co'
  const enStorage = `${host}/storage/v1/object/public/ad-uploads/fichas/u1/x.jpg?v=1`

  it('solo URLs de nuestro Storage (las herramientas las bajan del lado del servidor)', () => {
    vi.stubEnv('SUPABASE_URL', host)
    expect(esUrlDeStorage(enStorage)).toBe(true)
    expect(esUrlDeStorage('https://cdn.shopify.com/s/files/mopa.jpg')).toBe(false)
    expect(esUrlDeStorage('http://169.254.169.254/storage/v1/object/public/x')).toBe(false)
    expect(esUrlDeStorage(`${host}/rest/v1/fichas`)).toBe(false)
    const r = fichaInputSchema.safeParse({ ...valida, fotos: [{ url: 'https://otro.com/a.jpg', origen: 'subida' }] })
    expect(r.success).toBe(false)
    expect(r.error?.issues[0]?.message).toBe('Esa foto no se subió desde el hub. Vuelve a subirla.')
    expect(fichaInputSchema.safeParse({ ...valida, fotos: [{ url: enStorage, origen: 'tienda' }] }).success).toBe(true)
    vi.unstubAllEnvs()
  })

  it('el patch acepta `confirmar` solo con campos sugeribles', () => {
    expect(fichaPatchSchema.safeParse({ confirmar: ['nombre', 'publico'] }).success).toBe(true)
    expect(fichaPatchSchema.safeParse({ confirmar: ['precio'] }).success).toBe(false)
  })
})

describe('toFicha: sugeridos y tienda', () => {
  const base = {
    id: 'f1', user_id: 'u1', nombre: 'X', precio: 0, costo: 0, margen: null,
    problema: '', beneficios: [], publico: '', nicho: null, testimonios: [],
    confianza: { pagos: [], entrega: '', envio: '', garantia: '' }, created_at: '2026-10-14T00:00:00Z',
  }

  it('lee fotos viejas y nuevas, y filtra sugeridos desconocidos', () => {
    const f = toFicha({ ...base, fotos: ['https://s/a.jpg'], sugeridos: ['nombre', 'precio'] })
    expect(f.fotos).toEqual([{ url: 'https://s/a.jpg', origen: 'subida' }])
    expect(f.sugeridos).toEqual(['nombre'])
    expect(f.tienda).toBeNull()
  })

  it('el estado de la tienda, como lo ve la UI', () => {
    expect(tiendaDeFicha('pendiente')).toBe('leyendo')
    expect(tiendaDeFicha('procesando')).toBe('leyendo')
    expect(tiendaDeFicha('listo')).toBe('lista')
    expect(tiendaDeFicha('sin_datos')).toBe('sin_datos')
    expect(tiendaDeFicha('error')).toBe('sin_datos')
    expect(toFicha({ ...base, fotos: [] }, 'listo').tienda).toBe('lista')
  })
})
