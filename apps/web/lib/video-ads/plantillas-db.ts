// Dónde viven los archivos de cada plantilla de video (`plantillas.ts`): el bucket `ad-uploads`, en
// `video-plantillas/<id>.{mp4,jpg,forense.json}`, versionados para romper el caché del CDN. Solo
// servidor (lee el env de Supabase).
import type { PlantillaVideoVista } from '@/lib/client/ports/video'
import { storagePublicUrl } from '@/lib/storage'
import { CARPETA_PLANTILLAS_VIDEO, PLANTILLAS_VIDEO, PLANTILLAS_VIDEO_VERSION, type PlantillaVideoId } from './plantillas'

export function archivoPlantillaVideo(id: PlantillaVideoId, ext: 'mp4' | 'jpg' | 'forense.json'): string {
  return `${storagePublicUrl(`${CARPETA_PLANTILLAS_VIDEO}/${id}.${ext}`)}?v=${PLANTILLAS_VIDEO_VERSION}`
}

/** El catálogo como lo pinta el diálogo de la vista. */
export function plantillasVideoParaElFront(): PlantillaVideoVista[] {
  return PLANTILLAS_VIDEO.map((p) => ({
    id: p.id, nombre: p.nombre, descripcion: p.descripcion, cuando: p.cuando,
    videoUrl: archivoPlantillaVideo(p.id, 'mp4'), posterUrl: archivoPlantillaVideo(p.id, 'jpg'),
  }))
}
