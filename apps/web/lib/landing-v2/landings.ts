// Las reglas de la herramienta de landing (vista nueva, motor v2). Las rutas de
// `app/api/generador-landing/landings/*` son delgadas: validan y llaman acá. Lo lento (análisis y
// render de cada sección) lo lanza `Ctx.lanzar` como workflow y vuelve enseguida; la vista relee.
import JSZip from 'jszip'
import { z } from 'zod'
import { fotoPropia } from '@ph/shared'
import type { LandingBorrador, LandingDatos, LandingSesion } from '@/lib/client/ports/landing'
import type { CreditOwner } from '@/lib/credits'
import { getFicha } from '@/lib/fichas/db'
import { checkGenQuota, recordGenQuota } from '@/lib/gen-quota'
import { fetchAsBase64 } from '@/lib/storage'
import { borradorDe, faltanParaAnalizar } from './borrador'
import { SECTION_BY_ID, SECTION_IDS, type SectionId } from './catalog'
import { changesAnalysis, sectionSupport } from './flow'
import {
  aprobarSeccion, analisisDeHoy, borrarLandingRow, crearLandingRow, creditosDe, getLandingRow, guardarDatos,
  KIND_ANALISIS, listarLandingRows, reclamarAnalisis, reclamarSeccion, type LandingRow,
} from './landings-db'
import { aDatos, aInputs, aLandingSesion, firmaAnalisis } from './landings-vista'
import { sectionKind } from './quota'
import { completeInputs, NicheSchema } from './schemas'

/** Un error para el usuario: su mensaje ya viene en dos partes (qué pasó, qué hacer). */
export class LandingError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message)
  }
  get body() {
    return { error: this.message }
  }
}

export type Lanzamiento =
  | { tipo: 'analisis'; landingId: string; firma: string }
  | { tipo: 'seccion'; landingId: string; seccion: SectionId; pedido: string | null; owner: CreditOwner | null }

export interface Ctx {
  userId: string
  owner: CreditOwner | null
  lanzar: (l: Lanzamiento) => Promise<string>
}

/** Análisis por usuario y día: no cobra créditos, pero es una llamada de modelo con imagen. */
export const ANALISIS_POR_DIA = 20

export const DatosSchema = z.object({
  nombreEnvase: z.string().max(120),
  nicho: NicheSchema,
  nichoOtro: z.string().max(80).nullable(),
  investigacion: z.string().max(200_000),
  investigacionArchivo: z.string().max(200).nullable(),
  packs: z.array(z.object({
    nombre: z.string().max(80),
    cantidad: z.number().int().min(1).max(100),
    precio: z.number().min(0).max(100_000),
    antes: z.number().min(0).max(100_000).nullable(),
    etiqueta: z.string().max(40).nullable(),
  })).max(6),
  condiciones: z.string().max(2_000),
  fotosPrueba: z.array(z.string().url()).max(4),
  secciones: z.array(z.enum(SECTION_IDS)).max(SECTION_IDS.length),
}) satisfies z.ZodType<LandingDatos>

const NO_EXISTE = () => new LandingError('No encontramos esa landing. Puede que la hayas eliminado: abre otra del historial.', 404)

async function cargar(ctx: { userId: string }, id: string): Promise<LandingRow> {
  const row = await getLandingRow(id, ctx.userId)
  if (!row) throw NO_EXISTE()
  return row
}

async function vista(row: LandingRow): Promise<LandingSesion> {
  return aLandingSesion(row, (await creditosDe([row.id])).get(row.id) ?? 0)
}

export async function obtener(ctx: { userId: string }, id: string): Promise<LandingSesion> {
  return vista(await cargar(ctx, id))
}

export async function actual(ctx: { userId: string }, fichaId: string): Promise<LandingSesion | null> {
  const [row] = await listarLandingRows(ctx.userId, fichaId, 1)
  return row ? vista(row) : null
}

export async function listar(ctx: { userId: string }, fichaId: string | null): Promise<{ sesion: LandingSesion; fichaId: string }[]> {
  const rows = await listarLandingRows(ctx.userId, fichaId)
  const creditos = await creditosDe(rows.map((r) => r.id))
  return rows.map((r) => ({ sesion: aLandingSesion(r, creditos.get(r.id) ?? 0), fichaId: r.ficha_id ?? '' }))
}

