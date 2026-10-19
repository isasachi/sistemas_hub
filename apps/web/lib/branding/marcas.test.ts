import { describe, expect, it } from 'vitest'
import { aMarca, direccionDe, VENCE_MS } from './marcas'
import type { MarcaRow } from './marcas-db'
import { briefDeMarca, promptEtiqueta, promptLogo, promptMockup } from './prompts-marca'
import type { BrandSystem } from './brand-system'

const sistema: BrandSystem = {
  palette: [
    { hex: '#f3ead9', name: 'Arena', role: 'primary' },
    { hex: '#12403f', name: 'Verde hondo', role: 'background' },
    { hex: '#e9a23b', name: 'Ámbar', role: 'accent' },
    { hex: '#0b2b2a', name: 'Pino', role: 'neutral' },
  ],
  polarity: 'dark',
  font_family: 'Nunito',
  font_accent: null,
  halo: 'none',
  particles: 'none',
  style: 'editorial_clean',
}

const fila = (o: Partial<MarcaRow> = {}): MarcaRow => ({
  id: 'm1', user_id: 'u1', created_at: '2026-10-19T10:00:00Z', actualizada_en: '2026-10-19T10:00:00Z',
  ficha_id: 'f1', brand_name: 'Erguía', vibras: ['Sereno'], estilos: ['minimalista'], concepto: null, brand_system: null,
  direccion_error: null, logos: [], logo_elegido: null, piezas: {}, en_curso: null,
  mockup_url: null, logo_url: null, label_url: null, container_url: null, ...o,
})

describe('direccionDe', () => {
  it('traduce los roles al contrato de la vista, con el fondo primero y hex en mayúscula', () => {
    const d = direccionDe(sistema, 'Alivio sereno. Acompaña.')!
    expect(d.paleta.map((c) => c.rol)).toEqual(['fondo', 'texto', 'acento', 'apoyo'])
    expect(d.paleta[0]).toEqual({ hex: '#12403F', nombre: 'Verde hondo', rol: 'fondo' })
    // Sin segunda tipografía, el texto usa la de titulares.
    expect(d.tipografia).toEqual({ titulares: 'Nunito', texto: 'Nunito' })
  })
  it('sin sistema o sin concepto todavía no hay dirección', () => {
    expect(direccionDe(null, 'x')).toBeNull()
    expect(direccionDe(sistema, null)).toBeNull()
  })
})

describe('aMarca', () => {
  it('piezas sin iniciar por defecto, logos con su imagen', () => {
    const m = aMarca(fila({ logos: [{ id: 'l1', url: 'https://x/l1.png', ronda: 0, modelo: 'gpt' }] }), 3)
    expect(m.etiqueta).toEqual({ estado: 'sin_iniciar', imagenUrl: null, logoId: null })
    expect(m.logos).toEqual([{ id: 'l1', imagenUrl: 'https://x/l1.png', muestra: null }])
    expect(m.creditos).toBe(3)
  })
  it('un trabajo colgado se da por muerto: la vista deja de esperar y la pieza queda en error', () => {
    const desde = new Date(Date.parse('2026-10-19T10:00:00Z')).toISOString()
    const row = fila({
      en_curso: { etapa: 'piezas', runId: 'r', hecho: 1, total: 2, desde },
      piezas: { mockup: { estado: 'generando', imagenUrl: null, logoId: 'l1' } },
    })
    const vivo = aMarca(row, 0, Date.parse(desde) + 60_000)
    expect(vivo.enCurso).toEqual({ etapa: 'piezas', jobId: 'r', hecho: 1, total: 2 })
    const muerto = aMarca(row, 0, Date.parse(desde) + VENCE_MS + 1)
    expect(muerto.enCurso).toBeNull()
    expect(muerto.mockup.estado).toBe('error')
  })
})

describe('prompts de la herramienta nueva', () => {
  it('las piezas usan el logo ELEGIDO sin dejar la orden vieja de "mismo logo" (gana la primera)', () => {
    const e = promptEtiqueta('Erguía')
    expect(e).not.toContain('same brand lockup')
    expect(e).toContain('SECOND attached image')
    const m = promptMockup('Erguía', false)
    expect(m).not.toContain('same logo, same letterforms')
    expect(m).toContain('SECOND attached image')
    expect(m).not.toContain('THIRD')
    expect(promptMockup('Erguía', true)).toContain('THIRD attached image is a photo of the real product')
  })
  it('la opción 1 es el logo del board; las demás, otro lockup con el nombre exacto', () => {
    expect(promptLogo('Erguía', 0)).toContain('Output ONLY the primary logo')
    const alt = promptLogo('Erguía', 2)
    expect(alt).toContain('Spell the brand name exactly "Erguía"')
    expect(alt).not.toBe(promptLogo('Erguía', 3))
  })
  it('el brief del board sale de la ficha, corto', () => {
    const b = briefDeMarca({ nombre: 'Corrector de postura', problema: 'Dolor de espalda por trabajar sentado', publico: 'Oficinistas' }, { nombre: ' Erguía ', vibras: ['Sereno'], estilos: ['minimalista'] })
    expect(b.brandName).toBe('Erguía')
    expect(b.productDescription).toBe('Corrector de postura — Dolor de espalda por trabajar sentado')
    expect(b.feel).toEqual(['Sereno', 'minimal'])
  })
})
