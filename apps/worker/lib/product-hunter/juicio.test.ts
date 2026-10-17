import { describe, expect, it } from 'vitest'
import { conservaJuicio } from '@ph/shared'
import { juzgarAnunciante, juzgarCluster } from './scan-verify'
import { filtrar, PREFIJO_FILTRO, type ModeloVeredicto } from './veredicto-hibrido'

// Lo que no pasó por el LLM (un `sin_verificar`, o un descarte por FILTRO del híbrido) no puede pisar
// lo que el modelo ya juzgó: si lo hiciera, cada re-escaneo quitaría sellos y devolvería a la vitrina
// lo descartado por estar fuera del nicho.

const sv = { status: 'sin_verificar', verdict_note: 'medido sin verificación de nicho' }
const filtro = { status: 'descartado', verdict_note: `${PREFIJO_FILTRO} fuera del nicho (vecinos -0.120)` }

describe('conservaJuicio', () => {
  it('un monoproducto conserva el sello frente a un sin_verificar y frente a un filtro', () => {
    const mono = { status: 'monoproducto', verdict_note: 'crema para acné' }
    expect(conservaJuicio(sv, mono)).toBe(true)
    expect(conservaJuicio(filtro, mono)).toBe(true)
  })

  it('un descarte del MODELO no vuelve a la vitrina', () => {
    expect(conservaJuicio(sv, { status: 'descartado', verdict_note: 'fuera del nicho: está diseñado para filtrar agua' })).toBe(true)
    expect(conservaJuicio(sv, { status: 'descartado', verdict_note: 'no es producto físico (curso): enseña idiomas' })).toBe(true)
  })

  it('un descarte del CÓDIGO se vuelve a medir — incluido un filtro anterior', () => {
    expect(conservaJuicio(sv, { status: 'descartado', verdict_note: 'no es monoproducto: 33% del dominante entre 5 productos' })).toBe(false)
    expect(conservaJuicio(sv, { status: 'descartado', verdict_note: 'evidencia insuficiente: 2 anuncios de 30 en la muestra' })).toBe(false)
    expect(conservaJuicio(sv, filtro)).toBe(false)
  })

  it('lo que no tenía juicio se escribe, y un veredicto nuevo del modelo siempre se escribe', () => {
    expect(conservaJuicio(sv, { status: 'pendiente', verdict_note: null })).toBe(false)
    expect(conservaJuicio(sv, null)).toBe(false)
    expect(conservaJuicio({ status: 'descartado', verdict_note: 'fuera del nicho: x' }, { status: 'monoproducto', verdict_note: 'x' })).toBe(false)
    expect(conservaJuicio({ status: 'monoproducto', verdict_note: 'x' }, { status: 'descartado', verdict_note: 'fuera del nicho: y' })).toBe(false)
  })

  it('las notas MECÁNICAS que reconoce son las que escriben scan-verify y el filtro', async () => {
    // Si alguien cambia el texto de esas notas, esto tiene que fallar: si no, un descarte de código
    // pasaría a leerse como juicio y quedaría congelado para siempre.
    const m = { share: 0.2, distintos: 5, textos: [], dominante: null, muestra: 30 } as unknown as Parameters<typeof juzgarAnunciante>[3]
    const porShare = await juzgarAnunciante(null, 'acne', 'x', m)
    expect(conservaJuicio(sv, { status: porShare.status, verdict_note: porShare.nota })).toBe(false)
    const porMuestra = await juzgarCluster(null, 'acne', 'x', m, { publicable: false, n: 2 } as Parameters<typeof juzgarCluster>[4])
    expect(conservaJuicio(sv, { status: porMuestra.status, verdict_note: porMuestra.nota })).toBe(false)
    const modelo = { fisico: { umbral: 0.9 }, nicho: { umbral: -0.05 } } as ModeloVeredicto
    const nota = filtrar(modelo, 0.95, null)!
    expect(conservaJuicio(sv, { status: 'descartado', verdict_note: nota })).toBe(false)
  })
})
