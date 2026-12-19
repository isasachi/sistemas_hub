// Lógica de sesiones del Clonador de Product Page (2026-12-19, Fase 2).
// Las rutas en `app/api/clonador-product-page/*` son delgadas: validan y delegan acá.
import {
  CapturaPaginaSchema,
  fotoPropia,
  validarUrlPublicaBasica,
  type CapturaPagina,
  type ClonadorSesionRow,
} from '@ph/shared'
import type { CreditOwner } from '@/lib/credits'
import { getFichaRow, toFicha } from '@/lib/fichas/db'
import { fetchAsBuffer } from '@/lib/storage'
import {
  actualizarClonador,
  borrarClonador,
  crearClonadorRow,
  getClonadorRow,
  listarClonadorRows,
  reclamarAnalisisClonador,
} from './db'
import {
  AssetGeneradoSchema,
  BlueprintPaginaSchema,
  creditosEstimados,
  leerOpcionesClonador,
  SeccionCodigoSchema,
  slugSeguro,
  type AssetGenerado,
  type BlueprintPagina,
  type ClonadorOpciones,
  type SeccionCodigo,
} from './schemas'
import { ensamblarPreviewHtml } from './shopify-theme'
import { generarZipShopify, type AssetBinarioZip, type ModoZipShopify } from './zip'

export class ClonadorError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message)
  }
  get body() {
    return { error: this.message }
  }
}

export type LanzamientoClonador =
  | { tipo: 'analisis'; id: string }
  | { tipo: 'generar'; id: string; owner: CreditOwner | null }
  | { tipo: 'regenerar_asset'; id: string; assetId: string; instruccion: string | null; owner: CreditOwner | null }

export interface Ctx {
  userId: string
  lanzar: (l: LanzamientoClonador) => Promise<string>
}

export type ClonadorEstado =
  | 'capturando'
  | 'analizando'
  | 'revisando'
  | 'generando'
  | 'listo'
  | 'parcial'
  | 'error'

export interface ClonadorSesionVista {
  id: string
  fichaId: string
  titulo: string
  sourceUrl: string
  sourceDomain: string
  estado: ClonadorEstado
  error: string | null
  opciones: ClonadorOpciones
  captura: {
    estado: ClonadorSesionRow['captura_estado']
    esShopify: boolean
    altoMovil: number
    seccionesDom: number
    assetsDom: number
    screenshots: CapturaPagina['screenshots']
    error: string | null
  }
  blueprint: BlueprintPagina | null
  assets: AssetGenerado[]
  seccionesCodigo: SeccionCodigo[]
  previewHtml: string | null
  creditosEstimados: number
  creadaEn: string
  actualizadaEn: string
}

const VENCE_MS = 12 * 60_000
const vivo = (desde: string | null, ahora: number) => !!desde && ahora - Date.parse(desde) <= VENCE_MS

export function estadoClonadorDe(row: ClonadorSesionRow, ahora = Date.now()): ClonadorEstado {
  if (row.captura_estado === 'error') return 'error'
  if (row.captura_estado === 'pendiente' || row.captura_estado === 'capturando') return 'capturando'
  if (row.analisis_estado === 'error') return 'error'
  if (row.analisis_estado === 'analizando') return vivo(row.analisis_desde, ahora) ? 'analizando' : 'error'
  if (!row.analisis_estado) return 'analizando'
  if (row.generacion_estado === 'generando' && vivo(row.generacion_desde, ahora)) return 'generando'
  if (row.generacion_estado === 'listo') return 'listo'
  if (row.generacion_estado === 'parcial') return 'parcial'
  if (row.generacion_estado === 'error') return 'error'
  if (!row.blueprint) return 'error'
  return 'revisando'
}

