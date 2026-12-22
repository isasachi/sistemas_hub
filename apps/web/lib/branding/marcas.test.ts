import { describe, expect, it } from 'vitest'
import { aMarca, direccionDe, referenciaDe, VENCE_MS } from './marcas'
import type { MarcaRow } from './marcas-db'
import { briefDeMarca, caracterDeBrief, promptEtiqueta, promptIdentidad, promptLogo, promptMockup } from './prompts-marca'
import type { BrandSystem } from './brand-system'
import type { ReferenciaVisual } from './referencias-ficha'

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
    const m = promptMockup('Erguía', null)
    expect(m).not.toContain('same logo, same letterforms')
    expect(m).toContain('SECOND attached image')
    expect(m).not.toContain('THIRD')
    expect(promptMockup('Erguía', 'producto')).toContain('THIRD attached image is a photo of the real product')
  })
  it('con el envase del usuario, la orden de qué objeto mostrar se REEMPLAZA en su lugar', () => {
    const m = promptMockup('Erguía', 'envase')
    // Toma solo el formato y descarta lo impreso: puede ser genérico o de otra marca.
    expect(m).toContain('in the container shown in the THIRD')
    expect(m).toContain('take ONLY the container format')
    expect(m).toContain('may belong to another brand')
    expect(m).toMatch(/ignore everything printed/)
    // Las órdenes del prompt base que la contradirían ya no están (dos órdenes opuestas: gana la primera).
    expect(m).not.toContain('never invent a container for it')
    expect(m).not.toContain('product ITSELF')
    // Y no se le suma la del modo "foto del producto" al final.
    expect(m).not.toContain('photo of the real product')
    // La orden va donde el prompt base dice qué mostrar, no al final.
    expect(m.indexOf('THIRD')).toBeLessThan(m.indexOf('Single product, centred'))
  })
  it('el mockup guarda de dónde salió su forma', () => {
    expect(referenciaDe({ url: 'https://x/e.png', origen: 'envase' })).toEqual({ referenciaUrl: 'https://x/e.png', referenciaTipo: 'envase' })
    expect(referenciaDe({ url: 'https://x/f.png', origen: 'tienda' })).toEqual({ referenciaUrl: 'https://x/f.png', referenciaTipo: 'producto' })
    expect(referenciaDe(null)).toEqual({ referenciaUrl: null, referenciaTipo: null })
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

describe('referencias visuales de la ficha y adaptación a vibra/estilo', () => {
  const fichaIndi = {
    nombre: 'Dispositivo capilar luz roja',
    problema: 'La caída y el adelgazamiento del cabello',
    publico: 'Mujeres de 25 a 45 años',
  }

  const refSinBranding: ReferenciaVisual = {
    version: 1,
    urlsAnalizadas: ['https://cdn/1.jpg', 'https://cdn/4.jpg'],
    fotoMarcaUrl: 'https://cdn/1.jpg',
    fotoProductoUrl: 'https://cdn/4.jpg',
    marcaReferencia: 'ISYRA.',
    productoFisico: 'handheld red-light scalp massager device with 4 metal prongs and amber reservoir',
    tieneLogoReferencia: true,
    logoReferencia: 'clean wide sans-serif uppercase wordmark with trailing period',
    tienePackagingReferencia: true,
    packagingReferencia: 'minimal two-tone rectangular box with blush header band',
    brandingEnProducto: 'ninguno',
    superficieProducto: 'smooth matte cream body with functional numeric scale 1-6',
    paletaReferencia: ['warm cream', 'blush beige', 'amber'],
    esteticaReferencia: 'soft minimal clinical',
  }

  const refSoloLogo: ReferenciaVisual = { ...refSinBranding, brandingEnProducto: 'solo_logo' }
  const refEtiqueta: ReferenciaVisual = {
    ...refSinBranding,
    fotoProductoUrl: 'https://cdn/1.jpg',
    brandingEnProducto: 'etiqueta_completa',
  }

  it('caracterDeBrief combina vibra y estilo en inglés', () => {
    expect(caracterDeBrief({ vibras: [], estilos: [] })).toBe('')
    expect(caracterDeBrief({ vibras: ['Potente'], estilos: ['geometrico'] })).toBe('bold, geometric')
  })

  it('promptIdentidad sin referencia mantiene el comportamiento original', () => {
    const p = promptIdentidad(fichaIndi, { nombre: 'INDI', vibras: [], estilos: [] })
    expect(p.startsWith('Create a complete visual identity for the brand below.')).toBe(true)
    expect(p).not.toContain('reference photo')
  })

  it('promptIdentidad con referencia y SIN vibra/estilo adapta directo desde la referencia', () => {
    const p = promptIdentidad(fichaIndi, { nombre: 'INDI', vibras: [], estilos: [] }, refSinBranding)
    expect(p).toContain('adapting it directly from')
    expect(p).toContain('FIRST attached reference photo')
    expect(p).toContain('SECOND attached reference photo')
    expect(p).toContain('**Colors:** warm cream, blush beige, amber')
    expect(p).toContain('**Brand feel:** soft minimal clinical')
    expect(p).toContain('NEVER copy the reference brand name "ISYRA."')
    expect(p).toContain('handheld red-light scalp massager device')
    expect(p).toContain('carries NO logo, NO brand name, NO text and NO marketing icons')
  })

  it('promptIdentidad con referencia y CON vibra/estilo transforma la referencia sin forzar paleta vieja y exige recolorear el producto', () => {
    const p = promptIdentidad(fichaIndi, { nombre: 'INDI', vibras: ['Potente'], estilos: ['geometrico'] }, refSinBranding)
    expect(p).toContain('TRANSFORM that brand language')
    expect(p).toContain("AND the physical product's own colours")
    expect(p).toContain('requested Brand feel (bold, geometric)')
    expect(p).not.toContain('**Colors:** warm cream')
    expect(p).toContain('**Brand feel:** bold, geometric')
    expect(p).toContain('NEVER copy the reference brand name "ISYRA."')
    expect(p).toContain('ACTIVELY RECOLOR every coloured part of the physical product')
    expect(p).toContain('sliders and tinted windows or reservoirs')
    expect(p).toContain('do NOT keep the original reference colours (warm cream, blush beige, amber)')
  })

  it('promptLogo con logo referencial usa FIRST/SECOND, elimina "Do not redesign anything" y respeta estilo', () => {
    const l0 = promptLogo('INDI', 0, {
      brief: { vibras: ['Lujoso'], estilos: ['minimalista'] },
      ref: refSinBranding,
    })
    expect(l0).toContain('FIRST attached image')
    expect(l0).toContain('SECOND attached image')
    expect(l0).not.toContain('Do not redesign anything')
    expect(l0).toContain('NEVER copy the reference brand name "ISYRA."')
    expect(l0).toContain('luxurious, minimal')

    const l2 = promptLogo('INDI', 2, {
      brief: { vibras: ['Lujoso'], estilos: [] },
      ref: refSinBranding,
    })
    expect(l2).toContain('FIRST attached image')
    expect(l2).toContain('SECOND attached image')
    expect(l2).toContain('NEVER copy the reference brand name "ISYRA."')
    expect(l2).toContain('luxurious')
  })

  it('promptLogo sin logo referencial no menciona SECOND e incluye vibra/estilo si existen', () => {
    const p = promptLogo('INDI', 0, {
      brief: { vibras: ['Cálido'], estilos: ['organico'] },
      ref: { ...refSinBranding, tieneLogoReferencia: false },
    })
    expect(p).not.toContain('SECOND attached image')
    expect(p).toContain('warm, organic')
  })

  it('promptEtiqueta con referencia usa FIRST/SECOND/THIRD, elimina "Do not restyle it" y adapta el dorso al producto real', () => {
    const sinEstilo = promptEtiqueta('INDI', {
      brief: { vibras: [], estilos: [] },
      ref: refSinBranding,
      conImagenReferencia: true,
    })
    expect(sinEstilo).toContain('FIRST attached image')
    expect(sinEstilo).toContain('SECOND attached image')
    expect(sinEstilo).toContain('THIRD attached image')
    expect(sinEstilo).not.toContain('Do not restyle it')
    expect(sinEstilo).toContain('adapted directly for "INDI"')
    expect(sinEstilo).toContain('NEVER copy the reference brand name "ISYRA."')
    expect(sinEstilo).toContain('never invent supplement capsules')

    const conEstilo = promptEtiqueta('INDI', {
      brief: { vibras: ['Técnico'], estilos: ['geometrico'] },
      ref: refEtiqueta,
      conImagenReferencia: true,
    })
    expect(conEstilo).toContain('restyled and adapted to clearly express the requested brand feel (technical, geometric)')
    expect(conEstilo).not.toContain('Do not restyle it')
  })

  const sistemaIndi: BrandSystem = {
    palette: [
      { hex: '#F4F0EB', name: 'Crema Suave', role: 'background' },
      { hex: '#3A4741', name: 'Verde Bosque Oscuro', role: 'primary' },
      { hex: '#A0AA9C', name: 'Verde Salvia', role: 'secondary' },
      { hex: '#D8D3C9', name: 'Piedra Caliza', role: 'neutral' },
    ],
    polarity: 'light',
    font_family: 'Montserrat',
    font_accent: 'Cormorant Garamond',
    halo: 'none',
    particles: 'none',
    style: 'editorial_clean',
  }

  it('promptMockup con brandingEnProducto === "ninguno" (caso f838a87a / 434510af) deja el producto limpio con 2 imágenes y recolorea a la paleta sin hex', () => {
    const m = promptMockup('INDI', 'producto', {
      brief: { vibras: ['Clínico', 'Elegante'], estilos: [] },
      ref: refSinBranding,
      brandSystem: sistemaIndi,
    })
    expect(m).toContain('FIRST attached image')
    expect(m).toContain('SECOND attached image')
    expect(m).not.toContain('THIRD')
    expect(m).not.toContain('same logo')
    expect(m).not.toContain('same artwork and the same copy')
    expect(m).not.toContain("dress it with this brand's label artwork")
    expect(m).not.toContain('what belongs on the container')
    expect(m).toContain('CRITICAL — UNBRANDED PRODUCT')
    expect(m).toContain('100% CLEAN and UNBRANDED')
    expect(m).toContain("RECOLOR THE PRODUCT TO THIS BRAND'S PALETTE")
    expect(m).toContain('dominant colour "Verde Bosque Oscuro"')
    expect(m).toContain('Do NOT keep the original reference colours (warm cream, blush beige, amber) on the cap, rims, collars, buttons, sliders or tinted window.')
    expect(m).not.toMatch(/#[0-9A-Fa-f]{3,8}/)
    expect(m).toContain('no brand logo, no brand name, no icons, no badges, no label')
    expect(m).toContain('clinical, elegant')
  })

  it('promptMockup con brandingEnProducto === "solo_logo" coloca solo el logo sin etiqueta ni filas de iconos y recolorea sin hex', () => {
    const m = promptMockup('INDI', 'producto', {
      brief: { vibras: ['Elegante'], estilos: [] },
      ref: refSoloLogo,
      brandSystem: sistemaIndi,
    })
    expect(m).toContain('THIRD attached image')
    expect(m).toContain('Place ONLY the chosen logo from the SECOND attached image')
    expect(m).toContain('NO full wrap label')
    expect(m).toContain('NO rows of icons')
    expect(m).toContain("RECOLOR THE PRODUCT TO THIS BRAND'S PALETTE")
    expect(m).toContain('dominant colour "Verde Bosque Oscuro"')
    expect(m).toContain('Do NOT keep the original reference colours (warm cream, blush beige, amber)')
    expect(m).not.toMatch(/#[0-9A-Fa-f]{3,8}/)
    expect(m).toContain('elegant')
  })

  it('promptMockup con brandingEnProducto === "etiqueta_completa" viste el producto, recolorea tapa/bordes sin hex e incluye estilo', () => {
    const m = promptMockup('INDI', 'producto', {
      brief: { vibras: ['Potente'], estilos: [] },
      ref: refEtiqueta,
      brandSystem: sistemaIndi,
    })
    expect(m).toContain('THIRD attached image is a photo of the real product')
    expect(m).toContain('never its label, its brand name "ISYRA."')
    expect(m).toContain("RECOLOR the container's cap, lid, closure, pump, rims, trim and accent parts")
    expect(m).toContain('dominant colour "Verde Bosque Oscuro"')
    expect(m).toContain('Do NOT keep the original reference colours (warm cream, blush beige, amber)')
    expect(m).not.toMatch(/#[0-9A-Fa-f]{3,8}/)
    expect(m).toContain('requested brand feel (bold)')
  })

  it('promptMockup con envase mantiene intacto el reemplazo y añade estilo si existe', () => {
    const m = promptMockup('INDI', 'envase', {
      brief: { vibras: ['Natural'], estilos: ['organico'] },
      ref: refSinBranding,
    })
    expect(m).toContain('in the container shown in the THIRD')
    expect(m).not.toContain('never invent a container for it')
    expect(m).not.toContain('product ITSELF')
    expect(m).toContain('natural, organic')
  })
})
