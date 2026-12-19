// El CATÁLOGO de plantillas de video (2026-12-15, decisión del dueño: "un sistema de plantillas así
// como en anuncios"). Una plantilla es un VIDEO DE REFERENCIA CURADO: el equipo lo hace con este
// mismo pipeline (`scripts/generar-plantillas-video.ts`), se desglosa UNA vez y el usuario lo elige en
// vez de subir el suyo. Elegirlo arranca la sesión con la referencia ya desglosada: sin esperar el
// análisis y sin pagarlo. Subir una referencia propia sigue igual.
//
// Módulo PURO (lo lee la vista): solo metadatos y blueprint de formato. El video, el póster y el
// desglose viven en el bucket, en `video-plantillas/<id>.{mp4,jpg,forense.json}`, y
// `PLANTILLAS_VIDEO_VERSION` los cachea.
import type { EstiloVisual } from './storyboard'

export const PLANTILLA_VIDEO_IDS = ['esqueleto-timeline', 'broll-producto', 'producto-habla', 'ugc', 'motion-graphics'] as const
export type PlantillaVideoId = (typeof PLANTILLA_VIDEO_IDS)[number]

/**
 * ADN estructural de una plantilla (2026-12-19): guía el formato narrativo y visual
 * a groso modo, dejando libres el guion, el ángulo, la duración, los escenarios,
 * la paleta y el personaje para que cada video tenga su propia esencia.
 */
export interface BlueprintFormato {
  estilo: EstiloVisual
  modalidadVoz: 'persona_en_cuadro' | 'voz_en_off' | 'personaje_animado'
  requierePersona: boolean
  tomasMin: number
  tomasMax: number
  arcoNarrativo: readonly string[]
  lenguajeVisual: string
  ejesDeVariacion: string
}

export interface PlantillaVideo {
  id: PlantillaVideoId
  nombre: string
  /** Lo que ve el usuario en la tarjeta: qué es y cómo se ve. */
  descripcion: string
  /** Cuándo conviene: la ayuda para elegir. */
  cuando: string
  /** El nombre con el que queda la referencia en la sesión. */
  nombreReferencia: string
  /** Estructura creativa del formato (guion, escenarios y duración se crean nuevos por video). */
  blueprint: BlueprintFormato
}

export const PLANTILLAS_VIDEO: readonly PlantillaVideo[] = [
  {
    id: 'esqueleto-timeline',
    nombre: 'Esqueleto timeline',
    descripcion: 'Una figura 3D translúcida con esqueleto visible muestra la evolución día a día en el cuerpo, con voz en off.',
    cuando: 'Productos de salud, suplementos o cuidado personal cuyo efecto progresivo se entiende mejor por dentro.',
    nombreReferencia: 'Plantilla · Esqueleto timeline',
    blueprint: {
      estilo: 'animacion_3d',
      modalidadVoz: 'voz_en_off',
      requierePersona: false,
      tomasMin: 4,
      tomasMax: 6,
      arcoNarrativo: [
        'gancho_estado_inicial',
        'entrada_producto',
        'mecanismo_interno',
        'progreso_intermedio',
        'resultado_acumulado',
      ],
      lenguajeVisual: 'Animación 3D cinematográfica vertical con una figura humanoide translúcida de esqueleto anatómico visible por dentro. Encuadre siempre vertical de cintura para arriba o en detalle anatómico cercano (nunca cuerpo entero desnudo ni cápsulas sueltas).',
      ejesDeVariacion: 'Unidad temporal acorde al producto (horas, días, semanas o etapas), zona anatómica protagonista según el problema real, tonalidad del cuerpo translúcido, efecto visual interno (brillos, ondas, alivio o tensión), entorno arquitectónico e iluminación propios.',
    },
  },
  {
    id: 'broll-producto',
    nombre: 'B-roll de producto',
    descripcion: 'Planos cerrados del producto en uso, con voz en off: textura, detalle y el momento en que sirve.',
    cuando: 'Productos que se venden por cómo se ven y se sienten.',
    nombreReferencia: 'Plantilla · B-roll de producto',
    blueprint: {
      estilo: 'foto',
      modalidadVoz: 'voz_en_off',
      requierePersona: false,
      tomasMin: 4,
      tomasMax: 6,
      arcoNarrativo: [
        'gancho_sensorial',
        'detalle_diferenciador',
        'momento_de_uso',
        'cierre_lifestyle',
      ],
      lenguajeVisual: 'Fotografía real vertical en planos cerrados y planos detalle del producto en acción, admitiendo solo manos o antebrazos sin rostro. Sin personas hablando a cámara.',
      ejesDeVariacion: 'Superficies, utilería cotidiana, momento del día, iluminación y situaciones reales propias de la categoría y uso del producto.',
    },
  },
  {
    id: 'producto-habla',
    nombre: 'Producto que habla',
    descripcion: 'El producto o sus componentes cobran vida y le hablan a quien mira, en animación 3D.',
    cuando: 'Para un gancho distinto en el feed, sobre todo con ingredientes o piezas que explicar.',
    nombreReferencia: 'Plantilla · Producto que habla',
    blueprint: {
      estilo: 'animacion_3d',
      modalidadVoz: 'personaje_animado',
      requierePersona: false,
      tomasMin: 4,
      tomasMax: 5,
      arcoNarrativo: [
        'presentacion_gancho',
        'diferencial',
        'segundo_beneficio_o_ingrediente',
        'cierre_directo',
      ],
      lenguajeVisual: 'Animación 3D vertical estilizada donde el propio envase, el producto o sus ingredientes/piezas cobran vida con ojos, boca y brazos expresivos. Sin personas reales.',
      ejesDeVariacion: 'Qué objeto o componentes protagonizan el diálogo, personalidad visual, color y escala del escenario coherentes con la categoría del producto.',
    },
  },
  {
    id: 'ugc',
    nombre: 'UGC',
    descripcion: 'Una persona real lo recomienda a cámara desde su casa, como a una amiga.',
    cuando: 'El formato de confianza para casi cualquier producto.',
    nombreReferencia: 'Plantilla · UGC',
    blueprint: {
      estilo: 'foto',
      modalidadVoz: 'persona_en_cuadro',
      requierePersona: true,
      tomasMin: 4,
      tomasMax: 6,
      arcoNarrativo: [
        'gancho_conversacional',
        'revelacion_producto',
        'prueba_en_uso',
        'beneficio_u_objecion',
        'recomendacion_cierre',
      ],
      lenguajeVisual: 'Video vertical grabado en mano estilo selfie casual con teléfono, luz natural y entorno cotidiano creíble. La persona habla directo a cámara y muestra el uso real del producto.',
      ejesDeVariacion: 'Perfil y edad de la persona acordes al público objetivo, vestuario diario, escenario real donde se usa el producto (baño, cocina, oficina, gimnasio, dormitorio, exterior) y demostración concreta.',
    },
  },
  {
    id: 'motion-graphics',
    nombre: 'Motion graphics',
    descripcion: 'El producto sobre fondos de color con formas y piezas animadas, y voz en off.',
    cuando: 'Productos con partes o funciones que se explican mejor mostrándolas.',
    nombreReferencia: 'Plantilla · Motion graphics',
    blueprint: {
      estilo: 'motion_graphics',
      modalidadVoz: 'voz_en_off',
      requierePersona: false,
      tomasMin: 4,
      tomasMax: 5,
      arcoNarrativo: [
        'hero_3d',
        'despiece_mecanismo',
        'contraste_problema_solucion',
        'cierre_marca',
      ],
      lenguajeVisual: 'Motion graphics 3D vertical limpio y publicitario con el producto sobre fondos cromáticos o degradados con formas geométricas y vistas explotadas de sus componentes. Sin humanos ni texto superpuesto.',
      ejesDeVariacion: 'Paleta cromática derivada del envase y etiqueta del producto del usuario, geometrías, ritmo visual y metáforas de despiece o beneficio acordes a lo que hace el producto.',
    },
  },
]

