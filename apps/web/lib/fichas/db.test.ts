import { describe, expect, it } from 'vitest'
import { fichaInputSchema, fichaPatchSchema, toFicha } from './db'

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
