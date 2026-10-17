// El modo "con mi referencia": el flujo de siempre del generador (referencia → producto → copy A/B →
// anuncio → ajustes), ahora colgado de la ficha activa y sin chat (decisión del dueño, 2026-10-16).
//
// El estado del flujo sigue en `sessions` (lo escribe el núcleo, `core.ts`); el lote solo lo indexa
// (`anuncio_lotes.sesion_id`) para que aparezca en el historial con los otros modos, y su ÚNICA pieza
// refleja el anuncio para que la vista lo lea y lo relea igual que los demás.
//
// ⚠️ EL PRODUCTO YA NO SE PIDE: sale de la ficha (nombre, problema, beneficios, público y la foto de
// `fotoDelProducto`). Ningún dato del producto se pide dos veces (principio del sistema de diseño).
import { randomUUID } from 'node:crypto'
import { fotoDelProducto } from '@ph/shared'
import type { Lote, LoteReferencia } from '@/lib/client/ports/anuncios'
import type { Ficha } from '@/lib/client/types'
import { createSession, getSession } from '@/lib/db'
import { getFichaRow, toFicha } from '@/lib/fichas/db'
import { createSignedUpload, fetchAsBase64 } from '@/lib/storage'
import { CopyVersionsSchema, ReferenceAnalysisSchema, type SessionResponse } from '@/lib/types'
import { exigirCreditos, type Ctx } from './cobro'
import { analyzeProduct, analyzeReference, AnunciosError, confirmCopy, generateCopy } from './core'
import { recortarProducto } from './recorte'
import { aAnuncio, aFila, creditosPorLote, getLoteRow, insertLote, insertPiezas, piezasDe, updatePieza, type LoteFila, type LoteRow, type PiezaRow } from './lotes-db'

const MAX_IMG = 10 * 1024 * 1024
const TIPOS = ['image/jpeg', 'image/png', 'image/webp'] as const
export type TipoReferencia = (typeof TIPOS)[number]
export const esTipoReferencia = (t: unknown): t is TipoReferencia => TIPOS.includes(t as TipoReferencia)

/** Carpeta del bucket donde el navegador sube las referencias de un usuario. */
const carpeta = (userId: string) => `anuncios-referencias/${userId}`

/** Firma la subida directa al bucket (el body de una función de Vercel no pasa de 4.5 MB). */
export async function firmarSubida(userId: string, tipo: TipoReferencia) {
  const { signedUrl, publicUrl } = await createSignedUpload(carpeta(userId), randomUUID(), tipo)
  return { subida: signedUrl, url: publicUrl }
}

/** ¿La URL es una referencia que subió ESTE usuario a nuestro bucket? */
export function esReferenciaDe(url: string, userId: string): boolean {
  try {
    const u = new URL(url)
    const base = new URL(process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? '')
    return u.host === base.host && u.pathname.includes(`/ad-uploads/${carpeta(userId)}/`)
  } catch {
    return false
  }
}

const img = async (url: string) => {
  const b = await fetchAsBase64(url, MAX_IMG)
  return { bytes: Buffer.from(b.data, 'base64'), mimeType: b.mimeType }
}

async function sesionDe(lote: LoteRow): Promise<SessionResponse> {
  const s = lote.sesion_id ? await getSession(lote.sesion_id, lote.user_id) : null
  if (!s) throw new AnunciosError('Este lote perdió su referencia. Crea uno nuevo.', 410)
  return s
}

/**
 * Hace lo que falte para tener el copy: analizar la referencia, leer el producto de la ficha y
 * escribir las dos versiones. Texto e imagen de ENTRADA: no gasta créditos. ~25-30 s en total.
 * `rehacerCopy` = "Escribir otro copy" (los análisis ya hechos no se repiten).
 */
async function prepararCopy(ctx: Ctx, lote: LoteRow, ficha: Ficha, precision: string, rehacerCopy: boolean): Promise<void> {
  const c = { userId: ctx.userId, owner: ctx.owner }
  let s = await sesionDe(lote)
  if (!s.reference_analysis) {
    const url = lote.entrada.modo === 'referencia' ? lote.entrada.referenciaUrl : ''
    await analyzeReference(s, await img(url), '', c, url)
    s = await sesionDe(lote)
  }
  if (!s.product_scan) {
    const foto = fotoDelProducto(ficha.fotos)
    if (!foto) throw new AnunciosError('Falta la foto de tu producto: genérala en Branding o súbela en la ficha.', 409)
    // La foto de la tienda se recorta al producto (sin los sellos del anunciante): ver `recorte.ts`.
    const producto = await img(foto.url)
    const recorte = foto.origen === 'tienda' ? await recortarProducto(producto.bytes, producto.mimeType) : null
    await analyzeProduct(s, {
      product: recorte ? { bytes: recorte, mimeType: 'image/png' } : producto,
      logo: null,
      productName: ficha.nombre,
      whatItIs: null,
      // El núcleo exige los dos: una ficha a medio llenar igual se puede anunciar.
      whatItDoes: [ficha.problema, ...ficha.beneficios].filter(Boolean).join('. ') || ficha.nombre,
      targetAudience: ficha.publico || 'el público del producto',
    }, c)
    s = await sesionDe(lote)
  }
  if (!s.copy_versions || rehacerCopy) await generateCopy(s, precision, c)
}

