// El modo REBRANDING de branding (2026-11-13): la foto de un producto que ya tiene marca + el nombre
// nuevo → el mismo logo, la misma etiqueta y el mismo producto con OTRO NOMBRE. No usa la ficha. Las
// rutas (`rebrandings/*`) son delgadas y llaman acá; lo que genera corre en `rebrandingWorkflow`.
//
// ⚠️ El crédito se cobra por imagen TERMINADA (`recordGenQuota` en el paso), igual que una marca: acá
// solo se comprueba que alcance.
import JSZip from 'jszip'
import { z } from 'zod'
import { structured } from '@/lib/ai-sdk'
import { BRANDING_SYSTEM_PROMPT } from '@/lib/gemini'
import type { LecturaRebranding, PiezaMarca, Rebranding, RebrandingInput } from '@/lib/client/ports/branding'
import { fetchAsBuffer } from '@/lib/storage'
import { BRAND_NAME_MAX, brandSlug, cleanNameSuggestions } from './brief'
import { CATALOGO_MARCA, COSTO_REBRANDING } from './catalogo-marca'
import { CANTIDAD_MAX, COMPONENTE_MAX, COMPOSICION_MAX, errorComposicion, filaComposicion, normalizarComposicion } from './composicion'
import { arrancar, BrandingError, enCurso, exigirCreditos, vencido, type Ctx } from './marcas'
import {
  borrarRebrandingRow, crearRebrandingRow, creditosDe, getRebrandingRow, listarRebrandingRows, updateMarca, type ClaveRebranding, type RebrandingRow,
} from './marcas-db'
import { isFlagged } from './moderation'
import { esSubidaDe } from './subidas'

export const PIEZAS_REBRANDING: ClaveRebranding[] = ['logo', 'etiqueta', 'mockup']

const SIN_PIEZA: PiezaMarca = { estado: 'sin_iniciar', imagenUrl: null, logoId: null }
const VENCIDA = 'La generación se cortó y no se cobró. Vuelve a generarla.'

// ─── La fila → `Rebranding` ──────────────────────────────────────────────────

export function aRebranding(row: RebrandingRow, creditos: number, ahora = Date.now()): Rebranding {
  const muerto = vencido(row.en_curso, ahora)
  const pieza = (k: ClaveRebranding): PiezaMarca => {
    const p = row.piezas?.[k] ?? SIN_PIEZA
    return muerto && p.estado === 'generando' ? { ...p, estado: 'error', error: VENCIDA } : p
  }
  const e = muerto ? null : row.en_curso
  return {
    id: row.id,
    creadoEn: row.created_at,
    nuevaMarca: row.brand_name ?? '',
    marcaActual: row.image_analysis?.marcaActual ?? null,
    composicion: row.image_analysis?.composicion ?? null,
    referenciaUrl: row.uploaded_image_url ?? '',
    logo: pieza('logo'),
    etiqueta: pieza('etiqueta'),
    mockup: pieza('mockup'),
    creditos,
    enCurso: e ? { jobId: e.runId, hecho: Math.min(e.hecho, e.total), total: e.total } : null,
  }
}

async function conCreditos(rows: RebrandingRow[]): Promise<Rebranding[]> {
  const c = await creditosDe(rows.map((r) => ({ id: r.id, logos: [] })))
  const ahora = Date.now()
  return rows.map((r) => aRebranding(r, c.get(r.id) ?? 0, ahora))
}

async function filaDe(userId: string, id: string): Promise<RebrandingRow> {
  const row = await getRebrandingRow(id, userId)
  if (!row) throw new BrandingError('No encontramos ese rebranding. Ábrelo otra vez desde el historial.', 404)
  return row
}

export async function obtenerRebranding(userId: string, id: string): Promise<Rebranding> {
  return (await conCreditos([await filaDe(userId, id)]))[0]
}

/** Para el historial: el rebranding y la fecha de su último cambio. */
export async function listarRebrandings(userId: string, limit: number): Promise<(Rebranding & { actualizadaEn: string })[]> {
  const rows = await listarRebrandingRows(userId, limit)
  const r = await conCreditos(rows)
  return r.map((x, i) => ({ ...x, actualizadaEn: rows[i].actualizada_en }))
}

// ─── Escrituras ──────────────────────────────────────────────────────────────

