import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { CATALOGO, CONCEPTO_IDS, plantillaDelCatalogo, VIGENTES, type ConceptoId } from './catalogo'
import { CONCEPTOS } from './conceptos'
import { CASILLAS_CONCEPTO, MINIATURA, VARIANTES, variantesDe } from './variantes'
import {
  angulosSchema, CASILLAS, copyDePieza, cuandoDe, instruccionLibre, instruccionPlantilla, loteSchema, ofertaDe, pctDe, precioAntes, promptAngulos, promptRedactor, QUE_ES,
  sellosDe, testimonioDe, verificarCasillas, type Casillas, type Contexto,
} from './plantillas'

// Lo que se fija acá es el contrato de las plantillas con los modelos: qué schema ve el redactor,
// qué verifica el código y qué instrucción recibe el modelo de imagen. Nada de esto llama a un modelo.

const ficha = (over: Partial<Contexto['ficha']> = {}): Contexto['ficha'] => ({
  nombre: 'Corrector de postura ajustable',
  problema: 'Dolor de espalda por estar sentado',
  beneficios: ['Espalda recta', 'Menos dolor al final del día'],
  publico: 'Oficinistas de 25 a 45',
  precio: 89,
  testimonios: ['Ya no me duele la espalda después del trabajo — Ana', 'Me siento más derecha en las videollamadas — Rosa'],
  confianza: { pagos: ['Yape', 'contraentrega'], entrega: '', envio: 'Envío a todo el Perú', garantia: '' },
  ...over,
})
const ctx = (over: Partial<Contexto> = {}): Contexto => ({
  ficha: ficha(), oferta: ofertaDe({ descuento: '40', regalos: '2' }), frio: false, angulo: null, research: null, scan: null, ...over,
})

describe('schemas de las casillas', () => {
  // El AI SDK convierte con io:'input': lo que no está en `required` el modelo lo omite en silencio.
  const faltantes = (node: unknown, path = ''): string[] => {
    if (!node || typeof node !== 'object') return []
    const n = node as { properties?: Record<string, unknown>; required?: string[]; items?: unknown; anyOf?: unknown[] }
    return [
      ...Object.keys(n.properties ?? {}).filter((k) => !(n.required ?? []).includes(k)).map((k) => `${path}.${k}`),
      ...Object.entries(n.properties ?? {}).flatMap(([k, v]) => faltantes(v, `${path}.${k}`)),
      ...faltantes(n.items, `${path}[]`),
      ...(n.anyOf ?? []).flatMap((v) => faltantes(v, path)),
    ]
  }
  it.each(Object.keys(CASILLAS))('%s: todo campo va en required, sin minItems/maxItems', (f) => {
    const json = z.toJSONSchema(loteSchema(f as keyof typeof CASILLAS), { io: 'input' })
    expect(faltantes(json)).toEqual([])
    // OpenAI strict no acepta topes de cantidad: las cuentas las verifica `verificarCasillas`.
    expect(JSON.stringify(json)).not.toMatch(/minItems|maxItems/)
  })
  it('ángulos: todo en required y el formato es un enum de lo disponible', () => {
    const json = z.toJSONSchema(angulosSchema(['antes-despues', 'libre']), { io: 'input' })
    expect(faltantes(json)).toEqual([])
    expect(JSON.stringify(json)).toContain('"enum":["antes-despues","libre"]')
  })
  it('hay casillas para cada plantilla del catálogo', () => {
    for (const p of CATALOGO) expect(CASILLAS[p.id]).toBeDefined()
  })
})

describe('la oferta la pone el código', () => {
  it('normaliza el descuento y los regalos', () => {
    expect(ofertaDe({ descuento: '40', regalos: '2' })).toEqual({ texto: '40 % de descuento + 2 regalos', pct: 40, regalos: true })
    expect(ofertaDe({ descuento: '30%', regalos: '' })).toEqual({ texto: '30 % de descuento', pct: 30, regalos: false })
    expect(ofertaDe({ descuento: '2x1', regalos: 'una bolsa' })).toEqual({ texto: '2x1 + una bolsa de regalo', pct: null, regalos: true })
    expect(ofertaDe({ descuento: ' ', regalos: '' }).texto).toBeNull()
  })
  it('el precio de antes sale del descuento, y solo si los dos son números', () => {
    expect(pctDe('40 %')).toBe(40)
    expect(pctDe('100')).toBeNull()
    expect(precioAntes(53, 50)).toBe(106)
    expect(precioAntes(89, null)).toBeNull()
    expect(precioAntes(0, 40)).toBeNull()
  })
  it('los sellos de confianza son los de la ficha, nunca inventados', () => {
    expect(sellosDe(ficha().confianza)).toEqual(['Envío a todo el Perú', 'Yape o contraentrega'])
    expect(sellosDe({ pagos: [], entrega: '', envio: '', garantia: '' })).toEqual([])
  })
})

