// "Rellenar desde la página del producto" (editor de la ficha, 2026-11-13): el usuario pega la URL
// de la página de un producto y en unos segundos tiene nombre, problema, beneficios, público y fotos
// para revisar. Es el mismo trabajo que hace el worker con la tienda del anunciante para las fichas
// que nacen del buscador (`apps/worker/scripts/completar-fichas.ts`), pero a pedido y al instante:
//
// - LEE con el lector compartido (`@ph/shared/tienda`): Shopify por su `.js`, si no JSON-LD y Open
//   Graph; con la protección contra IPs privadas comprobada al conectar y los redirects a mano.
//   ⚠️ Acá la URL la escribe EL USUARIO: esa protección es lo que impide que el server le pegue a
//   la red interna. No la saltees con un `fetch` propio.
// - REDACTA con el par de texto del hub (AI SDK) y VERIFICA con el mismo criterio que el worker
//   (`@ph/shared/redaccion-ficha`): el nombre tiene que salir de lo que se leyó.
// - COPIA las fotos a nuestro Storage: la ficha solo acepta URLs propias (`esUrlDeStorage`).
//
// No guarda nada: devuelve la lectura y el editor la aplica a los campos (el usuario guarda).
// No gasta créditos. Los testimonios NO se rellenan: son de clientes reales (ver `Ficha.testimonios`).
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { verificarRedaccion, limpiarNombre, type EntradaRedaccion } from '@ph/shared/redaccion-ficha'
import { leerTienda, traer, type ResultadoTienda } from '@ph/shared/tienda'
import { structured } from '@/lib/ai-sdk'
import type { PaginaLeida } from '@/lib/client/ports/core'
import { uploadToStorage } from '@/lib/storage'

const SYSTEM = fs.readFileSync(path.join(process.cwd(), 'lib/prompts/ficha-desde-pagina.md'), 'utf-8')

const MAX_FOTOS = 4
const MAX_BYTES_FOTO = 8_000_000
// Menos que esto es un ícono o una miniatura, no una foto de producto.
const MIN_BYTES_FOTO = 8_000
const TIPOS = ['image/jpeg', 'image/png', 'image/webp']

export class PaginaError extends Error {
  constructor(message: string, readonly status = 422) {
    super(message)
  }
}

type Motivo = Extract<ResultadoTienda, { ok: false }>['motivo']

/** Por qué no se pudo leer, en palabras del usuario. */
export const MENSAJE_SIN_PAGINA: Record<Motivo, string> = {
  sin_url: 'Pega el enlace de la página del producto.',
  no_web: 'Ese enlace no es válido. Pega la dirección completa de la página del producto (empieza con https://).',
  whatsapp: 'Ese enlace es de WhatsApp. Pega el de la página donde se vende el producto.',
  red_social: 'Ese enlace es de una red social. Pega el de la página donde se vende el producto.',
  app: 'Ese enlace es de una tienda de apps. Pega el de la página donde se vende el producto.',
  inaccesible: 'Esa página no se dejó leer: puede estar caída o bloquear lectores automáticos. Prueba con otra página del mismo producto o llena la ficha a mano.',
  sin_producto: 'En esa página no encontramos un producto. Pega el enlace de la página del producto, no el de la tienda.',
}

// Todo en `required` (contrato del AI SDK: ver `agents/anuncios.md`, "Arquitectura"). Cada regla va
// en la descripción de SU campo: una regla lejos de su campo es una sugerencia.
const Redaccion = z.object({
  nombre: z.string().describe('Nombre GENÉRICO del producto, de 2 a 6 palabras: qué es y para qué sirve, con las palabras que usa la página. Sin la marca de la tienda ni del fabricante, sin emojis, sin promociones.'),
  problema: z.string().describe('El problema o deseo principal que resuelve, contado desde lo que vive el comprador. Una frase de máximo 25 palabras.'),
  beneficios: z.array(z.string()).describe('Entre 3 y 5 beneficios que la página promete. Cada uno una frase de máximo 12 palabras con un resultado concreto, no una característica técnica.'),
  publico: z.string().describe('Quién lo compra: edad aproximada, situación y motivo, en una frase de máximo 25 palabras. Si la página no lo dice, dedúcelo del problema.'),
})

/** Copia las fotos de la página a `fichas/<usuario>/pagina-<hash>/`. Las que fallan se saltan. */
async function copiarFotos(userId: string, url: string, imagenes: string[]): Promise<string[]> {
  const carpeta = `fichas/${userId}/pagina-${createHash('sha1').update(url).digest('hex').slice(0, 12)}`
  const out: string[] = []
  for (const img of imagenes) {
    if (out.length >= MAX_FOTOS) break
    const r = await traer(img, { maxBytes: MAX_BYTES_FOTO, aceptar: (t) => TIPOS.some((k) => t.startsWith(k)) })
    if (!r || r.cuerpo.byteLength < MIN_BYTES_FOTO) continue
    const tipo = TIPOS.find((k) => r.tipo.startsWith(k))!
    try {
      out.push(await uploadToStorage(carpeta, r.cuerpo, tipo, String(out.length + 1)))
    } catch (e) {
      console.warn('[fichas/pagina] foto no subida:', e instanceof Error ? e.message : e)
    }
  }
  return out
}

export async function leerPagina(userId: string, url: string, nicho: string | null): Promise<PaginaLeida> {
  const r = await leerTienda(url.trim())
  if (!r.ok) throw new PaginaError(MENSAJE_SIN_PAGINA[r.motivo])

  const entrada: EntradaRedaccion = {
    tienda: r.lectura,
    url: r.url,
    nicho: nicho ?? 'sin nicho',
    anuncio: { nombre: null, titulo: null, cuerpo: null },
  }
  const mensaje = [
    `Nicho: ${entrada.nicho}`,
    `URL del producto: ${r.url}`,
    `Nombre en la página: ${r.lectura.nombre}`,
    `Texto de la página:\n${r.lectura.texto}`,
  ].join('\n\n')

  // Las fotos y la redacción no dependen una de otra.
  const [fotos, redaccion] = await Promise.all([
    copiarFotos(userId, r.url, r.lectura.imagenes),
    structured({ name: 'ficha_desde_pagina', schema: Redaccion, system: SYSTEM, content: [{ type: 'text', text: mensaje }] })
      .then(({ output }) => verificarRedaccion(output, entrada))
      .catch((e) => {
        // Sin redacción igual sirven el nombre de la página y las fotos (como en el worker).
        console.warn('[fichas/pagina] redacción fallida:', e instanceof Error ? e.message : e)
        return null
      }),
  ])

  const nombre = redaccion?.nombre || limpiarNombre(r.lectura.nombre) || null
  if (!nombre && !fotos.length) throw new PaginaError(MENSAJE_SIN_PAGINA.sin_producto)
  return {
    url: r.url,
    nombre,
    problema: redaccion?.problema || null,
    beneficios: redaccion?.beneficios ?? [],
    publico: redaccion?.publico || null,
    fotos: fotos.map((u) => ({ url: u, origen: 'tienda' as const })),
  }
}
