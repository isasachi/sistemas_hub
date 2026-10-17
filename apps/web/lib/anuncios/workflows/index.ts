// Los WORKFLOWS del generador de anuncios (Workflow SDK, `"use workflow"`): orquestan los pasos de
// `pasos.ts` y nada más. Corren en el sandbox del SDK (sin Node): todo lo que toca la base, el bucket
// o un modelo vive en un paso.
//
// ¿Por qué un workflow y no la ruta? Un lote de 4 a 9 anuncios, a ~1 min cada uno, no entra en los
// 300 s de una función de Vercel. El run es durable: cada paso queda en su log y, si la función se
// cae, retoma desde el último paso terminado sin volver a pagar lo hecho. La vista no espera al
// run: relee el lote (`GET /lotes/:id`) cada 2 s.
//
// Se lanzan desde `lanzar.ts` con `start()`.
import { ajustarPieza, generarPieza, marcarError, pasoReferencia, prepararInsumos, redactar } from './pasos'
import type { CreditOwner } from '@/lib/credits'

/** Un grupo de piezas que se redactan juntas: el lote de plantilla entero, o un ángulo. */
export interface Grupo {
  anguloId: string | null
  piezaIds: string[]
}

/** Cuántas imágenes se piden a la vez. Más ahoga el rate limit del modelo y no acorta el lote. */
const EN_PARALELO = 3

/**
 * Lote (o "2 más de este ángulo"): insumos → redacción por grupo → imágenes de a 3. Lo que falla en
 * la preparación o en la redacción deja sus piezas en error (sin cobrar); una imagen que falla no
 * frena a las demás.
 */
export async function loteWorkflow(loteId: string, grupos: Grupo[], owner: CreditOwner | null) {
  'use workflow'
  const todas = grupos.flatMap((g) => g.piezaIds)
  try {
    await prepararInsumos(loteId)
  } catch {
    await marcarError(todas, 'No pudimos leer la foto del producto de la ficha. No se cobró: revisa la foto y vuelve a generar.')
    return { listos: 0, errores: todas.length }
  }

  const redactadas = await Promise.all(
    grupos.map(async (g) => {
      try {
        await redactar(loteId, g.piezaIds, g.anguloId)
        return g.piezaIds
      } catch {
        await marcarError(g.piezaIds, 'No pudimos escribir el copy de este anuncio. No se cobró: vuelve a generarlo.')
        return []
      }
    }),
  )

  const cola = redactadas.flat()
  let listos = 0
  for (let i = 0; i < cola.length; i += EN_PARALELO) {
    const tanda = await Promise.all(cola.slice(i, i + EN_PARALELO).map((id) => generarPieza(id, owner)))
    listos += tanda.filter((r) => r === 'listo').length
  }
  return { listos, errores: todas.length - listos }
}

/** Ajuste de una pieza de plantilla o sin base. */
export async function ajusteWorkflow(piezaId: string, instruccion: string, owner: CreditOwner | null) {
  'use workflow'
  return ajustarPieza(piezaId, instruccion, owner)
}

/** Modo referencia: el anuncio (instruccion null) o un ajuste. */
export async function referenciaWorkflow(loteId: string, piezaId: string, instruccion: string | null, owner: CreditOwner | null) {
  'use workflow'
  return pasoReferencia(loteId, piezaId, instruccion, owner)
}