describe('verificarCasillas: el modelo redacta, el código verifica', () => {
  const ad = (titulo: string): Casillas<'antes-despues'> => ({ titulo, bajada: 'De x a y.', ilustracionAntes: 'a', ilustracionDespues: 'b', cta: 'Pídelo' })

  it('exige la cantidad pedida y que no repitan el titular', () => {
    expect(verificarCasillas('antes-despues', [ad('Uno')], 2, ctx())).toMatch(/EXACTAMENTE 2/)
    expect(verificarCasillas('antes-despues', [ad('Igual'), ad('igual')], 2, ctx())).toMatch(/repiten/)
    expect(verificarCasillas('antes-despues', [ad('Uno'), ad('Dos')], 2, ctx())).toBeNull()
  })

  it('sin oferta, el botón no puede prometer una (medido 2026-10-17)', () => {
    const sin = ctx({ oferta: ofertaDe({ descuento: '', regalos: '' }) })
    expect(verificarCasillas('antes-despues', [{ ...ad('Uno'), cta: 'Obtén la oferta' }], 1, sin)).toMatch(/NO tiene oferta/)
    expect(verificarCasillas('antes-despues', [{ ...ad('Uno'), cta: 'Pídela hoy' }], 1, sin)).toBeNull()
    expect(verificarCasillas('antes-despues', [{ ...ad('Uno'), cta: 'Obtén la oferta' }], 1, ctx())).toBeNull()
  })

  it('un corchete que sobrevive es un error (se imprimiría en el anuncio)', () => {
    expect(verificarCasillas('antes-despues', [ad('El cambio en [zona]')], 1, ctx())).toMatch(/corchetes/)
  })

  it('la cita de la línea de tiempo tiene que ser LITERAL de un testimonio', () => {
    const lt = (cita: string): Casillas<'linea-tiempo'> => ({ cita, bajada: 'x', etapas: [1, 2, 3].map((i) => ({ etiqueta: `E${i}`, ilustracion: 'x' })) })
    expect(verificarCasillas('linea-tiempo', [lt('Ya no me duele la espalda')], 1, ctx())).toBeNull()
    expect(verificarCasillas('linea-tiempo', [lt('Cambió mi vida para siempre')], 1, ctx())).toMatch(/literal/)
  })

  it('el vidrio pide DOS testimonios distintos y literales', () => {
    const v = (a: string, b: string): Casillas<'vidrio'> => ({ testimonios: [a, b] })
    expect(verificarCasillas('vidrio', [v('Ya no me duele la espalda', 'más derecha en las videollamadas')], 1, ctx())).toBeNull()
    expect(verificarCasillas('vidrio', [v('Ya no me duele', 'me duele la espalda')], 1, ctx())).toMatch(/DOS testimonios distintos/)
    expect(verificarCasillas('vidrio', [v('Excelente producto', 'Lo recomiendo')], 1, ctx())).toMatch(/literal/)
  })

  it('la marca de la pizarra sale del nombre del producto, y las listas van completas', () => {
    const p: Casillas<'pizarra'> = {
      titulo: '¡Basta de dolor!', bajada: 'Listo.', marca: 'Corrector', sintomas: ['a', 'b', 'c'], beneficios: ['a', 'b', 'c'],
      sintomasFrase: ['a', 'b', 'c', 'd'], beneficiosFrase: ['a', 'b', 'c', 'd'], ilustracion: 'x', encabezadoActivos: 'CÓMO FUNCIONA:',
      activos: [1, 2, 3].map((i) => ({ nombre: `n${i}`, efecto: 'e' })), descripcion: 'x', cierre: 'PRUÉBALO HOY.',
    }
    expect(verificarCasillas('pizarra', [p], 1, ctx())).toBeNull()
    expect(verificarCasillas('pizarra', [{ ...p, marca: 'Derma' }], 1, ctx())).toMatch(/marca/)
    expect(verificarCasillas('pizarra', [{ ...p, sintomas: ['a'] }], 1, ctx())).toMatch(/sintomas/)
  })

  it('testimonioDe ignora mayúsculas, tildes y puntuación', () => {
    expect(testimonioDe('YA NO ME DUELE la espalda…', ficha().testimonios)).toBe(0)
    expect(testimonioDe('', ficha().testimonios)).toBe(-1)
  })
})

