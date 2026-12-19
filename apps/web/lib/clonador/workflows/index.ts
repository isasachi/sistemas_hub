// Workflows durables del Clonador de Product Page (Workflow SDK, `"use workflow"`).
// Sandbox sin Node: importar SOLO funciones de `./pasos` y tipos (`import type`).
import type { CreditOwner } from '@/lib/credits'
import {
  pasoAnalizar,
  pasoCerrarGeneracion,
  pasoGenerarAssets,
  pasoGenerarCodigo,
  pasoRegenerarAsset,
} from './pasos'

export async function analisisClonadorWorkflow(id: string) {
  'use workflow'
  return pasoAnalizar(id)
}

export async function generacionClonadorWorkflow(id: string, owner: CreditOwner | null) {
  'use workflow'
  // Assets y código Liquid corren en PARALELO con aislamiento estricto de columnas
  // (`assets` vs `secciones_codigo`). Liquid solo necesita los nombres deterministas
  // `clon-asset-XX.webp` del blueprint.
  const [a, c] = await Promise.all([
    pasoGenerarAssets(id, owner),
    pasoGenerarCodigo(id),
  ])
  if (a === 'error' && c === 'error') return 'error'
  return pasoCerrarGeneracion(id)
}

export async function regenerarAssetClonadorWorkflow(
  id: string,
  assetId: string,
  instruccion: string | null,
  owner: CreditOwner | null,
) {
  'use workflow'
  return pasoRegenerarAsset(id, assetId, instruccion, owner)
}
