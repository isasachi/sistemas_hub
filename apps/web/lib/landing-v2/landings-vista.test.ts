import { describe, expect, it } from 'vitest'
import type { LandingDatos } from '@/lib/client/ports/landing'
import { aDatos, aInputs, aLandingSesion, bloqueosDe, firmaAnalisis, VENCE_ANALISIS_MS, VENCE_SECCION_MS } from './landings-vista'
import { emptySession, type LandingSession, type VisualSystem } from './schemas'

const AHORA = Date.parse('2026-10-20T12:00:00Z')
const hace = (ms: number) => new Date(AHORA - ms).toISOString()

const DATOS: LandingDatos = {
  nombreEnvase: 'Cervia',
  nicho: 'health',
  nichoOtro: null,
  investigacion: 'Oficinistas con dolor de cuello.',
  investigacionArchivo: 'investigacion.pdf',
  packs: [
    { nombre: '1 unidad', cantidad: 1, precio: 129, antes: 179, etiqueta: null },
    { nombre: 'Sin precio', cantidad: 2, precio: 0, antes: null, etiqueta: null },
  ],
  condiciones: 'Pago contra entrega',
  fotosPrueba: [],
  secciones: ['offer_pricing', 'hero', 'testimonials', 'before_after'],
}

const VS: VisualSystem = {
  niche: 'health', productForm: 'almohada', palette: [{ hex: '#12403F', role: 'fondo' }],
  typography: 'Sans geométrica', photography: 'Luz natural', artDirection: 'Sobria', usesPeople: false, peopleDirection: 'x',
}

function sesion(o: Partial<LandingSession> = {}): LandingSession {
  const s = emptySession('l1', 'wizard')
  return { ...s, inputs: aInputs(DATOS, 'https://x/foto.png'), selected: DATOS.secciones, ...o }
}

const fila = (s: LandingSession, o: { en_curso?: object; errores?: Record<string, string> } = {}) => ({
  id: 'l1', ficha_id: 'f1', created_at: hace(60_000), updated_at: hace(0), session: s, en_curso: {}, errores: {}, ...o,
})

const version = (n: number) => ({ imageUrl: `https://x/${n}.jpg`, model: 'gpt-image', feedback: n > 1 ? 'más claro' : null, createdAt: hace(n) })

describe('datos ↔ inputs', () => {
  it('los packs sin precio no viajan al núcleo; el resto vuelve igual, en orden de esqueleto', () => {
    const s = sesion()
    expect(s.inputs.pricing?.packs).toEqual([{ name: '1 unidad', quantity: 1, price: 129, compareAt: 179, label: null }])
    const d = aDatos(s)
    expect(d.secciones).toEqual(['hero', 'offer_pricing', 'before_after', 'testimonials'])
    expect(d.investigacionArchivo).toBe('investigacion.pdf')
    expect(d.packs).toHaveLength(1)
  })
  it('la firma cambia con la investigación y no con los packs', () => {
    const base = aInputs(DATOS, 'https://x/foto.png')
    expect(firmaAnalisis(base)).toBe(firmaAnalisis(aInputs({ ...DATOS, packs: [] }, 'https://x/foto.png')))
    expect(firmaAnalisis(base)).not.toBe(firmaAnalisis(aInputs({ ...DATOS, investigacion: 'otra' }, 'https://x/foto.png')))
  })
})

describe('bloqueos', () => {
  it('antes y después sin fotos siempre; testimonios recién con el análisis hecho', () => {
    expect(bloqueosDe(sesion()).map((b) => b.seccion)).toEqual(['before_after'])
    expect(bloqueosDe(sesion({ visualSystem: VS })).map((b) => [b.seccion, b.sugerida])).toEqual([
      ['before_after', 'comparison'],
      ['testimonials', 'authority'],
    ])
  })
})

describe('aLandingSesion', () => {
  it('un análisis vivo manda; uno vencido no bloquea', () => {
    const vivo = aLandingSesion(fila(sesion(), { en_curso: { analisis: { desde: hace(30_000), firma: 'f' } } }), 0, AHORA)
    expect(vivo.analisis.estado).toBe('analizando')
    const muerto = aLandingSesion(fila(sesion(), { en_curso: { analisis: { desde: hace(VENCE_ANALISIS_MS + 1), firma: 'f' } } }), 0, AHORA)
    expect(muerto.analisis.estado).toBe('sin_analizar')
    expect(aLandingSesion(fila(sesion(), { errores: { analisis: 'falló' } }), 0, AHORA).analisis).toEqual({ estado: 'error', mensaje: 'falló' })
  })

  it('estados por sección y la que sigue (las bloqueadas no cuentan)', () => {
    const s = sesion({
      visualSystem: VS,
      sections: { hero: { versions: [version(1)], approved: true }, offer_pricing: { versions: [version(1), version(2)], approved: false } },
    })
    const v = aLandingSesion(fila(s), 3, AHORA)
    expect(v.secciones.map((x) => [x.id, x.estado])).toEqual([
      ['hero', 'aprobada'], ['offer_pricing', 'en_revision'], ['before_after', 'sin_generar'], ['testimonials', 'sin_generar'],
    ])
    expect(v.actual).toBe('offer_pricing')
    expect(v.secciones[1].cambiosRestantes).toBe(2)
    expect(v.secciones[1].versiones[1].pedido).toBe('más claro')
  })

  it('una sección en curso se ve generando; un error sin imagen, error; con imagen, en revisión y con el aviso', () => {
    const s = sesion({ visualSystem: VS, sections: { offer_pricing: { versions: [version(1)], approved: false } } })
    const curso = aLandingSesion(fila(s, { en_curso: { secciones: { hero: { desde: hace(1000), pedido: null } } } }), 0, AHORA)
    expect(curso.secciones[0].estado).toBe('generando')
    expect(curso.actual).toBe('hero')
    const vencido = aLandingSesion(fila(s, { en_curso: { secciones: { hero: { desde: hace(VENCE_SECCION_MS + 1), pedido: null } } } }), 0, AHORA)
    expect(vencido.secciones[0].estado).toBe('sin_generar')
    const err = aLandingSesion(fila(s, { errores: { hero: 'sin créditos', offer_pricing: 'no se aplicó' } }), 0, AHORA)
    expect(err.secciones[0]).toMatchObject({ estado: 'error', error: 'sin créditos' })
    expect(err.secciones[1]).toMatchObject({ estado: 'en_revision', error: 'no se aplicó' })
  })

  it('el sistema visual va en el idioma de la vista, sin personas si la dirección no las usa', () => {
    const v = aLandingSesion(fila(sesion({ visualSystem: VS })), 0, AHORA)
    expect(v.analisis).toMatchObject({ estado: 'listo', sistema: { paleta: [{ hex: '#12403F', rol: 'fondo' }], personas: null } })
  })
})
