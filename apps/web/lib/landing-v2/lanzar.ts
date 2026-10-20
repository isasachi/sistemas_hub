// El ÚNICO sitio que arranca los workflows de landing. `landings.ts` dice QUÉ lanzar; esto lo traduce
// a `start()`. Separado para que `landings.ts` se pruebe sin el runtime del SDK.
//
// ⚠️ `start()` vuelve en cuanto el run quedó encolado: no espera a que se genere nada.
import { start } from 'workflow/api'
import type { Lanzamiento } from './landings'
import { analisisWorkflow, seccionWorkflow } from './workflows'

export async function lanzar(l: Lanzamiento): Promise<string> {
  const run = l.tipo === 'analisis'
    ? await start(analisisWorkflow, [l.landingId, l.firma])
    : await start(seccionWorkflow, [l.landingId, l.seccion, l.pedido, l.owner])
  return run.runId
}
