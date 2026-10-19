// El ÚNICO sitio que arranca los workflows de video. `sesiones.ts` dice QUÉ lanzar; esto lo traduce
// a `start()`. Separado para que `sesiones.ts` se pruebe sin el runtime del SDK.
//
// ⚠️ `start()` vuelve en cuanto el run quedó encolado: no espera a que termine nada.
import { start } from 'workflow/api'
import type { LanzamientoVideo } from './sesiones'
import { adaptarWorkflow, analisisWorkflow, avatarWorkflow, sondeoWorkflow } from './workflows'

export async function lanzar(l: LanzamientoVideo): Promise<string> {
  const run =
    l.tipo === 'analisis' ? await start(analisisWorkflow, [l.id])
    : l.tipo === 'avatar' ? await start(avatarWorkflow, [l.id])
    : l.tipo === 'adaptar' ? await start(adaptarWorkflow, [l.id])
    : await start(sondeoWorkflow, [l.id])
  return run.runId
}
