// El ÚNICO sitio que arranca los workflows de anuncios. La lógica de negocio (`lotes.ts`) dice QUÉ
// lanzar; esto lo traduce a `start()`. Separado para que `lotes.ts` se pruebe sin el runtime del SDK.
//
// ⚠️ `start()` vuelve en cuanto el run quedó encolado: no espera a que se genere nada.
import { start } from 'workflow/api'
import type { CreditOwner } from '@/lib/credits'
import { ajusteWorkflow, loteWorkflow, referenciaWorkflow, type Grupo } from './workflows'

export type Lanzamiento =
  | { tipo: 'lote'; loteId: string; grupos: Grupo[]; owner: CreditOwner | null }
  | { tipo: 'ajuste'; piezaId: string; instruccion: string; owner: CreditOwner | null }
  | { tipo: 'referencia'; loteId: string; piezaId: string; instruccion: string | null; owner: CreditOwner | null }

export async function lanzar(l: Lanzamiento): Promise<string> {
  const run =
    l.tipo === 'lote' ? await start(loteWorkflow, [l.loteId, l.grupos, l.owner])
    : l.tipo === 'ajuste' ? await start(ajusteWorkflow, [l.piezaId, l.instruccion, l.owner])
    : await start(referenciaWorkflow, [l.loteId, l.piezaId, l.instruccion, l.owner])
  return run.runId
}