export function aClonadorVista(row: ClonadorSesionRow, ahora = Date.now()): ClonadorSesionVista {
  const capP = CapturaPaginaSchema.safeParse(row.captura)
  const bpP = BlueprintPaginaSchema.safeParse(row.blueprint)
  const assetsP = AssetGeneradoSchema.array().safeParse(row.assets)
  const codigoP = SeccionCodigoSchema.array().safeParse(row.secciones_codigo)
  const blueprint = bpP.success ? bpP.data : null
  const assets = assetsP.success ? assetsP.data : []
  const seccionesCodigo = codigoP.success ? codigoP.data : []
  const estado = estadoClonadorDe(row, ahora)
  const error =
    row.captura_estado === 'error' ? row.captura_error
    : row.analisis_estado === 'error' ? row.analisis_error
    : row.analisis_estado === 'analizando' && !vivo(row.analisis_desde, ahora)
      ? 'El análisis se interrumpió antes de terminar. Vuelve a intentarlo.'
    : row.generacion_estado === 'error' || row.generacion_estado === 'parcial' ? row.generacion_error
    : row.analisis_estado === 'listo' && !blueprint
      ? 'No se encontró el blueprint del análisis. Vuelve a analizar esta página.'
    : null

  const opciones = leerOpcionesClonador(row.opciones)
  // Evita que el título de la página de referencia guardado por el worker se filtre en el preview/sticky bar
  const tituloEsReferencia =
    capP.success &&
    !!capP.data.producto.titulo.trim() &&
    row.titulo?.trim().toLowerCase() === capP.data.producto.titulo.trim().toLowerCase()
  const nombreDesdeBp = blueprint
    ? (blueprint.secciones.find((s) => s.tipo === 'hero_buybox' && s.titulo.trim().length >= 4)?.titulo.trim() ??
       blueprint.secciones.find((s) => s.tipo === 'header' && s.titulo.trim().length >= 2)?.titulo.trim() ??
       '')
    : ''
  const productoNombrePreview = tituloEsReferencia
    ? (nombreDesdeBp || 'Tu producto')
    : (row.titulo || row.source_domain)

  const previewHtml =
    blueprint && seccionesCodigo.some((s) => s.estado === 'listo' && (s.liquid.trim() || s.previewHtml.trim()))
      ? ensamblarPreviewHtml({
          productoNombre: productoNombrePreview,
          sistemaVisual: blueprint.sistemaVisual,
          secciones: seccionesCodigo,
          assets,
          incluirStickyBar: opciones.incluirStickyBar,
        })
      : (row.preview_html ?? null)

  return {
    id: row.id,
    fichaId: row.ficha_id,
    titulo: row.titulo || row.source_domain,
    sourceUrl: row.source_url,
    sourceDomain: row.source_domain,
    estado,
    error: error ?? null,
    opciones,
    captura: {
      estado: row.captura_estado,
      esShopify: capP.success ? capP.data.producto.esShopify : false,
      altoMovil: capP.success ? capP.data.altoMovil : 0,
      seccionesDom: capP.success ? capP.data.secciones.length : 0,
      assetsDom: capP.success ? capP.data.assets.length : 0,
      screenshots: capP.success ? capP.data.screenshots : [],
      error: row.captura_error,
    },
    blueprint,
    assets,
    seccionesCodigo,
    previewHtml,
    creditosEstimados: blueprint ? creditosEstimados(blueprint, assets) : 0,
    creadaEn: row.creada_en,
    actualizadaEn: row.actualizada_en,
  }
}

async function filaDe(userId: string, id: string): Promise<ClonadorSesionRow> {
  const row = await getClonadorRow(id, userId)
  if (!row) throw new ClonadorError('No encontramos esa clonación. Ábrela otra vez desde el historial.', 404)
  return row
}

// ─── Acciones ────────────────────────────────────────────────────────────────

export async function crearSesion(
  ctx: Ctx,
  args: { fichaId: string; url: string; opciones?: Partial<ClonadorOpciones> },
): Promise<ClonadorSesionVista> {
  const val = validarUrlPublicaBasica(args.url)
  if (!val.ok) throw new ClonadorError(val.error, 400)

  const fichaRow = await getFichaRow(args.fichaId, ctx.userId)
  if (!fichaRow) throw new ClonadorError('No encontramos esa ficha. Elige otra en la barra superior.', 404)
  const ficha = toFicha(fichaRow)
  if (!fotoPropia(ficha.fotos)) {
    throw new ClonadorError('Tu ficha necesita una foto propia del producto (mockup de marca o foto subida) antes de clonar.', 409)
  }

  const opciones = leerOpcionesClonador(args.opciones)
  const row = await crearClonadorRow({
    user_id: ctx.userId,
    ficha_id: args.fichaId,
    source_url: val.url,
    source_domain: val.domain,
    titulo: `${ficha.nombre} · ${val.domain}`.slice(0, 140),
    opciones,
    captura_estado: 'pendiente',
  })
  return aClonadorVista(row)
}

