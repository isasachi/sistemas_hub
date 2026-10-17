import { describe, expect, it } from 'vitest'
import { conservaJuicio } from '@ph/shared'
import { juzgarAnunciante, juzgarCluster } from './scan-verify'

// Sin LLM, un `sin_verificar` nuevo no puede pisar lo que el modelo ya juzgó: si lo hiciera, cada
// re-escaneo quitaría sellos y devolvería a la vitrina lo descartado por estar fuera del nicho.

describe('conservaJuicio', () => {
  it('un monoproducto conserva el sello', () => {
    expect(conservaJuicio('sin_verificar', { status: 'monoproducto', verdict_note: 'crema para acné' })).toBe(true)
  })

  it('un descarte del MODELO no vuelve a la vitrina', () => {
    expect(conservaJuicio('sin_verificar', { status: 'descartado', verdict_note: 'fuera del nicho: está diseñado para filtrar agua' })).toBe(true)
    expect(conservaJuicio('sin_verificar', { status: 'descartado', verdict_note: 'no es producto físico (curso): enseña idiomas' })).toBe(true)
  })

  it('un descarte del CÓDIGO se vuelve a medir', () => {
    expect(conservaJuicio('sin_verificar', { status: 'descartado', verdict_note: 'no es monoproducto: 33% del dominante entre 5 productos' })).toBe(false)
    expect(conservaJuicio('sin_verificar', { status: 'descartado', verdict_note: 'evidencia insuficiente: 2 anuncios de 30 en la muestra' })).toBe(false)
  })

  it('lo que no tenía juicio se escribe, y un descarte nuevo siempre se escribe', () => {
    expect(conservaJuicio('sin_verificar', { status: 'pendiente', verdict_note: null })).toBe(false)
    expect(conservaJuicio('sin_verificar', null)).toBe(false)
    expect(conservaJuicio('descartado', { status: 'monoproducto', verdict_note: 'x' })).toBe(false)
  })

  it('las notas MECÁNICAS que reconoce son las que escribe scan-verify', async () => {
    // Si alguien cambia el texto de esas notas, esto tiene que fallar: si no, un descarte por
    // share pasaría a leerse como juicio y quedaría congelado para siempre.
    const m = { share: 0.2, distintos: 5, textos: [], dominante: null, muestra: 30 } as unknown as Parameters<typeof juzgarAnunciante>[3]
    const porShare = await juzgarAnunciante(null, 'acne', 'x', m)
    expect(conservaJuicio('sin_verificar', { status: porShare.status, verdict_note: porShare.nota })).toBe(false)
    const porMuestra = await juzgarCluster(null, 'acne', 'x', m, { publicable: false, n: 2 } as Parameters<typeof juzgarCluster>[4])
    expect(conservaJuicio('sin_verificar', { status: porMuestra.status, verdict_note: porMuestra.nota })).toBe(false)
  })
})
