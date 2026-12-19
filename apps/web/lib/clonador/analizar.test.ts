import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { normalizarBlueprint, verificarBlueprint } from './analizar'
import { BlueprintOut, creditosEstimados, type BlueprintOutType } from './schemas'

const muestraBlueprint = (over: Partial<BlueprintOutType> = {}): BlueprintOutType => ({
  resumen: 'Estructura de conversión adaptada al sérum de vitamina C del usuario.',
  sistemaVisual: {
    fondo: '#FFFFFF',
    superficie: '#F6F2EB',
    texto: '#141414',
    textoSuave: '#5E5E66',
    acento: '#BD1347',
    ctaFondo: '#BD1347',
    ctaTexto: '#FFFFFF',
    fuenteTitulos: 'Poppins',
    fuenteCuerpo: 'Lato',
    radioControles: '10px',
    radioTarjetas: '14px',
    esOscuro: false,
  },
  secciones: [
    {
      id: 'hero',
      orden: 1,
      tipo: 'hero_buybox',
      nombre: 'Hero y compra',
      handleLiquid: 'hero-compra',
      layout: '2 columnas desktop, apilado móvil',
      visibilidad: 'ambos',
      capturaSeccionIndices: [0],
      titulo: 'Piel más luminosa cada mañana',
      subtitulo: 'Fórmula ligera de absorción rápida',
      bloques: [{ titulo: 'Envío rápido', texto: 'Recibe en 24-48h', detalle: 'Perú' }],
      ctaTexto: 'Agregar al carrito',
      assetsIds: ['a1'],
    },
    {
      id: 'ben',
      orden: 2,
      tipo: 'beneficios',
      nombre: 'Beneficios',
      handleLiquid: 'beneficios',
      layout: 'Grid 3 columnas',
      visibilidad: 'ambos',
      capturaSeccionIndices: [1],
      titulo: 'Resultados visibles',
      subtitulo: '',
      bloques: [{ titulo: 'Hidratación', texto: 'Dura todo el día', detalle: '' }],
      ctaTexto: '',
      assetsIds: ['s1'],
    },
    {
      id: 'faq',
      orden: 3,
      tipo: 'faq',
      nombre: 'Preguntas frecuentes',
      handleLiquid: 'faq',
      layout: 'Acordeón vertical',
      visibilidad: 'ambos',
      capturaSeccionIndices: [2],
      titulo: 'Resolvemos tus dudas',
      subtitulo: '',
      bloques: [{ titulo: '¿Cómo se aplica?', texto: '3 gotas en la mañana.', detalle: '' }],
      ctaTexto: '',
      assetsIds: [],
    },
  ],
  assets: [
    {
      id: 'a1',
      archivo: 'hero.webp',
      seccionId: 'hero',
      tipo: 'imagen',
      usaProducto: true,
      assetOrigenId: 'img-01',
      aspectRatio: '4:5',
      rol: 'hero',
      descripcion: 'Frasco principal en baño luminoso',
      prompt: 'Minimal studio photo of the user serum bottle on cream marble countertop.',
    },
    {
      id: 's1',
      archivo: 'icon.svg',
      seccionId: 'ben',
      tipo: 'svg',
      usaProducto: false,
      assetOrigenId: null,
      aspectRatio: '1:1',
      rol: 'icono',
      descripcion: 'Gota de hidratación',
      prompt: 'Minimalist droplet vector icon',
    },
  ],
  ...over,
})

describe('BlueprintOut', () => {
  it('todo campo en raíz, sistemaVisual, secciones y assets va en required con io:input', () => {
    const j = z.toJSONSchema(BlueprintOut, { io: 'input' }) as unknown as {
      properties: Record<string, unknown>
      required: string[]
    }
    expect(Object.keys(j.properties).sort()).toEqual([...j.required].sort())
  })
})

describe('verificarBlueprint', () => {
  it('acepta un blueprint válido y adaptado', () => {
    expect(verificarBlueprint(muestraBlueprint(), { sourceDomain: 'competidor.pe', ficha: { testimonios: [] } })).toBeNull()
  })

  it('bloquea fuga de dominio fuente, falta de hero_buybox y asset huérfano, y permite testimonios editables', () => {
    const conDominio = muestraBlueprint({ resumen: 'Clonado desde competidor.pe con mejoras.' })
    expect(verificarBlueprint(conDominio, { sourceDomain: 'competidor.pe', ficha: { testimonios: [] } })).toMatch(/competidor\.pe/)

    const conTesti = muestraBlueprint()
    conTesti.secciones[2].tipo = 'testimonios'
    expect(verificarBlueprint(conTesti, { sourceDomain: 'competidor.pe', ficha: { testimonios: [] } })).toBeNull()

    const sinHero = muestraBlueprint()
    sinHero.secciones[0].tipo = 'beneficios'
    expect(verificarBlueprint(sinHero, { sourceDomain: 'competidor.pe', ficha: { testimonios: [] } })).toMatch(/hero_buybox/)

    const huerfano = muestraBlueprint()
    huerfano.secciones[0].assetsIds = ['no-existe']
    expect(verificarBlueprint(huerfano, { sourceDomain: 'competidor.pe', ficha: { testimonios: [] } })).toMatch(/inexistente/)
  })
})

describe('normalizarBlueprint y creditosEstimados', () => {
  it('normaliza handles únicos, archivos clon-asset/clon-icon y cuenta créditos solo de imágenes pendientes', () => {
    const { blueprint, assetsIniciales } = normalizarBlueprint(muestraBlueprint())
    expect(blueprint.secciones.map((s) => s.id)).toEqual(['sec-01', 'sec-02', 'sec-03'])
    expect(blueprint.secciones[0].handleLiquid).toMatch(/^clon-01-/)
    expect(blueprint.assets.map((a) => a.archivo)).toEqual(['clon-asset-01.webp', 'clon-icon-01.svg'])
    expect(assetsIniciales.map((a) => a.estado)).toEqual(['pendiente', 'pendiente'])

    // Solo 1 imagen cuesta crédito (el SVG cuesta 0)
    expect(creditosEstimados(blueprint, assetsIniciales)).toBe(1)

    // Si la imagen ya está lista o su sección está desactivada, cuesta 0
    expect(creditosEstimados(blueprint, [{ ...assetsIniciales[0], estado: 'listo' }, assetsIniciales[1]])).toBe(0)
    const desactivada = {
      ...blueprint,
      secciones: blueprint.secciones.map((s, i) => (i === 0 ? { ...s, activa: false } : s)),
    }
    expect(creditosEstimados(desactivada, assetsIniciales)).toBe(0)
  })
})
