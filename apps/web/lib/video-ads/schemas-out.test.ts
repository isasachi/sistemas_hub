import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { CharacterIdentityOut, ForensicReportOut, ProductScanOut, SlotValuesOut, TemplateDraftOut } from './schemas-out'
import { ForensicReportSchema } from './forensic'
import { TemplateDraftSchema } from './template'
import { SlotValuesSchema } from './adapt'
import { CharacterIdentitySchema } from './character'

// El AI SDK convierte con io:'input': un `.catch`/`.nullish()`/`.optional()` saca el campo del
// `required` y el modelo lo omite en silencio. Esto fija que NINGÚN campo quede fuera.
const faltantes = (node: unknown, path = ''): string[] => {
  if (!node || typeof node !== 'object') return []
  const n = node as { properties?: Record<string, unknown>; required?: string[]; items?: unknown; anyOf?: unknown[] }
  const propias = Object.keys(n.properties ?? {}).filter((k) => !(n.required ?? []).includes(k)).map((k) => `${path}.${k}`)
  return [
    ...propias,
    ...Object.entries(n.properties ?? {}).flatMap(([k, v]) => faltantes(v, `${path}.${k}`)),
    ...faltantes(n.items, `${path}[]`),
    ...(n.anyOf ?? []).flatMap((v) => faltantes(v, path)),
  ]
}

const claves = (node: unknown, path = ''): string[] => {
  if (!node || typeof node !== 'object') return []
  const n = node as { properties?: Record<string, unknown>; items?: unknown; anyOf?: unknown[] }
  return [
    ...Object.entries(n.properties ?? {}).flatMap(([k, v]) => [`${path}.${k}`, ...claves(v, `${path}.${k}`)]),
    ...claves(n.items, `${path}[]`),
    ...(n.anyOf ?? []).flatMap((v) => claves(v, path)),
  ]
}

describe('schemas de salida del video', () => {
  it.each([
    ['forensic_report', ForensicReportOut],
    ['template_draft', TemplateDraftOut],
    ['slot_values', SlotValuesOut],
    ['character_identity', CharacterIdentityOut],
    ['product_scan', ProductScanOut],
  ])('%s: todo campo va en required con io:input', (_n, schema) => {
    expect(faltantes(z.toJSONSchema(schema as z.ZodType, { io: 'input' }))).toEqual([])
  })

  // El de salida tiene que pedir EXACTAMENTE lo que el de dominio sabe leer: un campo que falte acá
  // el modelo no lo llena nunca, y uno de más es ruido que el dominio tira.
  it.each([
    ['forensic_report', ForensicReportOut, ForensicReportSchema],
    ['template_draft', TemplateDraftOut, TemplateDraftSchema],
    ['slot_values', SlotValuesOut, SlotValuesSchema],
    ['character_identity', CharacterIdentityOut, CharacterIdentitySchema],
  ])('%s: mismas claves que el schema de dominio', (_n, out, dominio) => {
    expect(claves(z.toJSONSchema(out as z.ZodType, { io: 'input' }))).toEqual(claves(z.toJSONSchema(dominio as z.ZodType)))
  })

  it('el dominio re-parsea la salida del forense y aplica sus normalizaciones', () => {
    const corte = {
      n: 1, tiempo: '00:00 - 00:03', duracionSeg: 3, accion: '', hechos: [{ desde: 0, hasta: 3, texto: 'habla' }], camara: '',
      soporteCamara: 'apoyada_o_tripode', movimientoCamara: '  ', encuadreCamara: 'plano medio', anguloCamara: 'frontal',
      manoQueGraba: 'ninguna', evidenciaCamara: '', dialogo: 'hola', textoOverlay: 'No aparece', transicion: 'corte directo',
    }
    const salida = ForensicReportOut.parse({
      duracionTotalSeg: 3, caracteresGuion: 4, guionOriginal: 'hola', manoQueGraba: '', sujeto: 's', vestuario: 'v', producto: 'p',
      fondo: 'f', elementosGraficos: '', cortes: [corte],
      tomas: [{ n: 1, encuadre: '', posicion: '', accionFisica: '', objeto: '', dialogo: 'hola', duracionSeg: 3 }],
      edicion: { sincronizacion: '', textoOverlay: '', escalaZoom: '', cortes: '', ritmo: '', corteFinal: '' }, resumenParaUsuario: 'r',
    })
    const dominio = ForensicReportSchema.parse(salida)
    // `.trim().min(1).catch('indeterminado')` del dominio: un blanco del modelo no pasa como dato.
    expect(dominio.cortes[0].movimientoCamara).toBe('indeterminado')
  })
})
