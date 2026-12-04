// El ÚNICO sitio que arranca los workflows de branding. `marcas.ts` dice QUÉ lanzar; esto lo traduce
// a `start()`. Separado para que `marcas.ts` se pruebe sin el runtime del SDK.
//
// ⚠️ `start()` vuelve en cuanto el run quedó encolado: no espera a que se genere nada.
import { start } from 'workflow/api'
import type { LanzamientoMarca } from './marcas'
import { direccionWorkflow, logosWorkflow, piezasWorkflow, rebrandingWorkflow } from './workflows'

export async function lanzar(l: LanzamientoMarca): Promise<string> {
  const run =
    l.tipo === 'direccion' ? await start(direccionWorkflow, [l.marcaId, l.owner])
    : l.tipo === 'logos' ? await start(logosWorkflow, [l.marcaId, l.logos, l.ronda, l.owner])
    : l.tipo === 'piezas' ? await start(piezasWorkflow, [l.marcaId, l.logoId, l.foto, l.owner])
    : await start(rebrandingWorkflow, [l.id, l.owner])
  return run.runId
}