describe('la instrucción de imagen se arma en código', () => {
  const ad: Casillas<'antes-despues'> = {
    titulo: 'El cambio en tu espalda', bajada: 'De encorvado a erguido.', ilustracionAntes: 'Mujer de 30 encorvada', ilustracionDespues: 'La misma, erguida', cta: 'Pídelo hoy',
  }

  it('cada casilla dice qué texto de la plantilla reemplaza; la oferta es la del usuario', () => {
    const t = instruccionPlantilla('antes-despues', ad, ctx())
    expect(t).toContain('replaces "El cambio en [zona]": "El cambio en tu espalda"')
    expect(t).toContain('replaces "[XX] % de descuento + [N] regalos": "40 % de descuento + 2 regalos"')
    expect(t).toContain('BEFORE panel: Mujer de 30 encorvada')
    expect(t).toContain('Oficinistas de 25 a 45')
    expect(t).toMatch(/never render a bracket/)
  })

  it('la orden de no agregar texto va de TITULAR, antes de cualquier detalle (sellos de la tienda, 2026-10-17)', () => {
    const t = instruccionPlantilla('antes-despues', ad, ctx())
    const lineas = t.split('\n')
    expect(lineas[1]).toMatch(/^THE ONLY TEXT IN THE AD IS THE APPROVED COPY/)
    expect(instruccionLibre({ titulo: 'T', bajada: 'B', escena: 'x', cta: 'C' }, ctx()).split('\n')[1]).toMatch(/^THE ONLY TEXT/)
  })

  it('sin oferta, o en tráfico frío, la franja no se pide', () => {
    for (const c of [ctx({ oferta: ofertaDe({ descuento: '', regalos: '' }) }), ctx({ frio: true })]) {
      expect(copyDePieza('antes-despues', ad, c).lineas.some((l) => l.reemplaza.includes('[XX]'))).toBe(false)
    }
  })

  it('con la paleta de la marca recolorea por ROL; sin ella conserva la de la plantilla', () => {
    expect(instruccionPlantilla('antes-despues', ad, ctx({ scan: { productDescription: 'frasco', brandingDescription: null, brandColors: ['#123456'] } }))).toContain('#123456')
    expect(instruccionPlantilla('antes-despues', ad, ctx())).toContain("keep the template's palette")
  })

  it('la línea de tiempo pone precio y tachado reales, y borra lo que no tiene dato', () => {
    const lt: Casillas<'linea-tiempo'> = { cita: 'Ya no me duele la espalda', bajada: 'x', etapas: [1, 2, 3].map((i) => ({ etiqueta: `Semana ${i}`, ilustracion: 'x' })) }
    const con = copyDePieza('linea-tiempo', lt, ctx())
    expect(con.lineas).toContainEqual({ reemplaza: 'S/ [XX]', texto: 'S/ 89' })
    expect(con.lineas).toContainEqual({ reemplaza: 'S/ [YY]', texto: 'S/ 148' })
    const sinTachado = copyDePieza('linea-tiempo', lt, ctx({ oferta: ofertaDe({ descuento: '2x1', regalos: '' }) }))
    expect(sinTachado.omitir.join(' ')).toMatch(/struck-through/)
    expect(sinTachado.omitir.join(' ')).toMatch(/regalo/)
  })

  it('la pizarra usa la garantía y los sellos de la ficha; sin ellos, los borra', () => {
    const p: Casillas<'pizarra'> = {
      titulo: 't', bajada: 'b', marca: 'Corrector', sintomas: ['a', 'b', 'c'], beneficios: ['a', 'b', 'c'], sintomasFrase: ['a', 'b', 'c', 'd'],
      beneficiosFrase: ['a', 'b', 'c', 'd'], ilustracion: 'x', encabezadoActivos: 'CÓMO FUNCIONA:', activos: [1, 2, 3].map((i) => ({ nombre: `n${i}`, efecto: 'e' })),
      descripcion: 'd', cierre: 'PRUÉBALO HOY.',
    }
    const r = copyDePieza('pizarra', p, ctx())
    expect(r.lineas).toContainEqual({ reemplaza: 'SIN [MARCA]', texto: 'SIN CORRECTOR' })
    expect(r.omitir.join(' ')).toMatch(/Aval real/)
    expect(r.lineas.some((l) => l.texto.includes('Envío a todo el Perú'))).toBe(true)
  })

  it('el formato libre no tiene plantilla: el producto es la imagen 1', () => {
    const t = instruccionLibre({ titulo: 'T', bajada: 'B', escena: 'una oficina', cta: 'Pídelo' }, ctx())
    expect(t).toContain('MAIN VISUAL: una oficina')
    expect(t).not.toMatch(/TEMPLATE/)
  })
})

