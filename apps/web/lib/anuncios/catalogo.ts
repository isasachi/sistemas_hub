// El catálogo de plantillas del generador de anuncios: QUÉ hay y dónde está su imagen.
//
// Módulo HOJA y puro (sin imports de servidor): lo leen la vista, el adaptador simulado y el
// servidor. Lo que el modelo necesita de cada plantilla (sus casillas, su dirección de arte, cómo
// se arma la instrucción de imagen) vive en `plantillas.ts`, que es solo de servidor.
//
// Dos orígenes: las de Claude Design (wireframes rediseñados de un ganador real, canvas "Plantillas de
// anuncios", https://claude.ai/artifact/6Tnf85BsoJ58NACxGiou68) y, desde el 2026-12-11, los CONCEPTOS
// creativos (una base generada con nano-banana-pro por concepto, ver `conceptos.ts`). En las dos, la
// MISMA imagen es la miniatura del catálogo y la referencia que ve el modelo de imagen. Ver
// `scripts/seed-anuncios-plantillas.ts`.

import { archivoVariante, MINIATURA } from './variantes'

/** Se sube al volver a sembrar las imágenes: el path no cambia y el CDN sirve la vieja. */
export const PLANTILLAS_VERSION = '2026-12-11'

/** Las cuatro de Claude Design (2026-10-16), retiradas el 2026-12-11 por los conceptos que las cubren. */
type PlantillaDesign = 'antes-despues' | 'pizarra' | 'linea-tiempo' | 'vidrio'

/**
 * Los conceptos creativos (2026-12-11): una plantilla base por concepto, generada con nano-banana-pro
 * a partir de los anuncios ganadores que el equipo recopiló de cada uno
 * (`scripts/generar-plantillas-base-anuncios.ts`). Su casillas y su instrucción viven en `conceptos.ts`.
 */
export const CONCEPTO_IDS = [
  'antes-despues-foto', 'progresion', 'stories-pregunta', 'prensa', 'pizarra-marcador', 'ugc-texto', 'comparativa',
  'anatomica', 'resena', 'producto-titular', 'oferta-urgencia', 'ingredientes', 'comunicado', 'meme', 'espejo-empanado',
] as const
export type ConceptoId = (typeof CONCEPTO_IDS)[number]

export type PlantillaId = PlantillaDesign | ConceptoId

export interface PlantillaCatalogo {
  id: PlantillaId
  nombre: string
  /** Qué es, en una línea: lo lee el usuario en el selector. */
  descripcion: string
  /** Testimonios reales que pide la ficha (0 = ninguno). */
  testimoniosRequeridos: 0 | 1 | 2
  /** Sin oferta no tiene sentido (el titular ES la oferta): no se ofrece en "sin base", que no lleva oferta. */
  pideOferta: boolean
  condicion: string | null
  /** El PNG con la franja de oferta (o la única versión). */
  archivo: string
  /** La versión sin oferta, para un lote sin oferta o de tráfico frío. null = la plantilla no tiene oferta. */
  archivoSinOferta: string | null
  /**
   * Retirada del selector y de los ángulos, pero sigue resolviendo: los lotes viejos la nombran y
   * "ajustar" o "2 más de este ángulo" vuelven a usarla.
   */
  retirada?: boolean
}

// La miniatura de un concepto es UNA de sus variantes (`MINIATURA`); el anuncio se arma sobre la que
// elige el director (`variantes.ts`).
const c = (id: ConceptoId, nombre: string, descripcion: string, extra: Partial<PlantillaCatalogo> = {}): PlantillaCatalogo => ({
  id, nombre, descripcion, testimoniosRequeridos: 0, pideOferta: false, condicion: null, archivo: archivoVariante(`${id}-${MINIATURA[id]}`), archivoSinOferta: null, ...extra,
})

