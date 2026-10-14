import { describe, expect, it } from 'vitest'
import { referenciaPrecio, referenciaRenta } from './referencia'
import { entradaDe, margenDeFicha, resumenHistorial, tituloAlGuardar, tituloPara } from './historial'
import type { StoredInputs } from './stored'

const leads = { ...referenciaRenta('leads'), kind: 'rentabilidad' as const }
const mensajes = { ...referenciaRenta('mensajes'), kind: 'rentabilidad' as const }
const precio = { ...referenciaPrecio(), kind: 'precio' as const }
// Las sesiones anteriores a `stored.ts` no traen `kind`: son rentabilidad.
const legado = referenciaRenta('leads') as StoredInputs

describe('títulos', () => {
  it('por tipo de hoja', () => {
    expect(tituloPara(leads)).toBe('Rentabilidad · por leads')
    expect(tituloPara(mensajes)).toBe('Rentabilidad · por mensajes')
    expect(tituloPara(precio)).toBe('Precio · costeo por unidad')
    expect(tituloPara(legado)).toBe('Rentabilidad · por leads')
  })

  it('al re-guardar sigue al embudo, pero respeta un título propio', () => {
    expect(tituloAlGuardar('Rentabilidad · por leads', mensajes)).toBe('Rentabilidad · por mensajes')
    expect(tituloAlGuardar('Rentabilidad · por leads (copia)', mensajes)).toBe('Rentabilidad · por leads (copia)')
    expect(tituloAlGuardar(null, precio)).toBe('Precio · costeo por unidad')
  })
})

describe('margen de la ficha', () => {
  it('es el margen neto del modelo, en %, con un decimal (17.1 % con la hoja del maestro)', () => {
    expect(margenDeFicha(leads)).toBe(17.1)
    expect(margenDeFicha(legado)).toBe(17.1)
  })

  it('un costeo de precio no toca el margen', () => {
    expect(margenDeFicha(precio)).toBeNull()
  })
})

describe('entrada del historial', () => {
  const fila = (inputs: StoredInputs) => ({ id: 'a1', fichaId: null, titulo: tituloPara(inputs), inputs, guardadoEn: '2026-10-14T10:00:00Z' })

  it('rentabilidad: profit y margen del modelo', () => {
    const e = entradaDe(fila(leads))
    expect(e.detalle).toBe('Profit neto S/ 22,091.60 · margen 17.1 %')
    expect(e.estado).toEqual({ tone: 'success', texto: 'Guardado' })
    expect(e.fichaId).toBe('')
  })

  it('con pérdida lo dice', () => {
    const perdida = structuredClone(leads)
    perdida.embudoLeads!.conversionRate = 0.009
    perdida.embudoLeads!.cpm = 16
    expect(entradaDe(fila(perdida)).estado).toEqual({ tone: 'warning', texto: 'Da pérdida con esos números' })
  })

  it('precio: sugerido y mínimo', () => {
    expect(entradaDe(fila(precio)).detalle).toMatch(/^Precio sugerido S\/ 141\.54 · mínimo S\/ /)
  })

  it('una sesión legada (sin kind) se lee como rentabilidad', () => {
    expect(entradaDe(fila(legado)).detalle).toContain('Profit neto')
  })
})

it('resumen del pie', () => {
  expect(resumenHistorial(0)).toBe('Todavía no guardas análisis para esta ficha.')
  expect(resumenHistorial(1)).toMatch(/^1 análisis guardado para/)
  expect(resumenHistorial(4)).toMatch(/^4 análisis guardados para/)
})
