// "Rellenar desde una foto o descripción" (editor de la ficha, 2026-11-13): el caso sin producto del
// buscador y sin enlace. El usuario sube una foto de su producto, escribe una frase, o las dos, y el
// par de texto del hub (con visión) redacta nombre, problema, beneficios y público para revisar.
//
// A diferencia de la página (`pagina.ts`) no hay texto de una tienda contra el cual verificar: el
// modelo DEDUCE. Por eso lo que vuelve llega marcado para revisar en el editor, el prompt prohíbe
// curas y cifras que nadie dio, y el código limpia el nombre y aplica los largos de la ficha.
//
// La foto ya está en NUESTRO Storage (la subió el usuario con `subirFoto`): se comprueba que sea de
// su carpeta antes de bajarla, y vuelve como foto propia (`subida`) de la ficha. No gasta créditos.
// Los testimonios NO se redactan: son de clientes reales (ver `Ficha.testimonios`).
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { limpiarNombre } from '@ph/shared/redaccion-ficha'
import { structured } from '@/lib/ai-sdk'
import { isFlagged } from '@/lib/branding/moderation'
import type { RellenoFicha } from '@/lib/client/ports/core'
import { fetchAsBuffer } from '@/lib/storage'
import { esUrlDeStorage } from './db'

const SYSTEM = fs.readFileSync(path.join(process.cwd(), 'lib/prompts/ficha-desde-producto.md'), 'utf-8')

export const DESCRIPCION_MAX = 300

export class RedaccionError extends Error {
  constructor(message: string, readonly status = 422) {
    super(message)
  }
}

/** ¿Es una foto que este usuario subió a su ficha (`fichas/<usuario>/…` de nuestro Storage)? */
export function esFotoDeFichaDe(url: string, userId: string): boolean {
  if (!esUrlDeStorage(url)) return false
  try {
    return new URL(url).pathname.includes(`/ad-uploads/fichas/${userId}/`)
  } catch {
    return false
  }
}

// Todo en `required` (contrato del AI SDK). Cada regla va en la descripción de SU campo.
const Redaccion = z.object({
  esProducto: z.boolean().describe('false si la foto no muestra un producto físico que se pueda vender (una persona, un paisaje, una captura de pantalla) Y la descripción tampoco dice qué producto es. Si es false, deja el resto vacío.'),
  nombre: z.string().describe('Nombre GENÉRICO del producto, de 2 a 6 palabras: qué es y para qué sirve. Sin marcas aunque se vean en la foto, sin emojis, sin promociones.'),
  problema: z.string().describe('El problema o deseo principal que resuelve, contado desde lo que vive el comprador. Una frase de máximo 25 palabras.'),
  beneficios: z.array(z.string()).describe('Entre 3 y 5 beneficios que un producto así da de verdad. Cada uno una frase de máximo 12 palabras con un resultado concreto, no una característica técnica. Sin curas, sin resultados médicos garantizados, sin cifras que no te dieron.'),
  publico: z.string().describe('Quién lo compra: edad aproximada, situación y motivo, en una frase de máximo 25 palabras.'),
})

const frase = (s: string, max: number) => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`
}

/** Lo que devolvió el modelo → lo que entra al editor: limpio y con los largos de la ficha. */
export function rellenoDe(out: z.infer<typeof Redaccion>, fotoUrl: string | null): RellenoFicha {
  if (!out.esProducto) {
    throw new RedaccionError('En la foto no reconocimos un producto. Sube una foto del producto o escribe qué es.')
  }
  return {
    nombre: limpiarNombre(out.nombre) || null,
    problema: frase(out.problema, 400) || null,
    beneficios: [...new Set(out.beneficios.map((b) => frase(b, 200)).filter(Boolean))].slice(0, 5),
    publico: frase(out.publico, 300) || null,
    fotos: fotoUrl ? [{ url: fotoUrl, origen: 'subida' }] : [],
  }
}

export async function redactarFicha(
  userId: string,
  input: { fotoUrl: string | null; descripcion: string | null; nicho: string | null },
): Promise<RellenoFicha> {
  const descripcion = input.descripcion?.replace(/\s+/g, ' ').trim().slice(0, DESCRIPCION_MAX) || null
  const fotoUrl = input.fotoUrl || null
  if (!fotoUrl && !descripcion) throw new RedaccionError('Sube una foto del producto o escribe qué es.', 400)
  if (fotoUrl && !esFotoDeFichaDe(fotoUrl, userId)) throw new RedaccionError('Esa foto no se subió desde el hub. Vuelve a subirla.', 400)
  // Gratis y antes de pagar texto que el motor rechazaría igual.
  if (descripcion && (await isFlagged(descripcion))) throw new RedaccionError('Esa descripción no se puede usar. Escríbela de otra forma.', 400)

  const texto = [
    input.nicho ? `Nicho: ${input.nicho}` : null,
    descripcion ? `Lo que dice el emprendedor de su producto: ${descripcion}` : 'El emprendedor no escribió una descripción: redacta desde la foto.',
    fotoUrl ? 'La foto adjunta es el producto.' : 'No hay foto: redacta desde la descripción.',
  ].filter(Boolean).join('\n\n')
  const foto = fotoUrl ? await fetchAsBuffer(fotoUrl) : null
  const { output } = await structured({
    name: 'ficha_desde_producto', schema: Redaccion, system: SYSTEM,
    content: foto
      ? [{ type: 'image', image: foto.buffer, mediaType: foto.mimeType }, { type: 'text', text: texto }]
      : [{ type: 'text', text: texto }],
  })
  return rellenoDe(output, fotoUrl)
}
