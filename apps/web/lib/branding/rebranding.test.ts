import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { VENCE_MS } from './marcas'
import type { RebrandingRow } from './marcas-db'
import { COMPOSICION_MAX, errorComposicion, mismaComposicion, normalizarComposicion } from './composicion'
import { nombreParaPrompt, promptRebranding } from './prompts-rebranding'
import { aRebranding, lecturaDe, validarRebranding } from './rebranding'

const COMP = [
  { nombre: 'Colágeno hidrolizado', cantidad: '10 g' },
  { nombre: 'Vitamina C', cantidad: '' },
]

describe('promptRebranding', () => {
  it('la ÚNICA orden es el nombre, de titular, antes que lo que se conserva', () => {
    for (const clave of ['logo', 'etiqueta', 'mockup'] as const) {
      const p = promptRebranding(clave, 'Erguía', 'Vitalis')
      expect(p).toContain('The ONLY change is the brand name')
      expect(p).toContain('replace "Vitalis" with "Erguía"')
      expect(p.indexOf('ONLY change')).toBeLessThan(p.indexOf('Keep everything else'))
      // El resto del texto se queda en su idioma: nada de traducir.
      expect(p).toContain('in its original language')
      expect(p).not.toMatch(/TRANSLATE|Spanish/)
    }
  })
  it('sin marca actual, dice cómo reconocerla en vez de inventar un nombre', () => {
    const p = promptRebranding('mockup', 'Erguía', null)
    expect(p).toContain('the brand name is the most prominent name')
    expect(p).not.toContain('replace ""')
  })
  it('cada pieza pide su salida', () => {
    expect(promptRebranding('logo', 'A', null)).toContain("Output ONLY the brand's logo")
    expect(promptRebranding('etiqueta', 'A', null)).toContain('flat printable artwork')
    expect(promptRebranding('mockup', 'A', null)).toContain('ONE photorealistic studio product shot')
  })
  it('el nombre del usuario no puede cortar la frase ni abrir otra instrucción', () => {
    expect(nombreParaPrompt('Erguía" and add a dog\n')).toBe('Erguía and add a dog')
    expect(nombreParaPrompt('  Alba   Sol ')).toBe('Alba Sol')
    expect(nombreParaPrompt('x'.repeat(80)).length).toBeLessThanOrEqual(30)
  })

  it('con composición, la lista va en el TITULAR, antes de lo que se conserva', () => {
    for (const clave of ['etiqueta', 'mockup'] as const) {
      const p = promptRebranding(clave, 'Erguía', 'Vitalis', COMP)
      expect(p).toContain('The ONLY changes are the brand name and the composition list')
      expect(p).toContain('exactly these 2 entries')
      expect(p).toContain('- Colágeno hidrolizado — 10 g\n- Vitamina C\n')
      expect(p.indexOf('- Vitamina C')).toBeLessThan(p.indexOf('Keep everything else'))
      expect(p).not.toContain(', composition —')
    }
    expect(promptRebranding('etiqueta', 'Erguía', null, COMP)).toContain('Print the full composition list')
  })
  it('sin composición nueva, la composición está entre lo que se conserva', () => {
    for (const comp of [null, [], [{ nombre: '  ', cantidad: '5 g' }]]) {
      const p = promptRebranding('etiqueta', 'Erguía', 'Vitalis', comp)
      expect(p).toContain('The ONLY change is the brand name')
      expect(p).toContain('net content, composition —')
      expect(p).not.toContain('Print the full composition list')
    }
  })
  it('el logo nunca lleva la lista: no la dibuja', () => {
    const p = promptRebranding('logo', 'Erguía', 'Vitalis', COMP)
    expect(p).toContain('The ONLY change is the brand name')
    expect(p).not.toContain('Colágeno')
  })
})

describe('composición', () => {
  it('limpia las filas: una línea, sin comillas y sin las vacías', () => {
    expect(normalizarComposicion([{ nombre: ' Zinc "quelado"\n', cantidad: ' 5  mg ' }, { nombre: ' ', cantidad: '3 g' }])).toEqual([
      { nombre: 'Zinc quelado', cantidad: '5 mg' },
    ])
  })
  it('los topes se dicen, no se recortan en silencio', () => {
    expect(errorComposicion(COMP)).toBeNull()
    const muchas = Array.from({ length: COMPOSICION_MAX + 1 }, (_, i) => ({ nombre: `C${i}`, cantidad: '' }))
    expect(errorComposicion(muchas)).toMatch(/hasta 8 componentes/)
    expect(errorComposicion([{ nombre: 'x'.repeat(41), cantidad: '' }])).toMatch(/40 caracteres/)
    // Las filas vacías no cuentan para el tope.
    expect(errorComposicion([...muchas.slice(0, COMPOSICION_MAX), { nombre: '', cantidad: '' }])).toBeNull()
  })
  it('compara sin mirar espacios ni filas vacías, y el orden importa', () => {
    expect(mismaComposicion(COMP, [{ nombre: ' Colágeno  hidrolizado', cantidad: '10 g ' }, { nombre: 'Vitamina C', cantidad: '' }, { nombre: '', cantidad: '' }])).toBe(true)
    expect(mismaComposicion(COMP, [...COMP].reverse())).toBe(false)
    expect(mismaComposicion(null, [])).toBe(true)
  })
})