describe('el lienzo del lote', () => {
  it('sin relación es 4:5 y no recompone', () => {
    const t = instruccionPlantilla('antes-despues-foto', FIXTURES['antes-despues-foto'] as Casillas, ctx())
    expect(t.split('\n')[0]).toContain('4:5 portrait')
    expect(t).not.toContain('CANVAS:')
  })
  it('en 1:1 y 9:16 recompone la plantilla; 9:16 además deja libre la zona de stories', () => {
    const cuadrado = instruccionPlantilla('antes-despues-foto', FIXTURES['antes-despues-foto'] as Casillas, ctx({ relacion: '1:1' }))
    expect(cuadrado.split('\n')[0]).toContain('1:1 square')
    expect(cuadrado).toContain('Recompose it for the 1:1 canvas')
    expect(cuadrado).not.toContain('top 14%')
    const vertical = instruccionPlantilla('antes-despues-foto', FIXTURES['antes-despues-foto'] as Casillas, ctx({ relacion: '9:16' }))
    expect(vertical).toContain('Recompose it for the 9:16 canvas')
    expect(vertical).toContain('top 14%')
  })
  it('el formato libre en 9:16 conserva el titular en la segunda línea', () => {
    const t = instruccionLibre({ titulo: 'T', bajada: 'B', escena: 'x', cta: 'C' }, ctx({ relacion: '9:16' }))
    expect(t.split('\n')[1]).toMatch(/^THE ONLY TEXT/)
    expect(t).toContain('top 14%')
  })
})

describe('el pedido al redactor', () => {
  it('lleva los testimonios literales y prohíbe escribir la oferta', () => {
    const p = promptRedactor('vidrio', 2, ctx())
    expect(p).toContain('1. Ya no me duele la espalda')
    expect(p).toMatch(/No menciones descuentos/)
    expect(p).toMatch(/2 anuncios distintos/)
  })
  it('en tráfico frío abre con el problema y sin precios', () => {
    expect(promptRedactor('libre', 1, ctx({ frio: true }))).toMatch(/PÚBLICO FRÍO/)
  })
  it('un "2 más" no repite los titulares que ya existen', () => {
    expect(promptRedactor('antes-despues', 2, ctx(), ['El cambio en tu espalda'])).toContain('"El cambio en tu espalda"')
  })
})

// ─── Los conceptos creativos (2026-12-11) ────────────────────────────────────

