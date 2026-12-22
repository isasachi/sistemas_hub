// Los WORKFLOWS de la herramienta nueva de branding (Workflow SDK, `"use workflow"`): orquestan los
// pasos de `pasos.ts` y nada más (corren en el sandbox del SDK, sin Node). Se lanzan desde
// `lanzar.ts` con `start()`; la vista relee la marca cada 1,5 s.
//
// ¿Por qué un workflow? El flujo viejo hacía todo en un stream de ~3 min contra los 300 s de la
// función: si la pestaña se cerraba o la función se caía, el kit quedaba a medias y cobrado. El run
// es durable y la vista no lo espera.
import type { CreditOwner } from '@/lib/credits'
import type { FotoMockup } from '../marcas'
import { analizarReferencias, fallarDireccion, fijarFotoDeFicha, generarIdentidad, generarLogo, generarPieza, generarPiezaRebranding, leerDireccion, terminar } from './pasos'

/** Referencias visuales de la ficha → board de identidad → su lectura (paleta, tipografía, concepto). */
export async function direccionWorkflow(marcaId: string, owner: CreditOwner | null) {
  'use workflow'
  try {
    await analizarReferencias(marcaId)
  } catch {
    // generarIdentidad reintenta analizar si no quedó cacheado y sigue sin bloquear si falla.
  }
  const r = await generarIdentidad(marcaId, owner)
  if (r === 'listo') {
    try {
      await leerDireccion(marcaId)
    } catch {
      await fallarDireccion(marcaId, 'No pudimos leer la paleta de tu marca. Vuelve a proponer la dirección.')
    }
  }
  await terminar(marcaId)
  return r
}

/** Una tanda de logos, en paralelo (cada uno es su paso: uno que falla no frena a los otros). */
export async function logosWorkflow(marcaId: string, logos: { id: string; opcion: number }[], ronda: number, owner: CreditOwner | null) {
  'use workflow'
  const r = await Promise.all(logos.map((l) => generarLogo(marcaId, l, ronda, owner)))
  await terminar(marcaId)
  return { listos: r.filter((x) => x === 'listo').length }
}

/** Etiqueta y mockup en paralelo; si el mockup salió, pasa a ser la foto de la ficha. */
export async function piezasWorkflow(marcaId: string, logoId: string, foto: FotoMockup | null, owner: CreditOwner | null) {
  'use workflow'
  const [etiqueta, mockup] = await Promise.all([
    generarPieza(marcaId, 'etiqueta', logoId, null, owner),
    generarPieza(marcaId, 'mockup', logoId, foto, owner),
  ])
  if (mockup === 'listo') await fijarFotoDeFicha(marcaId)
  await terminar(marcaId)
  return { etiqueta, mockup }
}

/**
 * Rebranding: logo, etiqueta y mockup en paralelo, cada uno su paso (uno que falla no frena a los
 * otros). No hay ficha: el mockup no pasa a ser la foto de nada.
 */
export async function rebrandingWorkflow(id: string, owner: CreditOwner | null) {
  'use workflow'
  const [logo, etiqueta, mockup] = await Promise.all([
    generarPiezaRebranding(id, 'logo', owner),
    generarPiezaRebranding(id, 'etiqueta', owner),
    generarPiezaRebranding(id, 'mockup', owner),
  ])
  await terminar(id)
  return { logo, etiqueta, mockup }
}
