// Los WORKFLOWS de landing (Workflow SDK, `"use workflow"`): orquestan los pasos de `pasos.ts` y
// nada más. Se lanzan desde `lanzar.ts` con `start()`; la vista relee la landing cada 2 s.
//
// ¿Por qué un workflow? Una sección es el director (gpt-5.6-sol leyendo un PDF de 25 MB, ~40-90 s) más
// el render (~15-25 s): con la ruta esperando, cerrar la pestaña o un corte dejaba la sección a
// medias. El run es durable y la vista no lo espera.
import type { CreditOwner } from '@/lib/credits'
import type { SectionId } from '../catalog'
import { pasoAnalizar, pasoSeccion } from './pasos'

export async function analisisWorkflow(landingId: string, firma: string) {
  'use workflow'
  return pasoAnalizar(landingId, firma)
}

export async function seccionWorkflow(landingId: string, seccion: SectionId, pedido: string | null, owner: CreditOwner | null) {
  'use workflow'
  return pasoSeccion(landingId, seccion, pedido, owner)
}
