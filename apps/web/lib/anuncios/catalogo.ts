// El catálogo de plantillas del generador de anuncios: QUÉ hay y dónde está su imagen.
//
// Módulo HOJA y puro (sin imports de servidor): lo leen la vista, el adaptador simulado y el
// servidor. Lo que el modelo necesita de cada plantilla (sus casillas, su dirección de arte, cómo
// se arma la instrucción de imagen) vive en `plantillas.ts`, que es solo de servidor.
//
// Cada plantilla salió de un anuncio ganador real, rediseñada en el canvas de Claude Design
// "Plantillas de anuncios" (https://claude.ai/artifact/6Tnf85BsoJ58NACxGiou68) sin la marca del
// original y con las casillas a la vista ("[PROBLEMA]"). La MISMA imagen exportada es la miniatura
// del catálogo y la referencia que ve el modelo de imagen. Ver `scripts/seed-anuncios-plantillas.ts`.

/** Se sube al volver a sembrar las imágenes: el path no cambia y el CDN sirve la vieja. */
export const PLANTILLAS_VERSION = '2026-10-16'

export type PlantillaId = 'antes-despues' | 'pizarra' | 'linea-tiempo' | 'vidrio'

export interface PlantillaCatalogo {
  id: PlantillaId
  nombre: string
  /** Testimonios reales que pide la ficha (0 = ninguno). */
  testimoniosRequeridos: 0 | 1 | 2
  condicion: string | null
  /** El PNG con la franja de oferta (o la única versión). */
  archivo: string
  /** La versión sin oferta, para un lote sin oferta o de tráfico frío. null = la plantilla no tiene oferta. */
  archivoSinOferta: string | null
}

/** En el orden en que se muestran. */
export const CATALOGO: readonly PlantillaCatalogo[] = [
  { id: 'antes-despues', nombre: 'Antes → después', testimoniosRequeridos: 0, condicion: null, archivo: 'antes-despues.png', archivoSinOferta: 'antes-despues-sin-oferta.png' },
  { id: 'pizarra', nombre: 'Pizarra comparativa', testimoniosRequeridos: 0, condicion: null, archivo: 'pizarra.png', archivoSinOferta: null },
  { id: 'linea-tiempo', nombre: 'Línea de tiempo + oferta', testimoniosRequeridos: 1, condicion: 'Pide una cita real de cliente', archivo: 'linea-tiempo.png', archivoSinOferta: 'linea-tiempo-sin-oferta.png' },
  { id: 'vidrio', nombre: 'Vidrio empañado', testimoniosRequeridos: 2, condicion: 'Pide dos testimonios reales', archivo: 'vidrio.png', archivoSinOferta: null },
]

export const esPlantillaId = (v: unknown): v is PlantillaId => CATALOGO.some((p) => p.id === v)
export const plantillaDelCatalogo = (id: string) => CATALOGO.find((p) => p.id === id) ?? null

/** El nombre que se muestra del formato de un ángulo: el de su plantilla, o "Formato libre". */
export const nombreDeFormato = (plantillaId: string | null) => (plantillaId && plantillaDelCatalogo(plantillaId)?.nombre) || 'Formato libre'

/** La URL pública de un PNG del catálogo. `base` = la URL del proyecto de Supabase. */
export function urlPlantilla(archivo: string, base: string | undefined = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL): string {
  return `${(base ?? '').replace(/\/$/, '')}/storage/v1/object/public/ad-uploads/anuncios-plantillas/${archivo}?v=${PLANTILLAS_VERSION}`
}

/** Las plantillas que la ficha puede usar: las que no piden más testimonios de los que tiene. */
export const disponiblesPara = (testimonios: number) => CATALOGO.filter((p) => p.testimoniosRequeridos <= testimonios)