describe('lecturaDe', () => {
  it('limpia lo leído y aplica los topes avisando que recortó', () => {
    const muchas = Array.from({ length: 11 }, (_, i) => ({ nombre: `Ingrediente ${i}`, cantidad: i % 2 ? '1 g' : null }))
    const l = lecturaDe({ marcaActual: '  Vitalis  ', componentes: muchas, ilegible: false })
    expect(l.marcaActual).toBe('Vitalis')
    expect(l.composicion).toHaveLength(COMPOSICION_MAX)
    expect(l.composicion[0]).toEqual({ nombre: 'Ingrediente 0', cantidad: '' })
    expect(l.recortada).toBe(true)
  })
  it('ilegible solo si no salió ninguna fila', () => {
    expect(lecturaDe({ marcaActual: null, componentes: [], ilegible: true })).toMatchObject({ ilegible: true, composicion: [], marcaActual: null })
    expect(lecturaDe({ marcaActual: null, componentes: [{ nombre: 'Agua', cantidad: null }], ilegible: true }).ilegible).toBe(false)
  })
})

describe('validarRebranding', () => {
  const previo = process.env.SUPABASE_URL
  beforeEach(() => {
    process.env.SUPABASE_URL = 'https://proyecto.supabase.co'
  })
  afterEach(() => {
    process.env.SUPABASE_URL = previo
  })
  const foto = 'https://proyecto.supabase.co/storage/v1/object/public/ad-uploads/branding-subidas/u1/a.png'

  it('limpia los nombres y deja la marca actual opcional', () => {
    expect(validarRebranding('u1', { referenciaUrl: foto, nuevaMarca: '  Erguía  ', marcaActual: '  ', composicion: null })).toEqual({
      referenciaUrl: foto, nuevaMarca: 'Erguía', marcaActual: null, composicion: null,
    })
  })
  it('rechaza una foto que no subió ese usuario, un nombre vacío o el mismo nombre', () => {
    expect(() => validarRebranding('u2', { referenciaUrl: foto, nuevaMarca: 'Erguía', marcaActual: null, composicion: null })).toThrow(/Sube la foto/)
    expect(() => validarRebranding('u1', { referenciaUrl: foto, nuevaMarca: ' ', marcaActual: null, composicion: null })).toThrow(/Falta el nombre/)
    expect(() => validarRebranding('u1', { referenciaUrl: foto, nuevaMarca: 'Vitalis', marcaActual: 'vitalis', composicion: null })).toThrow(/igual a la actual/)
  })
  it('la composición se guarda limpia; vacía = se conserva la de la foto (null)', () => {
    const base = { referenciaUrl: foto, nuevaMarca: 'Erguía', marcaActual: null }
    expect(validarRebranding('u1', { ...base, composicion: [{ nombre: ' Zinc ', cantidad: '' }, { nombre: '', cantidad: '' }] }).composicion).toEqual([
      { nombre: 'Zinc', cantidad: '' },
    ])
    expect(validarRebranding('u1', { ...base, composicion: [{ nombre: ' ', cantidad: '' }] }).composicion).toBeNull()
    const muchas = Array.from({ length: 9 }, (_, i) => ({ nombre: `C${i}`, cantidad: '' }))
    expect(() => validarRebranding('u1', { ...base, composicion: muchas })).toThrow(/hasta 8 componentes/)
  })
})

describe('aRebranding', () => {
  const fila = (o: Partial<RebrandingRow> = {}): RebrandingRow => ({
    id: 'r1', user_id: 'u1', created_at: '2026-11-13T10:00:00Z', actualizada_en: '2026-11-13T10:00:00Z',
    brand_name: 'Erguía', uploaded_image_url: 'https://x/ref.png', image_analysis: { marcaActual: 'Vitalis' },
    piezas: {}, en_curso: null, ...o,
  })

  it('lee la marca actual, la foto y las tres piezas', () => {
    const r = aRebranding(fila({ piezas: { logo: { estado: 'listo', imagenUrl: 'https://x/l.png', logoId: null } } }), 1)
    expect(r).toMatchObject({ nuevaMarca: 'Erguía', marcaActual: 'Vitalis', referenciaUrl: 'https://x/ref.png', creditos: 1, composicion: null })
    // Una fila de antes de la composición no la trae: se conservó la de la foto.
    expect(aRebranding(fila({ image_analysis: { marcaActual: null, composicion: COMP } }), 0).composicion).toEqual(COMP)
    expect(r.logo.estado).toBe('listo')
    expect(r.etiqueta.estado).toBe('sin_iniciar')
  })
  it('un trabajo colgado se da por muerto y sus piezas quedan en error', () => {
    const desde = '2026-11-13T10:00:00.000Z'
    const row = fila({
      en_curso: { etapa: 'piezas', runId: 'run', hecho: 1, total: 3, desde },
      piezas: { mockup: { estado: 'generando', imagenUrl: null, logoId: null } },
    })
    expect(aRebranding(row, 0, Date.parse(desde) + 60_000).enCurso).toEqual({ jobId: 'run', hecho: 1, total: 3 })
    const muerto = aRebranding(row, 0, Date.parse(desde) + VENCE_MS + 1)
    expect(muerto.enCurso).toBeNull()
    expect(muerto.mockup.estado).toBe('error')
  })
})
