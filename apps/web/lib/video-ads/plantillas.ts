// El CATÁLOGO de plantillas de video (2026-12-15, decisión del dueño: "un sistema de plantillas así
// como en anuncios"). Una plantilla es un VIDEO DE REFERENCIA CURADO: el equipo lo hace con este
// mismo pipeline (`scripts/generar-plantillas-video.ts`), se desglosa UNA vez y el usuario lo elige en
// vez de subir el suyo. Elegirlo arranca la sesión con la referencia ya desglosada: sin esperar el
// análisis y sin pagarlo. Subir una referencia propia sigue igual.
//
// Módulo PURO (lo lee la vista): solo metadatos. El video, el póster y el desglose viven en el bucket,
// en `video-plantillas/<id>.{mp4,jpg,forense.json}`, y `PLANTILLAS_VIDEO_VERSION` los cachea.

export const PLANTILLA_VIDEO_IDS = ['esqueleto-timeline', 'broll-producto', 'producto-habla', 'ugc', 'motion-graphics'] as const
export type PlantillaVideoId = (typeof PLANTILLA_VIDEO_IDS)[number]

export interface PlantillaVideo {
  id: PlantillaVideoId
  nombre: string
  /** Lo que ve el usuario en la tarjeta: qué es y cómo se ve. */
  descripcion: string
  /** Cuándo conviene: la ayuda para elegir. */
  cuando: string
  /** El nombre con el que queda la referencia en la sesión. */
  nombreReferencia: string
}

export const PLANTILLAS_VIDEO: readonly PlantillaVideo[] = [
  {
    id: 'esqueleto-timeline',
    nombre: 'Esqueleto timeline',
    descripcion: 'La misma persona cuenta su avance día a día, del problema al resultado, con el producto como hilo.',
    cuando: 'Productos de uso continuo cuyo resultado se nota con los días.',
    nombreReferencia: 'Plantilla · Esqueleto timeline',
  },
  {
    id: 'broll-producto',
    nombre: 'B-roll de producto',
    descripcion: 'Planos cerrados del producto en uso, con voz en off: textura, detalle y el momento en que sirve.',
    cuando: 'Productos que se venden por cómo se ven y se sienten.',
    nombreReferencia: 'Plantilla · B-roll de producto',
  },
  {
    id: 'producto-habla',
    nombre: 'Producto que habla',
    descripcion: 'El producto o sus componentes cobran vida y le hablan a quien mira, en animación 3D.',
    cuando: 'Para un gancho distinto en el feed, sobre todo con ingredientes o piezas que explicar.',
    nombreReferencia: 'Plantilla · Producto que habla',
  },
  {
    id: 'ugc',
    nombre: 'UGC',
    descripcion: 'Una persona real lo recomienda a cámara desde su casa, como a una amiga.',
    cuando: 'El formato de confianza para casi cualquier producto.',
    nombreReferencia: 'Plantilla · UGC',
  },
  {
    id: 'motion-graphics',
    nombre: 'Motion graphics',
    descripcion: 'El producto sobre fondos de color con formas y piezas animadas, y voz en off.',
    cuando: 'Productos con partes o funciones que se explican mejor mostrándolas.',
    nombreReferencia: 'Plantilla · Motion graphics',
  },
]

export const esPlantillaVideoId = (x: string): x is PlantillaVideoId => (PLANTILLA_VIDEO_IDS as readonly string[]).includes(x)
export const plantillaVideoDe = (id: string) => PLANTILLAS_VIDEO.find((p) => p.id === id) ?? null

/** Bump al regenerar los archivos: rompe el caché del CDN de Storage. */
export const PLANTILLAS_VIDEO_VERSION = '2026-12-15'
/** La carpeta del bucket (`ad-uploads`). */
export const CARPETA_PLANTILLAS_VIDEO = 'video-plantillas'