const t = 'Espalda recta todo el día'
const FIXTURES: Record<ConceptoId, Record<string, unknown>> = {
  'antes-despues-foto': { titulo: 'El cambio en tu espalda', bajada: 'De encorvado a erguido.', fotoAntes: 'espalda encorvada', fotoDespues: 'la misma espalda recta' },
  progresion: { titulo: 'TU ESPALDA, SEMANA A SEMANA', etapas: [{ etiqueta: 'Antes', dibujo: 'encorvado' }, { etiqueta: 'Durante', dibujo: 'mejor' }, { etiqueta: 'Después', dibujo: 'recto' }] },
  'stories-pregunta': { pregunta: '¿Qué haces para no terminar con dolor de espalda?', respuesta: t, escena: 'sala de su casa' },
  prensa: { titular: 'El hábito de oficina que está torciendo la espalda de miles', bajada: t, foto: 'escritorio' },
  'pizarra-marcador': { titulo: '¿Te duele la espalda?', dibujo: 'una espalda', beneficios: ['Espalda recta', 'Menos dolor', 'Más energía'], cta: 'Conócelo' },
  'espejo-empanado': { testimonios: ['Ya no me duele la espalda', 'Me siento más derecha'] },
  'ugc-texto': { gancho: 'POV: trabajas 8 horas sentado', experiencia: t, escena: 'escritorio' },
  comparativa: { titulo: '¿Por qué este corrector?', ventajas: ['a', 'b', 'c', 'd'], desventajas: ['No e', 'No f', 'Sin g', 'No h'], alternativas: 'fajas genéricas' },
  anatomica: { mito: 'No es la silla', verdad: 'Es tu postura', zona: 'la espalda', causas: ['hombros caídos', 'cuello adelante', 'lumbar tensa'], promesa: 'Espalda recta en minutos' },
  resena: { testimonio: 'Ya no me duele la espalda después del trabajo', escena: 'sala' },
  'producto-titular': { titulo: 'Tu espalda lo nota', bajada: 'Postura recta sin pensar', escena: 'oficina' },
  'oferta-urgencia': { bajada: 'El corrector que endereza tu espalda' },
  ingredientes: { titulo: 'Lo que hace por tu espalda', items: ['Ajustable', 'Transpirable', 'Discreto', 'Lavable'], cta: 'Conócelo' },
  comunicado: { titulo: 'Llegó el corrector', parrafo1: t, parrafo2: t, parrafo3: 'Pruébalo hoy.' },
  meme: { malo: 'Pagar sesiones de terapia cada semana', bueno: 'El corrector que usas mientras trabajas', personaje: 'oficinista' },
}