/**
 * Lee la sesión y, si la captura del worker Playwright ya terminó y el análisis aún no arrancó,
 * lo reclama atómicamente y dispara `analisisClonadorWorkflow`.
 */
export async function obtener(ctx: Ctx, id: string): Promise<ClonadorSesionVista> {
  let row = await filaDe(ctx.userId, id)
  const analisisVencido = row.analisis_estado === 'analizando' && !vivo(row.analisis_desde, Date.now())
  if (row.captura_estado === 'lista' && (!row.analisis_estado || analisisVencido)) {
    if (await reclamarAnalisisClonador(row.id)) {
      await ctx.lanzar({ tipo: 'analisis', id: row.id }).catch(async (e) => {
        console.error('[clonador] no se pudo lanzar el análisis', e)
        await actualizarClonador(row.id, {
          analisis_estado: 'error',
          analisis_error: 'No pudimos iniciar el análisis. Vuelve a intentarlo.',
        })
      })
      row = (await getClonadorRow(id, ctx.userId)) ?? row
    }
  }
  return aClonadorVista(row)
}

export async function actual(ctx: Ctx, fichaId: string): Promise<ClonadorSesionVista | null> {
  const [row] = await listarClonadorRows(ctx.userId, fichaId, 1)
  return row ? obtener(ctx, row.id) : null
}

export async function listar(userId: string, fichaId: string | null, limit = 50): Promise<ClonadorSesionVista[]> {
  const rows = await listarClonadorRows(userId, fichaId, limit)
  return rows.map((r) => aClonadorVista(r))
}

export async function borrar(userId: string, id: string): Promise<void> {
  if (!(await borrarClonador(id, userId))) {
    throw new ClonadorError('No encontramos esa clonación. Recarga el historial.', 404)
  }
}

export async function actualizarBlueprint(
  ctx: Ctx,
  id: string,
  patch: {
    secciones?: { id: string; activa?: boolean; titulo?: string; subtitulo?: string; ctaTexto?: string }[]
    assets?: { id: string; activo?: boolean; prompt?: string }[]
  },
): Promise<ClonadorSesionVista> {
  const row = await filaDe(ctx.userId, id)
  if (estadoClonadorDe(row) === 'generando') {
    throw new ClonadorError('Espera a que termine la generación actual antes de editar el blueprint.', 409)
  }
  const bpP = BlueprintPaginaSchema.safeParse(row.blueprint)
  if (!bpP.success) throw new ClonadorError('Todavía no hay blueprint para editar.', 409)

  const bp = bpP.data
  if (patch.secciones?.length) {
    const porId = new Map(patch.secciones.map((s) => [s.id, s]))
    bp.secciones = bp.secciones.map((s) => {
      const p = porId.get(s.id)
      if (!p) return s
      return {
        ...s,
        activa: typeof p.activa === 'boolean' ? p.activa : s.activa,
        titulo: typeof p.titulo === 'string' ? p.titulo.slice(0, 200) : s.titulo,
        subtitulo: typeof p.subtitulo === 'string' ? p.subtitulo.slice(0, 500) : s.subtitulo,
        ctaTexto: typeof p.ctaTexto === 'string' ? p.ctaTexto.slice(0, 80) : s.ctaTexto,
      }
    })
  }
  if (patch.assets?.length) {
    const porId = new Map(patch.assets.map((a) => [a.id, a]))
    bp.assets = bp.assets.map((a) => {
      const p = porId.get(a.id)
      if (!p) return a
      return {
        ...a,
        activo: typeof p.activo === 'boolean' ? p.activo : a.activo,
        prompt: typeof p.prompt === 'string' && p.prompt.trim() ? p.prompt.trim().slice(0, 1200) : a.prompt,
      }
    })
  }

  await actualizarClonador(id, { blueprint: bp })
  const actualizada = (await getClonadorRow(id, ctx.userId))!
  return aClonadorVista(actualizada)
}