export const esPlantillaVideoId = (x: string): x is PlantillaVideoId => (PLANTILLA_VIDEO_IDS as readonly string[]).includes(x)
export const plantillaVideoDe = (id: string) => PLANTILLAS_VIDEO.find((p) => p.id === id) ?? null

/** Identifica si una sesión viene de una plantilla del catálogo a partir de su URL pública. */
export function plantillaIdDeUrl(url: string | null | undefined): PlantillaVideoId | null {
  if (!url) return null
  const m = url.match(/\/video-plantillas\/([a-z0-9-]+)\.mp4(?:\?|$)/)
  return m && esPlantillaVideoId(m[1]) ? m[1] : null
}

/** Preferencia de duración objetivo al crear un video desde una plantilla del catálogo. */
export const VIDEO_DURACIONES = ['auto', 'corto', 'estandar', 'largo'] as const
export type VideoDuracionObjetivo = (typeof VIDEO_DURACIONES)[number]

/** Preferencia de género de voz al crear un video desde una plantilla del catálogo. */
export const VIDEO_VOCES = ['auto', 'mujer', 'varon'] as const
export type VideoVozPreferida = (typeof VIDEO_VOCES)[number]

export const leerDuracionObjetivo = (v: unknown): VideoDuracionObjetivo =>
  typeof v === 'string' && (VIDEO_DURACIONES as readonly string[]).includes(v)
    ? (v as VideoDuracionObjetivo)
    : 'auto'

export const leerVozPreferida = (v: unknown): VideoVozPreferida =>
  typeof v === 'string' && (VIDEO_VOCES as readonly string[]).includes(v)
    ? (v as VideoVozPreferida)
    : 'auto'

export interface GuiaDuracionPlantilla {
  label: string
  rangoSeg: string
  tomasMin: number
  tomasMax: number
  minSeg: number
  maxSeg: number
  guiaLocucion: string
}

export const DURACION_PLANTILLA_GUIA: Record<Exclude<VideoDuracionObjetivo, 'auto'>, GuiaDuracionPlantilla> = {
  corto: {
    label: 'Corto',
    rangoSeg: '~15–20 s',
    tomasMin: 3,
    tomasMax: 4,
    minSeg: 12,
    maxSeg: 24,
    guiaLocucion: '60 a 95 caracteres por toma, ritmo rápido y directo',
  },
  estandar: {
    label: 'Estándar',
    rangoSeg: '~25–35 s',
    tomasMin: 4,
    tomasMax: 5,
    minSeg: 21,
    maxSeg: 39,
    guiaLocucion: '90 a 135 caracteres por toma, ritmo equilibrado',
  },
  largo: {
    label: 'Largo',
    rangoSeg: '~40–50 s',
    tomasMin: 5,
    tomasMax: 6,
    minSeg: 35,
    maxSeg: 58,
    guiaLocucion: '115 a 165 caracteres por toma, desarrollo completo',
  },
}

/** Bump al regenerar los archivos: rompe el caché del CDN de Storage. */
export const PLANTILLAS_VIDEO_VERSION = '2026-12-19'
/** La carpeta del bucket (`ad-uploads`). */
export const CARPETA_PLANTILLAS_VIDEO = 'video-plantillas'
