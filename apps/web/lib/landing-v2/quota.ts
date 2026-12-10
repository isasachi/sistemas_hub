// Cuota y créditos de landing v2: los del hub (`lib/gen-quota.ts` + `lib/credits.ts`).
//
// - Render y revisión de sección: kind `landing-section:v2-<id>`. El prefijo `landing-section`
//   cobra 1 crédito por imagen. Desde 2026-11-23 los créditos son el ÚNICO límite (ver
//   `gen-quota.ts`): el servidor ya no impone "1 gen + 3 cambios por sección"; ese tope solo lo
//   pinta la vista (`INTENTOS_POR_SECCION`).
// - Turno del chat: `landing-v2-chat` (sin crédito). Se registra para que el costo se vea en el
//   panel de consumo; como todo el texto del hub, ya no tiene tope.
//
// El `owner` se resuelve ANTES de abrir el stream del chat y se pasa: dentro del stream las cookies
// de la request ya no son confiables (mismo motivo que el stream de branding, ver `CreditOwner`).
import { checkGenQuota, recordGenQuota } from '@/lib/gen-quota'
import type { CreditOwner } from '@/lib/credits'
import type { SectionId } from './catalog'

export interface Ctx {
  userId: string
  owner: CreditOwner | null
}

export const sectionKind = (id: SectionId) => `landing-section:v2-${id}`
export const CHAT_KIND = 'landing-v2-chat'

export class QuotaError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

/** Gate antes de gastar. Lanza `QuotaError` con el mensaje en español de `gen-quota`. */
export async function gate(kind: string, ctx: Ctx): Promise<void> {
  const { blocked } = await checkGenQuota(kind, ctx.owner)
  if (!blocked) return
  const body = await blocked.json().catch(() => ({})) as { error?: string }
  throw new QuotaError(body.error ?? 'Llegaste al límite de generaciones.', blocked.status)
}

export const record = (sessionId: string, kind: string, ctx: Ctx) => recordGenQuota(sessionId, kind, ctx.userId)