export async function generar(ctx: Ctx, id: string, owner: CreditOwner | null): Promise<ClonadorSesionVista> {
  const row = await filaDe(ctx.userId, id)
  const estado = estadoClonadorDe(row)
  if (estado === 'generando') throw new ClonadorError('La generación ya está en curso. Espera unos segundos.', 409)
  const bpP = BlueprintPaginaSchema.safeParse(row.blueprint)
  if (!bpP.success) throw new ClonadorError('Todavía falta el análisis de la página antes de generar.', 409)
  if (!bpP.data.secciones.some((s) => s.activa)) {
    throw new ClonadorError('Activa al menos una sección antes de generar.', 400)
  }

  await actualizarClonador(id, {
    generacion_estado: 'generando',
    generacion_desde: new Date().toISOString(),
    generacion_error: null,
  })
  await ctx.lanzar({ tipo: 'generar', id, owner }).catch(async (e) => {
    console.error('[clonador] no se pudo lanzar la generación', e)
    await actualizarClonador(id, {
      generacion_estado: 'error',
      generacion_error: 'No pudimos iniciar la generación. Vuelve a intentarlo.',
    })
  })
  return obtener(ctx, id)
}

export async function regenerarAsset(
  ctx: Ctx,
  id: string,
  assetId: string,
  instruccion: string | null,
  owner: CreditOwner | null,
): Promise<ClonadorSesionVista> {
  const row = await filaDe(ctx.userId, id)
  const bpP = BlueprintPaginaSchema.safeParse(row.blueprint)
  if (!bpP.success || !bpP.data.assets.some((a) => a.id === assetId)) {
    throw new ClonadorError('No encontramos ese asset en el blueprint.', 404)
  }

  const assetsP = AssetGeneradoSchema.array().safeParse(row.assets)
  const actuales = assetsP.success ? assetsP.data : []
  const actualizados = actuales.map((a) => (a.id === assetId ? { ...a, estado: 'generando' as const, error: null } : a))
  await actualizarClonador(id, { assets: actualizados })

  await ctx.lanzar({ tipo: 'regenerar_asset', id, assetId, instruccion, owner }).catch(async (e) => {
    console.error('[clonador] no se pudo regenerar asset', e)
  })
  return obtener(ctx, id)
}

export async function descargarZip(
  ctx: Ctx,
  id: string,
  modo: ModoZipShopify,
): Promise<{ filename: string; buffer: Buffer }> {
  const row = await filaDe(ctx.userId, id)
  const bpP = BlueprintPaginaSchema.safeParse(row.blueprint)
  const codigoP = SeccionCodigoSchema.array().safeParse(row.secciones_codigo)
  const assetsP = AssetGeneradoSchema.array().safeParse(row.assets)
  if (!bpP.success || !codigoP.success || !codigoP.data.some((c) => c.estado === 'listo')) {
    throw new ClonadorError('Todavía no hay código Shopify listo para descargar.', 409)
  }

  const fichaRow = await getFichaRow(row.ficha_id, ctx.userId)
  const ficha = fichaRow ? toFicha(fichaRow) : null
  const productoNombre = ficha?.nombre ?? (row.titulo || 'Producto')
  const productoPrecio = ficha?.precio
  const slugProducto = slugSeguro(productoNombre, 'producto')
  const opciones = leerOpcionesClonador(row.opciones)

  const assetsBinarios: AssetBinarioZip[] = []
  for (const a of assetsP.success ? assetsP.data : []) {
    if (a.estado !== 'listo') continue
    if (a.tipo === 'svg' && a.svgCodigo) {
      assetsBinarios.push({ archivo: a.archivo, data: Buffer.from(a.svgCodigo, 'utf-8') })
    } else if (a.tipo === 'imagen' && a.url) {
      try {
        const { buffer } = await fetchAsBuffer(a.url)
        assetsBinarios.push({ archivo: a.archivo, data: buffer })
      } catch (e) {
        console.warn(`[clonador/zip] asset ${a.archivo} omitido:`, e instanceof Error ? e.message : e)
      }
    }
  }

  return generarZipShopify({
    modo,
    productoNombre,
    productoPrecio,
    slugProducto,
    sistemaVisual: bpP.data.sistemaVisual,
    secciones: codigoP.data,
    assetsBinarios,
    incluirStickyBar: opciones.incluirStickyBar,
  })
}