describe('conceptos creativos', () => {
  it.each(CONCEPTO_IDS)('%s: la ficha completa pasa la verificación y la instrucción no deja corchetes en el copy', (id) => {
    const c = ctx({ ficha: ficha({ confianza: { pagos: ['Yape'], entrega: '', envio: 'Envío gratis', garantia: '30 días de garantía' } }) })
    expect(verificarCasillas(id, [FIXTURES[id]], 1, c)).toBeNull()
    const { lineas } = copyDePieza(id, FIXTURES[id] as Casillas, c)
    expect(lineas.length).toBeGreaterThan(0)
    for (const l of lineas) expect(l.texto).not.toMatch(/[[\]]/)
    expect(instruccionPlantilla(id, FIXTURES[id] as Casillas, c)).toContain('finished TEMPLATE ad')
  })
  it('cada concepto vigente está en el catálogo con su archivo', () => {
    for (const id of CONCEPTO_IDS) expect(plantillaDelCatalogo(id)?.archivo).toBe(`variante-${id}-${MINIATURA[id]}.jpg`)
  })
  it('las retiradas siguen resolviendo para los lotes viejos, pero no se ofrecen', () => {
    for (const id of ['antes-despues', 'pizarra', 'linea-tiempo', 'vidrio']) {
      expect(plantillaDelCatalogo(id)?.retirada).toBe(true)
      expect(VIGENTES.some((p) => p.id === id)).toBe(false)
      expect(CASILLAS[id as keyof typeof CASILLAS]).toBeDefined()
    }
  })
  it('prensa: el medio es la marca y la sección dice "Publicidad"', () => {
    const { lineas, omitir } = copyDePieza('prensa', FIXTURES.prensa as Casillas, ctx())
    expect(lineas).toContainEqual({ reemplaza: '[MEDIO]', texto: 'Corrector de postura ajustable' })
    expect(lineas).toContainEqual({ reemplaza: '[SECCIÓN]', texto: 'Publicidad' })
    expect(omitir).toEqual([])
  })
  it('reseña: la cita tiene que ser literal', () => {
    expect(verificarCasillas('resena', [{ testimonio: 'Me cambió la vida por completo', escena: 'sala' }], 1, ctx())).toMatch(/literal/)
  })
  it('oferta y urgencia: el titular es la oferta del pedido y los sellos salen de la ficha', () => {
    const { lineas, omitir } = copyDePieza('oferta-urgencia', FIXTURES['oferta-urgencia'] as Casillas, ctx())
    expect(lineas).toContainEqual({ reemplaza: '[OFERTA]', texto: '40 % de descuento + 2 regalos' })
    expect(lineas.some((l) => l.texto.includes('Envío a todo el Perú'))).toBe(true)
    expect(omitir).toEqual([])
  })
  it('sin garantía en la ficha, las líneas que la piden se borran', () => {
    for (const id of ['antes-despues-foto', 'comparativa', 'producto-titular'] as const) {
      const { lineas, omitir } = copyDePieza(id, FIXTURES[id] as Casillas, ctx())
      expect(lineas.some((l) => /garant|Letra chica/i.test(l.reemplaza))).toBe(false)
      expect(omitir.length).toBeGreaterThan(0)
    }
  })
  it('progresión sin oferta borra el bloque de oferta; con oferta pone precio y tachado', () => {
    expect(copyDePieza('progresion', FIXTURES.progresion as Casillas, ctx({ frio: true })).omitir.join(' ')).toContain('offer block')
    const { lineas } = copyDePieza('progresion', FIXTURES.progresion as Casillas, ctx())
    expect(lineas).toContainEqual({ reemplaza: '[PRECIO]', texto: 'S/ 89' })
    expect(lineas).toContainEqual({ reemplaza: '[PRECIO ANTERIOR]', texto: 'S/ 148' })
  })
  it('ingredientes con 4 ítems borra las posiciones que sobran', () => {
    expect(copyDePieza('ingredientes', FIXTURES.ingredientes as Casillas, ctx()).omitir.join(' ')).toContain('[ÍTEM 5]')
    expect(verificarCasillas('ingredientes', [{ ...FIXTURES.ingredientes, items: ['a', 'b'] }], 1, ctx())).toMatch(/de 4 a 6/)
  })
  it('los ángulos reciben cuándo funciona cada formato', () => {
    const texto = promptAngulos({
      ctx: ctx(), nicho: 'salud', conciencia: 'frio', propio: null,
      formatos: (['anatomica', 'libre'] as const).map((id) => ({ id, nombre: id, que: QUE_ES[id], cuando: cuandoDe(id) })),
    })
    expect(texto).toContain(CONCEPTOS.anatomica.cuando)
  })
  it('espejo empañado: dos citas literales de dos testimonios distintos', () => {
    const v = (a: string, b: string) => ({ testimonios: [a, b] })
    expect(verificarCasillas('espejo-empanado', [v('Ya no me duele la espalda', 'más derecha en las videollamadas')], 1, ctx())).toBeNull()
    expect(verificarCasillas('espejo-empanado', [v('Ya no me duele', 'me duele la espalda')], 1, ctx())).toMatch(/DOS testimonios distintos/)
    expect(verificarCasillas('espejo-empanado', [v('Excelente producto', 'Lo recomiendo')], 1, ctx())).toMatch(/literal/)
  })
  it('anatómica: el mito tiene que leerse como creencia falsa', () => {
    expect(verificarCasillas('anatomica', [{ ...FIXTURES.anatomica, mito: 'Las manchas son para siempre' }], 1, ctx())).toMatch(/creencia FALSA/)
    expect(verificarCasillas('anatomica', [{ ...FIXTURES.anatomica, mito: 'Creer que las manchas son permanentes' }], 1, ctx())).toBeNull()
  })
  it('comparativa: cada desventaja empieza con negación (no afirma un daño)', () => {
    const d = ['No atenúa', 'No unifica', 'No reduce', 'Altera el pH de la piel']
    expect(verificarCasillas('comparativa', [{ ...FIXTURES.comparativa, desventajas: d }], 1, ctx())).toMatch(/negación/)
  })
  it('cada concepto tiene al menos 5 variantes, y su copy llena exactamente las casillas que traen', () => {
    for (const id of CONCEPTO_IDS) {
      expect(variantesDe(id).length).toBeGreaterThanOrEqual(5)
      const c = ctx({ ficha: ficha({ confianza: { pagos: ['Yape'], entrega: '', envio: 'Envío gratis', garantia: '30 días' } }) })
      const { lineas, omitir } = copyDePieza(id, FIXTURES[id] as Casillas, c)
      const cubiertas = [...lineas.map((l) => l.reemplaza), ...omitir.join(' ').match(/\[[^\]]+\]/g) ?? []]
      for (const casilla of CASILLAS_CONCEPTO[id].casillas) expect(cubiertas, `${id} ${casilla}`).toContain(casilla)
      for (const l of lineas) expect([...CASILLAS_CONCEPTO[id].casillas, ...CASILLAS_CONCEPTO[id].fijos], `${id} ${l.reemplaza}`).toContain(l.reemplaza)
    }
  })
  it('los ids de variante son únicos', () => {
    expect(new Set(VARIANTES.map((v) => v.id)).size).toBe(VARIANTES.length)
  })
})