/** Los datos del panel, validados. La foto tiene que ser una que subió ESTE usuario en Branding. */
export function validarRebranding(userId: string, input: RebrandingInput): RebrandingInput {
  const nuevaMarca = input.nuevaMarca.trim().replace(/\s+/g, ' ')
  const marcaActual = input.marcaActual?.trim().replace(/\s+/g, ' ') || null
  if (!input.referenciaUrl || !esSubidaDe(input.referenciaUrl, userId))
    throw new BrandingError('Sube la foto del producto que quieres rebrandear.', 400)
  if (nuevaMarca.length < CATALOGO_MARCA.nombreMin) throw new BrandingError('Falta el nombre de la nueva marca. Escríbelo o pide una sugerencia.')
  if (nuevaMarca.length > CATALOGO_MARCA.nombreMax)
    throw new BrandingError(`El nombre no puede pasar de ${CATALOGO_MARCA.nombreMax} caracteres. Acórtalo y vuelve a intentarlo.`)
  if (marcaActual && marcaActual.length > 60) throw new BrandingError('La marca actual es demasiado larga. Escribe solo el nombre que dice el envase.')
  if (marcaActual && marcaActual.toLowerCase() === nuevaMarca.toLowerCase())
    throw new BrandingError('La nueva marca es igual a la actual. Escribe un nombre distinto.')
  // Vacía = no hay nada que imprimir: se conserva la de la foto.
  const errComp = errorComposicion(input.composicion ?? [])
  if (errComp) throw new BrandingError(errComp)
  const composicion = normalizarComposicion(input.composicion ?? [])
  return { referenciaUrl: input.referenciaUrl, nuevaMarca, marcaActual, composicion: composicion.length ? composicion : null }
}

/** Las tres piezas en `generando`, y el run que las hace. */
async function lanzarPiezas(ctx: Ctx, id: string): Promise<void> {
  const e = enCurso('piezas', PIEZAS_REBRANDING.length)
  const generando: PiezaMarca = { estado: 'generando', imagenUrl: null, logoId: null }
  await updateMarca(id, { en_curso: e, piezas: Object.fromEntries(PIEZAS_REBRANDING.map((k) => [k, generando])) })
  await arrancar(ctx, { id }, e, { tipo: 'rebranding', id, owner: ctx.owner })
}

export async function crearRebranding(ctx: Ctx, input: RebrandingInput): Promise<Rebranding> {
  const r = validarRebranding(ctx.userId, input)
  // Gratis y antes de pagar imágenes que el motor rechazaría igual.
  if (await isFlagged([r.nuevaMarca, r.marcaActual ?? '', ...(r.composicion ?? []).map(filaComposicion)].join('\n')))
    throw new BrandingError('Ese nombre o esa composición no se pueden usar. Prueba con otros.', 400)
  await exigirCreditos(ctx.owner, COSTO_REBRANDING)
  const row = await crearRebrandingRow({
    user_id: ctx.userId, brand_name: r.nuevaMarca, uploaded_image_url: r.referenciaUrl,
    image_analysis: { marcaActual: r.marcaActual, composicion: r.composicion }, en_curso: null, piezas: {},
  })
  await lanzarPiezas(ctx, row.id)
  return obtenerRebranding(ctx.userId, row.id)
}

/** Vuelve a generar las tres piezas con los mismos datos. */
export async function rehacerRebranding(ctx: Ctx, id: string): Promise<Rebranding> {
  const row = await filaDe(ctx.userId, id)
  if (row.en_curso && !vencido(row.en_curso, Date.now()))
    throw new BrandingError('Ya hay una generación en curso para este rebranding. Espera a que termine.', 409)
  await exigirCreditos(ctx.owner, COSTO_REBRANDING)
  await lanzarPiezas(ctx, id)
  return obtenerRebranding(ctx.userId, id)
}

// ─── Lectura de la foto ──────────────────────────────────────────────────────

// Todo en `required` (contrato del AI SDK: ver `agents/anuncios.md`, "Arquitectura").
const LecturaOut = z.object({
  marcaActual: z.string().nullable(),
  componentes: z.array(z.object({ nombre: z.string(), cantidad: z.string().nullable() })),
  ilegible: z.boolean(),
})

/**
 * Lo que dice la etiqueta de la foto —la marca y la composición— para PRELLENAR el panel: el usuario
 * corrige en vez de transcribir. Texto con visión: no gasta créditos. El modelo transcribe; el código
 * limpia y aplica los topes.
 */
export async function leerRebranding(userId: string, referenciaUrl: string): Promise<LecturaRebranding> {
  if (!esSubidaDe(referenciaUrl, userId)) throw new BrandingError('Sube primero la foto del producto.', 400)
  const { buffer, mimeType } = await fetchAsBuffer(referenciaUrl)
  const prompt = [
    'TRANSCRIBE the label in the attached product photo. Copy what is printed; never guess, translate or complete it.',
    '',
    '- marcaActual: the brand name exactly as printed. It is the most prominent name on the label and in the logo,',
    '  not the product type, the flavour or the size. null if no brand can be read.',
    '- componentes: the block that lists what the product contains (ingredients, formula, active components or',
    '  materials), one entry per item, in the printed order and in its original language. "nombre" is the item;',
    '  "cantidad" is the amount printed next to it, copied as printed, or null if none is printed.',
    '  Empty list if the photo does not show such a block. Do not list claims, benefits, directions or warnings.',
    '- ilegible: true only if such a block is visible but too small, blurry or cut off to be read reliably.',
  ].join('\n')
  const { output } = await structured({
    name: 'branding_leer_rebranding', schema: LecturaOut, system: BRANDING_SYSTEM_PROMPT,
    content: [{ type: 'image', image: buffer, mediaType: mimeType }, { type: 'text', text: prompt }],
  })
  return lecturaDe(output)
}

