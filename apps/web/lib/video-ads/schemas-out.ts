// Schemas "DE SALIDA" del generador de video: lo que se le pide al MODELO por el AI SDK.
//
// ⚠️ NO son los de dominio (`forensic.ts`, `template.ts`, `adapt.ts`), y no se pueden unificar.
// Aquéllos re-parsean el jsonb guardado y por eso llevan `.catch(...)`/`.optional()`: una sesión
// vieja no puede reventar el parse. El AI SDK convierte zod con `io: 'input'`, y con eso cualquier
// `.catch`/`.optional()`/`.nullish()` SACA el campo del `required` — y el modelo lo omite en
// silencio. En el forense eso es exactamente el colapso que mide `probe-forense-hechos`: `hechos`
// y la matriz de cámara eran obligatorios SOLO porque el SDK directo convertía en modo output.
//
// Acá todo va en `required`, sin `.min`/`.trim` (un fallo de validación dentro del SDK no se
// reintenta, se pierde), y lo opcional es `.nullable()`. La salida se re-parsea SIEMPRE con el
// schema de dominio, que es el que aplica los `.catch` y los `.min(1)`. `schemas-out.test.ts` lo fija.
//
// El orden de los campos es el de los schemas de dominio: el modelo los llena en ese orden.
import { z } from 'zod'
import { EdicionSchema, ManoCamaraSchema, SoporteCamaraSchema, TomaSchema } from './forensic'
import { EdicionTemplateSchema, EscenarioSchema } from './template'
import { CharacterIdentitySchema } from './character'

export { ProductScanOut } from '@/lib/anuncios/schemas'

const HechoOut = z.object({
  desde: z.number(),
  hasta: z.number(),
  texto: z.string(),
})

const CorteOut = z.object({
  n: z.number(),
  tiempo: z.string(),
  duracionSeg: z.number(),
  accion: z.string(),
  hechos: z.array(HechoOut),
  camara: z.string(),
  soporteCamara: SoporteCamaraSchema,
  movimientoCamara: z.string(),
  encuadreCamara: z.string(),
  anguloCamara: z.string(),
  manoQueGraba: ManoCamaraSchema,
  evidenciaCamara: z.string(),
  dialogo: z.string(),
  textoOverlay: z.string(),
  transicion: z.string(),
})

export const ForensicReportOut = z.object({
  duracionTotalSeg: z.number(),
  caracteresGuion: z.number(),
  guionOriginal: z.string(),
  manoQueGraba: z.string(),
  sujeto: z.string(),
  vestuario: z.string(),
  producto: z.string(),
  fondo: z.string(),
  elementosGraficos: z.string(),
  cortes: z.array(CorteOut),
  tomas: z.array(TomaSchema),
  edicion: EdicionSchema,
  resumenParaUsuario: z.string(),
})

export const TemplateDraftOut = z.object({
  locuciones: z.array(z.object({ n: z.number(), texto: z.string() })),
  escenario: EscenarioSchema,
  edicion: EdicionTemplateSchema,
  resumenParaUsuario: z.string(),
})

/** `ajustes` es opcional en el dominio (una sesión sin ajustes es lo normal): acá, `null`. */
export const SlotValuesOut = z.object({
  valores: z.array(z.object({ id: z.string(), valor: z.string() })),
  acciones: z.array(z.object({ n: z.number(), accionVisual: z.string() })),
  ajustes: z.array(z.object({
    n: z.number(),
    idHueco: z.string(),
    locucion: z.string(),
    motivo: z.string(),
  })).nullable(),
  conceptos: z.array(z.object({
    n: z.number(),
    antes: z.string(),
    ahora: z.string(),
    motivo: z.string(),
  })).nullable(),
})

export const CharacterIdentityOut = CharacterIdentitySchema
