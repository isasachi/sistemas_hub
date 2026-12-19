// Punto único que arranca los workflows del Clonador de Product Page (`workflow/api`).
import { start } from 'workflow/api'
import type { LanzamientoClonador } from './sesiones'
import {
  analisisClonadorWorkflow,
  generacionClonadorWorkflow,
  regenerarAssetClonadorWorkflow,
} from './workflows'

export async function lanzar(l: LanzamientoClonador): Promise<string> {
  const run =
    l.tipo === 'analisis'
      ? await start(analisisClonadorWorkflow, [l.id])
      : l.tipo === 'generar'
        ? await start(generacionClonadorWorkflow, [l.id, l.owner])
        : await start(regenerarAssetClonadorWorkflow, [l.id, l.assetId, l.instruccion, l.owner])
  return run.runId
}