/** La salida del modelo → lo que ve el panel: limpia, con los topes, y avisando lo que se recortó. */
export function lecturaDe(out: z.infer<typeof LecturaOut>): LecturaRebranding {
  const todas = normalizarComposicion(out.componentes.map((c) => ({ nombre: c.nombre, cantidad: c.cantidad ?? '' })))
  return {
    marcaActual: out.marcaActual?.replace(/\s+/g, ' ').trim().slice(0, 60) || null,
    composicion: todas.slice(0, COMPOSICION_MAX).map((c) => ({ nombre: c.nombre.slice(0, COMPONENTE_MAX), cantidad: c.cantidad.slice(0, CANTIDAD_MAX) })),
    ilegible: out.ilegible && !todas.length,
    recortada: todas.length > COMPOSICION_MAX,
  }
}

// ─── Nombres ─────────────────────────────────────────────────────────────────

const NombresOut = z.object({ names: z.array(z.string()) })

/**
 * Nombres para el producto de la foto. Texto (con visión): no gasta créditos. Sin ficha, la foto es
 * lo único que dice qué es el producto; el prompt es el de `nombres.ts` con eso en vez de la ficha.
 */
export async function sugerirNombresRebranding(userId: string, input: Pick<RebrandingInput, 'referenciaUrl' | 'marcaActual' | 'nuevaMarca'>): Promise<string[]> {
  if (!esSubidaDe(input.referenciaUrl, userId)) throw new BrandingError('Sube primero la foto del producto.', 400)
  const { buffer, mimeType } = await fetchAsBuffer(input.referenciaUrl)
  const evitar = [input.marcaActual, input.nuevaMarca].map((x) => x?.trim()).filter((x): x is string => !!x)
  const prompt = [
    'The attached photo shows a product that already carries a brand. Propose 6 NEW brand names for it.',
    evitar.length ? `Do not propose ${evitar.map((x) => `"${x}"`).join(' or ')}.` : '',
    '',
    'Rules:',
    '- Names a Latin-American buyer can read, say and remember. Spanish, or an invented',
    '  word that sounds natural in Spanish. No English marketing words.',
    `- One or two words, never over ${BRAND_NAME_MAX} characters, no punctuation, no slogans,`,
    '  no legal suffixes (SAC, SRL) and no descriptive labels.',
    "- They must fit the product's category and the feel of its current design.",
    '- Vary the register: some evocative, some invented, some plain.',
  ].filter(Boolean).join('\n')
  const { output } = await structured({
    name: 'branding_nombres_rebranding', schema: NombresOut, system: BRANDING_SYSTEM_PROMPT,
    content: [{ type: 'image', image: buffer, mediaType: mimeType }, { type: 'text', text: prompt }],
  })
  const fuera = new Set(evitar.map((x) => x.toLowerCase()))
  return cleanNameSuggestions(output.names.filter((n) => !fuera.has(n.trim().toLowerCase()))).slice(0, 4)
}

// ─── Descargas ───────────────────────────────────────────────────────────────

export type QueRebranding = ClaveRebranding | 'kit'

/** Los bytes de una pieza o del kit (.zip con las tres), con su nombre. */
export async function archivoDeRebranding(userId: string, id: string, que: QueRebranding): Promise<{ data: Buffer; mimeType: string; nombre: string }> {
  const r = await obtenerRebranding(userId, id)
  const slug = brandSlug(r.nuevaMarca)
  if (que === 'kit') {
    const listas = PIEZAS_REBRANDING.filter((k) => r[k].estado === 'listo' && r[k].imagenUrl)
    if (!listas.length) throw new BrandingError('Todavía no hay nada para descargar. Espera a que termine de generarse.', 409)
    const zip = new JSZip()
    const root = zip.folder(slug) ?? zip
    for (const k of listas) root.file(`${slug}-${k}.png`, (await fetchAsBuffer(r[k].imagenUrl!)).buffer)
    return { data: await zip.generateAsync({ type: 'nodebuffer' }), mimeType: 'application/zip', nombre: `${slug}-rebranding.zip` }
  }
  const p = r[que]
  if (p.estado !== 'listo' || !p.imagenUrl) throw new BrandingError('Esa pieza todavía no está lista. Espera a que termine de generarse.', 409)
  const { buffer, mimeType } = await fetchAsBuffer(p.imagenUrl)
  return { data: buffer, mimeType, nombre: `${slug}-${que}.png` }
}

export async function borrarRebranding(userId: string, id: string): Promise<void> {
  if (!(await borrarRebrandingRow(id, userId))) {
    throw new BrandingError('No encontramos ese rebranding. Recarga el historial.', 404)
  }
}

