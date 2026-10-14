import { describe, expect, it } from 'vitest'
import { parseProductoId, type GuardadoRow } from '@ph/shared'
import { guardadoId, toGuardado } from './guardados'

const row = (over: Partial<GuardadoRow> = {}): GuardadoRow => ({
  user_id: 'u1',
  page_id: '123',
  cluster_key: 'luma.co/cepillo',
  niche: 'cabello',
  country: 'CO',
  nombre: 'Cepillo alisador de vapor',
  anunciante: 'Luma Hair',
  anuncios_al_guardar: 38,
  proporcion: 0.86,
  anuncios_actuales: 44,
  activo: true,
  revisado_en: null,
  ficha_id: null,
  guardado_en: '2026-10-12T10:00:00Z',
  ...over,
})

describe('parseProductoId', () => {
  it('lee el id de anunciante y el de producto', () => {
    expect(parseProductoId('acne:123')).toEqual({ niche: 'acne', pageId: '123', clusterKey: '' })
    expect(parseProductoId('acne:123:tienda.com/serum')).toEqual({ niche: 'acne', pageId: '123', clusterKey: 'tienda.com/serum' })
  })

  it('la clave de producto puede traer ":" (es un título si el destino es un chat)', () => {
    expect(parseProductoId('acne:123:Oferta: 2x1')?.clusterKey).toBe('Oferta: 2x1')
  })

  it('basura → null', () => {
    expect(parseProductoId('')).toBeNull()
    expect(parseProductoId('acne')).toBeNull()
    expect(parseProductoId(':123')).toBeNull()
  })

  it('ida y vuelta con guardadoId', () => {
    for (const r of [row(), row({ cluster_key: '' })]) {
      const ref = parseProductoId(guardadoId(r))!
      expect([ref.pageId, ref.clusterKey]).toEqual([r.page_id, r.cluster_key])
    }
  })
})

describe('toGuardado', () => {
  it('subió: número actual y cuánto más que al guardar', () => {
    expect(toGuardado(row(), null).estado).toEqual({ kind: 'subio', anuncios: 44, delta: 6 })
  })

  it('bajó: delta positivo con kind "bajo"', () => {
    expect(toGuardado(row({ anuncios_actuales: 33 }), null).estado).toEqual({ kind: 'bajo', anuncios: 33, delta: 5 })
  })

  it('sin re-medir todavía: igual que al guardar (delta 0), no "sin dato"', () => {
    expect(toGuardado(row({ anuncios_actuales: null }), null).estado).toEqual({ kind: 'subio', anuncios: 38, delta: 0 })
  })

  it('dejó de pautarse', () => {
    expect(toGuardado(row({ activo: false, anuncios_actuales: 0 }), null).estado).toEqual({ kind: 'inactivo' })
  })

  it('ya es ficha gana a todo lo demás', () => {
    const g = toGuardado(row({ ficha_id: 'f1', activo: false }), 'Corrector de postura')
    expect(g.estado).toEqual({ kind: 'ficha', fichaNombre: 'Corrector de postura', fichaId: 'f1' })
  })

  it('una ficha borrada (sin nombre) no se anuncia como ficha', () => {
    expect(toGuardado(row({ ficha_id: 'f1' }), null).estado.kind).toBe('subio')
  })

  it('país fuera de la lista cerrada → null', () => {
    expect(toGuardado(row({ country: 'BR' }), null).pais).toBeNull()
  })
})