/** En el orden en que se muestran. */
export const CATALOGO: readonly PlantillaCatalogo[] = [
  c('antes-despues-foto', 'Antes y después', 'La misma zona, partida al medio: el problema y el resultado.'),
  c('progresion', 'Progresión en el tiempo', 'La misma persona en tres momentos, con el bloque de oferta.'),
  c('stories-pregunta', 'Caja de preguntas', 'Una historia que responde la duda de un seguidor con el producto en mano.'),
  c('prensa', 'Nota de prensa', 'Una nota con formato de noticia, firmada por tu marca y marcada como publicidad.'),
  c('pizarra-marcador', 'Pizarra', 'El problema y los beneficios escritos a mano en una pizarra.'),
  c('ugc-texto', 'UGC con texto', 'Una foto casera usando el producto, con el gancho sobreimpreso.'),
  c('comparativa', 'Nosotros vs. ellos', 'Tu producto contra las alternativas, punto por punto.'),
  c('anatomica', 'Ilustración anatómica', 'Explica la causa del problema sobre una ilustración del cuerpo.'),
  c('resena', 'Reseña de cliente', 'Un testimonio real de la ficha, en una tarjeta sobre la foto del producto.', { testimoniosRequeridos: 1, condicion: 'Pide un testimonio real' }),
  c('producto-titular', 'Producto con titular', 'El producto de protagonista y un titular corto.'),
  c('oferta-urgencia', 'Oferta y urgencia', 'La oferta en grande, con el producto y los sellos de confianza.', { pideOferta: true, condicion: 'Pide una oferta' }),
  c('ingredientes', 'Beneficios e ingredientes', 'El producto al centro, rodeado de lo que lleva o lo que hace.'),
  c('comunicado', 'Carta o comunicado', 'Un comunicado de la marca, todo en texto.'),
  c('meme', 'Meme', 'Dos viñetas: la alternativa que no funciona contra tu producto.'),
  c('espejo-empanado', 'Espejo empañado', 'Dos testimonios reales escritos con el dedo en el espejo empañado del baño.', { testimoniosRequeridos: 2, condicion: 'Pide dos testimonios reales' }),
  // Retiradas el 2026-12-11: las cubren "Espejo empañado", "Antes y después", "Pizarra" y "Progresión en el tiempo".
  { id: 'vidrio', nombre: 'Vidrio empañado', descripcion: '', testimoniosRequeridos: 2, pideOferta: false, condicion: 'Pide dos testimonios reales', archivo: 'vidrio.png', archivoSinOferta: null, retirada: true },
  { id: 'antes-despues', nombre: 'Antes → después', descripcion: '', testimoniosRequeridos: 0, pideOferta: false, condicion: null, archivo: 'antes-despues.png', archivoSinOferta: 'antes-despues-sin-oferta.png', retirada: true },
  { id: 'pizarra', nombre: 'Pizarra comparativa', descripcion: '', testimoniosRequeridos: 0, pideOferta: false, condicion: null, archivo: 'pizarra.png', archivoSinOferta: null, retirada: true },
  { id: 'linea-tiempo', nombre: 'Línea de tiempo + oferta', descripcion: '', testimoniosRequeridos: 1, pideOferta: false, condicion: 'Pide una cita real de cliente', archivo: 'linea-tiempo.png', archivoSinOferta: 'linea-tiempo-sin-oferta.png', retirada: true },
]

/** Las que se ofrecen hoy (el selector y los ángulos). */
export const VIGENTES = CATALOGO.filter((p) => !p.retirada)
export const esConceptoId = (v: unknown): v is ConceptoId => (CONCEPTO_IDS as readonly unknown[]).includes(v)

export const esPlantillaId = (v: unknown): v is PlantillaId => CATALOGO.some((p) => p.id === v)
export const plantillaDelCatalogo = (id: string) => CATALOGO.find((p) => p.id === id) ?? null

/** El nombre que se muestra del formato de un ángulo: el de su plantilla, o "Formato libre". */
export const nombreDeFormato = (plantillaId: string | null) => (plantillaId && plantillaDelCatalogo(plantillaId)?.nombre) || 'Formato libre'

/** La URL pública de un PNG del catálogo. `base` = la URL del proyecto de Supabase. */
export function urlPlantilla(archivo: string, base: string | undefined = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL): string {
  return `${(base ?? '').replace(/\/$/, '')}/storage/v1/object/public/ad-uploads/anuncios-plantillas/${archivo}?v=${PLANTILLAS_VERSION}`
}

/** Las plantillas que la ficha puede usar: las que no piden más testimonios de los que tiene. */
export const disponiblesPara = (testimonios: number) => VIGENTES.filter((p) => p.testimoniosRequeridos <= testimonios)
