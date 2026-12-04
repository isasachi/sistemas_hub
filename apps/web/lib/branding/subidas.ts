// Las imágenes que el usuario sube en Branding, que NO son fotos de la ficha:
//   · el ENVASE del modo marca nueva (opcional): de él sale solo el FORMATO —la forma, las proporciones,
//     el tipo de envase, el cierre y el material—, nunca su etiqueta ni su marca (`promptMockup`);
//   · la foto del producto de REFERENCIA del modo rebranding: de ella sale todo menos el nombre.
//
// ⚠️ NO SE GUARDAN EN LA FICHA, a propósito: anuncios y video usan las fotos subidas de la ficha como
// "el producto del usuario", y un envase o un producto con la marca de otro terminaría en sus anuncios.
// Viven en su propia carpeta del bucket y solo las leen los pasos de Branding.
import { randomUUID } from 'node:crypto'
import { createSignedUpload } from '@/lib/storage'

const TIPOS = ['image/jpeg', 'image/png', 'image/webp'] as const
export type TipoSubida = (typeof TIPOS)[number]
export const esTipoSubida = (t: unknown): t is TipoSubida => TIPOS.includes(t as TipoSubida)

/** Carpeta del bucket donde el navegador sube las imágenes de Branding de un usuario. */
const carpeta = (userId: string) => `branding-subidas/${userId}`

/** Firma la subida directa al bucket (el body de una función de Vercel no pasa de 4.5 MB). */
export async function firmarSubida(userId: string, tipo: TipoSubida) {
  const { signedUrl, publicUrl } = await createSignedUpload(carpeta(userId), randomUUID(), tipo)
  return { subida: signedUrl, url: publicUrl }
}

/**
 * ¿La URL es una imagen que subió ESTE usuario a su carpeta de Branding? El servidor baja la imagen
 * para mandarla al modelo: aceptar cualquier URL sería bajar lo que el cliente pida.
 */
export function esSubidaDe(url: string, userId: string): boolean {
  try {
    const u = new URL(url)
    const base = new URL(process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? '')
    return u.protocol === 'https:' && u.host === base.host && u.pathname.includes(`/ad-uploads/${carpeta(userId)}/`)
  } catch {
    return false
  }
}