export async function crearReferencia(ctx: Ctx, ficha: Ficha, referenciaUrl: string): Promise<Lote> {
  if (!esReferenciaDe(referenciaUrl, ctx.userId)) throw new AnunciosError('Sube la referencia de nuevo: no la encontramos.', 400)
  if (!fotoDelProducto(ficha.fotos)) throw new AnunciosError('Falta la foto de tu producto: genérala en Branding o súbela en la ficha.', 409)
  const sesionId = await createSession(ctx.userId, ficha.id)
  const lote = await insertLote({
    user_id: ctx.userId, ficha_id: ficha.id, modo: 'referencia', titulo: 'Con mi referencia',
    entrada: { modo: 'referencia', referenciaUrl }, plantilla_id: null, resumen: null, sesion_id: sesionId,
  })
  // Si algo falla acá, el lote queda creado sin copy: la vista ofrece "Escribir el copy" de nuevo.
  await prepararCopy(ctx, lote, ficha, '', false)
  return leerReferencia(lote, [], 0)
}

export async function otroCopy(ctx: Ctx, loteId: string, precision: string): Promise<Lote> {
  const lote = await loteReferencia(loteId, ctx.userId)
  const row = await getFichaRow(lote.ficha_id, ctx.userId)
  if (!row) throw new AnunciosError('La ficha de este lote ya no existe.', 404)
  await prepararCopy(ctx, lote, toFicha(row), precision.trim().slice(0, 500), true)
  return leerReferencia(lote, [], 0)
}

/** Confirma la versión y lanza el anuncio. 1 crédito al terminar (lo cobra el núcleo). */
export async function elegirCopy(ctx: Ctx, loteId: string, version: 'A' | 'B'): Promise<Lote> {
  const lote = await loteReferencia(loteId, ctx.userId)
  const s = await sesionDe(lote)
  await exigirCreditos(ctx.owner, 1)
  await confirmCopy(s, version)
  const actual = (await piezasDe([lote.id]))[0]
  if (actual && (actual.estado === 'en_cola' || actual.estado === 'generando')) throw new AnunciosError('El anuncio ya se está generando.', 409)
  let pieza: PiezaRow
  if (actual) {
    await updatePieza(actual.id, { estado: 'en_cola', error: null })
    pieza = { ...actual, estado: 'en_cola', error: null }
  } else {
    ;[pieza] = await insertPiezas([{ lote_id: lote.id, angulo_id: null, numero: 1, plantilla_id: null }])
  }
  await ctx.lanzar({ tipo: 'referencia', loteId: lote.id, piezaId: pieza.id, instruccion: null, owner: ctx.owner })
  return leerReferencia(lote, [pieza], 0)
}

async function loteReferencia(id: string, userId: string): Promise<LoteRow> {
  const l = await getLoteRow(id, userId)
  if (!l || l.modo !== 'referencia') throw new AnunciosError('No encontramos ese lote. Puede que se haya eliminado.', 404)
  return l
}

/** El lote de referencia como lo pinta la vista. `piezas` vacío = se releen. */
export async function leerReferencia(l: LoteRow, piezas: PiezaRow[], creditos: number): Promise<LoteReferencia> {
  const suyas = piezas.length ? piezas : await piezasDe([l.id])
  const s = l.sesion_id ? await getSession(l.sesion_id, l.user_id) : null
  const copy = CopyVersionsSchema.safeParse(s?.copy_versions)
  const analisis = ReferenceAnalysisSchema.safeParse(s?.reference_analysis)
  const pieza = suyas[0] ?? null
  const vivo = pieza && (pieza.estado === 'en_cola' || pieza.estado === 'generando')
  const elegida = s?.confirmed_copy && typeof s.confirmed_copy === 'object' && 'version' in s.confirmed_copy ? (s.confirmed_copy.version as 'A' | 'B') : null
  const aBloques = (v: { element: string; text: string }[]) => v.map((e) => ({ rol: e.element, texto: e.text }))
  return {
    id: l.id,
    fichaId: l.ficha_id,
    titulo: l.titulo,
    creadoEn: l.created_at,
    creditos: creditos || ((await creditosPorLote([l], suyas)).get(l.id) ?? 0),
    listos: pieza?.estado === 'listo' ? 1 : 0,
    total: pieza ? 1 : 0,
    terminado: !vivo,
    modo: 'referencia',
    entrada: l.entrada.modo === 'referencia' ? l.entrada : { modo: 'referencia', referenciaUrl: '' },
    etapa: pieza ? 'anuncio' : 'copy',
    lectura: analisis.success ? analisis.data.summaryForUser : '',
    copy: copy.success ? { A: aBloques(copy.data.versionA), B: aBloques(copy.data.versionB) } : null,
    elegida,
    anuncio: pieza ? aAnuncio(pieza) : null,
  }
}

export function filaReferencia(l: LoteRow, piezas: PiezaRow[], creditos: number): LoteFila {
  const pieza = piezas[0]
  return aFila(l, piezas, creditos, {
    imagen: pieza?.estado === 'listo' ? pieza.imagen_url : null,
    referencia: l.entrada.modo === 'referencia' ? l.entrada.referenciaUrl : null,
  })
}
