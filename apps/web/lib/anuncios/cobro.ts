// Quién paga y si le alcanza. Lo usan `lotes.ts` y `referencia.ts` (por eso vive aparte: los dos
// se importan entre sí a través de esto y no directamente).
import { creditStatus, type CreditOwner } from '@/lib/credits'
import { AnunciosError } from './core'
import type { Lanzamiento } from './lanzar'

export interface Ctx {
  userId: string
  owner: CreditOwner | null
  /** Arranca un workflow. Lo inyecta la ruta (`lanzar.ts`); los tests pasan un espía. */
  lanzar: (l: Lanzamiento) => Promise<unknown>
}

/**
 * Lanza si no alcanzan `n` créditos. Solo COMPRUEBA: el cobro es por anuncio terminado (cada pieza
 * vuelve a pasar por `checkGenQuota` antes de generar). Sin sesión no se genera, mismo criterio que
 * `checkCredits`.
 */
export async function exigirCreditos(owner: CreditOwner | null, n: number): Promise<void> {
  if (!owner) {
    if (process.env.AUTH_DISABLED === 'true') return
    throw new AnunciosError('Inicia sesión para generar anuncios.', 401)
  }
  const { restantes } = await creditStatus(owner.userId, owner.access)
  if (restantes < n)
    throw new AnunciosError(
      restantes === 0
        ? 'Te quedaste sin créditos este mes. Mejora tu plan o espera a que se renueven.'
        : `Te faltan créditos: necesitas ${n} y te quedan ${restantes}. Genera menos anuncios o mejora tu plan.`,
      429,
    )
}