async function fichaDe(ctx: { userId: string }, fichaId: string) {
  const f = await getFicha(fichaId, ctx.userId)
  if (!f) throw new LandingError('No encontramos esa ficha. Recarga la página y elige otra.', 404)
  return f
}

/** Datos de partida: la ficha y, si hay, la investigación de la última landing de esa ficha. */
export async function borrador(ctx: { userId: string }, fichaId: string): Promise<LandingBorrador> {
  const f = await fichaDe(ctx, fichaId)
  const [previa] = await listarLandingRows(ctx.userId, fichaId, 1)
  return borradorDe(f, previa ? aDatos(previa.session) : null)
}

/** Guarda los datos y arranca el análisis. Sin `sesionId` crea la landing con la foto de la ficha. */
export async function analizar(ctx: Ctx, input: { fichaId: string; sesionId: string | null; datos: LandingDatos }): Promise<LandingSesion> {
  let row: LandingRow
  if (input.sesionId) {
    row = await cargar(ctx, input.sesionId)
  } else {
    const f = await fichaDe(ctx, input.fichaId)
    const foto = fotoPropia(f.fotos)?.url ?? null
    const faltan = faltanParaAnalizar(input.datos, foto)
    if (faltan.length) throw new LandingError(`Falta ${faltan[0]} para analizar tu producto.`)
    row = await crearLandingRow(ctx.userId, input.fichaId, (s) => ({ ...s, inputs: aInputs(input.datos, foto), selected: input.datos.secciones }))
  }
  const foto = row.session.inputs.productImageUrl ?? null
  const faltan = faltanParaAnalizar(input.datos, foto)
  if (faltan.length) throw new LandingError(`Falta ${faltan[0]} para analizar tu producto.`)
  if ((await analisisDeHoy(ctx.userId)) >= ANALISIS_POR_DIA) {
    throw new LandingError(`Llegaste a los ${ANALISIS_POR_DIA} análisis de hoy. Vuelve mañana o sigue con el sistema visual que ya tienes.`, 429)
  }
  const inputs = aInputs(input.datos, foto)
  if (!completeInputs(inputs)) throw new LandingError('Faltan datos del producto. Revisa el panel y vuelve a intentarlo.')
  // Analizar SIEMPRE rehace el sistema visual: se guarda como un cambio que lo invalida.
  await guardarDatos(row.id, inputs, input.datos.secciones, true)
  const firma = firmaAnalisis(inputs)
  if (await reclamarAnalisis(row.id, firma)) {
    await recordGenQuota(row.id, KIND_ANALISIS, ctx.userId)
    await ctx.lanzar({ tipo: 'analisis', landingId: row.id, firma })
  }
  return obtener(ctx, row.id)
}

/** Guarda los datos. Si cambió lo que mira el análisis, el sistema visual vuelve a `sin_analizar`. */
export async function guardar(ctx: { userId: string }, id: string, datos: LandingDatos): Promise<LandingSesion> {
  const row = await cargar(ctx, id)
  const inputs = aInputs(datos, row.session.inputs.productImageUrl ?? null)
  const reanalizar = changesAnalysis(row.session.inputs, inputs)
  await guardarDatos(id, inputs, datos.secciones, reanalizar)
  return obtener(ctx, id)
}

/** El motivo del tope (sin créditos, límite de cambios), antes de lanzar. */
async function chequearCupo(id: string, seccion: SectionId, owner: CreditOwner | null) {
  const q = await checkGenQuota(id, sectionKind(seccion), owner)
  if (!q.blocked) return
  const body = (await q.blocked.json().catch(() => ({}))) as { error?: string }
  throw new LandingError(body.error ?? 'No te quedan generaciones para esta sección.', 429)
}

async function lanzarSeccion(ctx: Ctx, row: LandingRow, seccion: SectionId, pedido: string | null): Promise<void> {
  const s = row.session
  const label = SECTION_BY_ID[seccion].es
  if (!s.visualSystem) throw new LandingError('Primero analiza tu producto: el sistema visual se fija antes de la primera sección.')
  if (!completeInputs(s.inputs)) throw new LandingError('Faltan datos del producto. Revisa el panel y vuelve a intentarlo.')
  if (!s.selected.includes(seccion)) throw new LandingError(`${label} no está en tu landing. Márcala en el panel.`)
  const sup = sectionSupport(s, seccion)
  if (!sup.ok) throw new LandingError(`${sup.reason}${sup.suggest ? ` Usa ${SECTION_BY_ID[sup.suggest].es} en su lugar.` : ''}`, 409)
  await chequearCupo(row.id, seccion, ctx.owner)
  if (!(await reclamarSeccion(row.id, seccion, pedido))) throw new LandingError(`${label} ya se está generando. Espera a que termine.`, 409)
  await ctx.lanzar({ tipo: 'seccion', landingId: row.id, seccion, pedido, owner: ctx.owner })
}

/** Genera (o reintenta) una sección. Cobra al terminar bien. */
export async function generar(ctx: Ctx, id: string, seccion: SectionId): Promise<LandingSesion> {
  await lanzarSeccion(ctx, await cargar(ctx, id), seccion, null)
  return obtener(ctx, id)
}

/** Rehace la sección con el pedido, sobre su imagen actual. Le quita la aprobación al terminar. */
export async function pedirCambios(ctx: Ctx, id: string, seccion: SectionId, pedido: string): Promise<LandingSesion> {
  const row = await cargar(ctx, id)
  if (!row.session.sections[seccion]?.versions.length) throw new LandingError('Esa sección todavía no tiene imagen. Genérala primero.')
  await lanzarSeccion(ctx, row, seccion, pedido.trim())
  return obtener(ctx, id)
}

/** Aprueba la sección; con `seguir`, arranca la siguiente del esqueleto. */
export async function aprobar(ctx: Ctx, id: string, seccion: SectionId, seguir: boolean): Promise<LandingSesion> {
  await cargar(ctx, id)
  if (!(await aprobarSeccion(id, seccion))) {
    throw new LandingError(`${SECTION_BY_ID[seccion].es} no tiene una imagen lista para aprobar. Espera a que termine o genérala.`, 409)
  }
  if (seguir) {
    const row = await cargar(ctx, id)
    const siguiente = aLandingSesion(row, 0).actual
    if (siguiente) await lanzarSeccion(ctx, row, siguiente, null)
  }
  return obtener(ctx, id)
}

export async function eliminar(ctx: { userId: string }, id: string): Promise<void> {
  if (!(await borrarLandingRow(id, ctx.userId))) throw NO_EXISTE()
}

/** Una landing nueva con los mismos datos y sin sistema visual ni secciones. */
export async function reusar(ctx: { userId: string }, id: string): Promise<LandingSesion> {
  const row = await cargar(ctx, id)
  if (!row.ficha_id) throw NO_EXISTE()
  const nueva = await crearLandingRow(ctx.userId, row.ficha_id, (s) => ({ ...s, inputs: row.session.inputs, selected: row.session.selected }))
  return vista(nueva)
}

const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'landing'

/** Una sección → su JPG; varias → un .zip numerado en el orden del esqueleto. */
export async function archivo(ctx: { userId: string }, id: string, ids: SectionId[]): Promise<{ data: Buffer; mimeType: string; nombre: string }> {
  const row = await cargar(ctx, id)
  const s = row.session
  const base = slug(`landing-${s.inputs.productName ?? ''}`)
  const con = SECTION_IDS.filter((x) => ids.includes(x) && s.sections[x]?.versions.length)
  if (!con.length) throw new LandingError('Todavía no hay secciones con imagen para descargar.')
  const bajar = async (x: SectionId) => Buffer.from((await fetchAsBase64(s.sections[x]!.versions.at(-1)!.imageUrl, 20 * 1024 * 1024)).data, 'base64')
  if (con.length === 1) return { data: await bajar(con[0]), mimeType: 'image/jpeg', nombre: `${base}-${slug(SECTION_BY_ID[con[0]].es)}.jpg` }
  const zip = new JSZip()
  for (const x of con) zip.file(`${String(SECTION_BY_ID[x].wf).padStart(2, '0')}-${slug(SECTION_BY_ID[x].es)}.jpg`, await bajar(x))
  return { data: await zip.generateAsync({ type: 'nodebuffer' }), mimeType: 'application/zip', nombre: `${base}.zip` }
}
