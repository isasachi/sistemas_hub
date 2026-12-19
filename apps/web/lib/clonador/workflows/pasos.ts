// Pasos durables del Clonador de Product Page (Workflow SDK, `"use step"`)
// (2026-12-19, V2: paralelo assets + Liquid, SVGs en 1 lote / recolor DOM, concurrencia 6,
// aislamiento estricto de columnas para evitar race conditions).
import { CapturaPaginaSchema, type ClonadorSesionRow } from '@ph/shared'
import type { CreditOwner } from '@/lib/credits'
import { getFichaRow, toFicha } from '@/lib/fichas/db'
import { analizarCaptura } from '../analizar'
import { generarAsset, generarSvgsEnLote } from '../assets'
import { actualizarClonador, getClonadorInterno } from '../db'
import { construirTerminosProhibidos } from '../guardas'
import {
  AssetGeneradoSchema,
  BlueprintPaginaSchema,
  leerOpcionesClonador,
  SeccionCodigoSchema,
  type AssetGenerado,
  type SeccionCodigo,
} from '../schemas'
import { generarSeccionLiquid } from '../shopify-liquid'
import { ensamblarPreviewHtml } from '../shopify-theme'

const CONCURRENCIA_IMAGENES = 6
const CONCURRENCIA_CODIGO = 6

async function cargar(id: string): Promise<ClonadorSesionRow> {
  const row = await getClonadorInterno(id)
  if (!row) throw new Error(`sesión clonador ${id} no encontrada`)
  return row
}

function leerAssets(raw: unknown): AssetGenerado[] {
  const p = AssetGeneradoSchema.array().safeParse(raw)
  return p.success ? p.data : []
}

function leerCodigo(raw: unknown): SeccionCodigo[] {
  const p = SeccionCodigoSchema.array().safeParse(raw)
  return p.success ? p.data : []
}

async function mapConLimite<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  if (!items.length) return []
  const out: R[] = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const idx = next++
      if (idx >= items.length) break
      out[idx] = await fn(items[idx])
    }
  })
  await Promise.all(workers)
  return out
}

export async function pasoAnalizar(id: string): Promise<'listo' | 'error'> {
  'use step'
  try {
    const row = await cargar(id)
    const capturaP = CapturaPaginaSchema.safeParse(row.captura)
    if (!capturaP.success) {
      await actualizarClonador(id, {
        analisis_estado: 'error',
        analisis_error: 'La captura de la página está incompleta. Vuelve a intentar con el enlace.',
      })
      return 'error'
    }
    const fichaRow = await getFichaRow(row.ficha_id, row.user_id)
    if (!fichaRow) {
      await actualizarClonador(id, {
        analisis_estado: 'error',
        analisis_error: 'No encontramos la ficha del producto vinculada a esta sesión.',
      })
      return 'error'
    }
    const ficha = toFicha(fichaRow)
    const opciones = leerOpcionesClonador(row.opciones)

    const { blueprint, assetsIniciales } = await analizarCaptura({
      sessionId: id,
      userId: row.user_id,
      captura: capturaP.data,
      ficha,
      opciones,
    })

    await actualizarClonador(id, {
      analisis_estado: 'listo',
      analisis_error: null,
      blueprint,
      assets: assetsIniciales,
      titulo: `${ficha.nombre} · ${row.source_domain}`.slice(0, 140),
    })
    return 'listo'
  } catch (e) {
    console.error(`[clonador] pasoAnalizar ${id} falló:`, e)
    await actualizarClonador(id, {
      analisis_estado: 'error',
      analisis_error: 'No pudimos analizar la página capturada. Vuelve a intentarlo en un momento.',
    }).catch(() => {})
    return 'error'
  }
}

/**
 * Actualiza EXCLUSIVAMENTE la columna `assets` (nunca toca `secciones_codigo` ni `preview_html`)
 * para correr en paralelo con `pasoGenerarCodigo` sin race conditions.
 */
export async function pasoGenerarAssets(id: string, owner: CreditOwner | null): Promise<'ok' | 'error'> {
  'use step'
  try {
    const row = await cargar(id)
    const bpP = BlueprintPaginaSchema.safeParse(row.blueprint)
    const capP = CapturaPaginaSchema.safeParse(row.captura)
    if (!bpP.success || !capP.success) return 'error'
    const fichaRow = await getFichaRow(row.ficha_id, row.user_id)
    if (!fichaRow) return 'error'
    const ficha = toFicha(fichaRow)
    const bp = bpP.data
    const secActivas = new Set(bp.secciones.filter((s) => s.activa).map((s) => s.id))
    const mapa = new Map<string, AssetGenerado>(leerAssets(row.assets).map((a) => [a.id, a]))

    const pendientes = bp.assets.filter(
      (a) => a.activo && secActivas.has(a.seccionId) && mapa.get(a.id)?.estado !== 'listo',
    )

    if (pendientes.length > 0) {
      const now = new Date().toISOString()
      for (const a of pendientes) {
        const prev = mapa.get(a.id)
        mapa.set(a.id, {
          id: a.id,
          archivo: a.archivo,
          seccionId: a.seccionId,
          tipo: a.tipo,
          estado: 'generando',
          url: prev?.url ?? null,
          svgCodigo: prev?.svgCodigo ?? null,
          modelo: prev?.modelo ?? null,
          error: null,
          actualizadoEn: now,
        })
      }
      await actualizarClonador(id, { assets: bp.assets.map((a) => mapa.get(a.id)!).filter(Boolean) })

      const svgsPendientes = pendientes.filter((a) => a.tipo === 'svg')
      const imgsPendientes = pendientes.filter((a) => a.tipo === 'imagen')

      const correrSvgs = async () => {
        if (!svgsPendientes.length) return
        const svgsListos = await generarSvgsEnLote({
          sessionId: id,
          userId: row.user_id,
          assets: svgsPendientes,
          sistemaVisual: bp.sistemaVisual,
          captura: capP.data,
        })
        for (const s of svgsListos) mapa.set(s.id, s)
        await actualizarClonador(id, { assets: bp.assets.map((a) => mapa.get(a.id)!).filter(Boolean) })
      }

      const correrImgs = async () => {
        if (!imgsPendientes.length) return
        await mapConLimite(imgsPendientes, CONCURRENCIA_IMAGENES, async (asset) => {
          const r = await generarAsset({
            sessionId: id,
            userId: row.user_id,
            owner,
            asset,
            sistemaVisual: bp.sistemaVisual,
            ficha,
            captura: capP.data,
          })
          mapa.set(asset.id, r.asset)
          await actualizarClonador(id, { assets: bp.assets.map((a) => mapa.get(a.id)!).filter(Boolean) })
        })
      }

      await Promise.all([correrSvgs(), correrImgs()])
    }
    return 'ok'
  } catch (e) {
    console.error(`[clonador] pasoGenerarAssets ${id} falló:`, e)
    return 'error'
  }
}

/**
 * Actualiza EXCLUSIVAMENTE la columna `secciones_codigo` (nunca toca `assets` ni `preview_html`)
 * para correr en paralelo con `pasoGenerarAssets` y alimentar el preview progresivo en vivo.
 */
export async function pasoGenerarCodigo(id: string): Promise<'ok' | 'error'> {
  'use step'
  try {
    const row = await cargar(id)
    const bpP = BlueprintPaginaSchema.safeParse(row.blueprint)
    if (!bpP.success) return 'error'
    const capP = CapturaPaginaSchema.safeParse(row.captura)
    const capSecciones = capP.success ? capP.data.secciones : []
    const fichaRow = await getFichaRow(row.ficha_id, row.user_id)
    if (!fichaRow) return 'error'
    const ficha = toFicha(fichaRow)
    const bp = bpP.data
    const activas = bp.secciones.filter((s) => s.activa)
    const opciones = leerOpcionesClonador(row.opciones)
    const terminosProhibidos = capP.success ? construirTerminosProhibidos(capP.data, ficha) : undefined
    const capturaTokens = capP.success ? capP.data.tokens : undefined

    // Inicializar todas las secciones activas en estado 'generando' (en orden exacto)
    const mapa = new Map<string, SeccionCodigo>()
    for (const s of activas) {
      mapa.set(s.id, {
        id: s.id,
        handleLiquid: s.handleLiquid,
        filename: `${s.handleLiquid}.liquid`,
        nombre: s.nombre,
        tipo: s.tipo,
        estado: 'generando',
        liquid: '',
        previewHtml: '',
        schemaJson: null,
        advertencias: [],
        error: null,
      })
    }
    await actualizarClonador(id, { secciones_codigo: activas.map((s) => mapa.get(s.id)!) })

    await mapConLimite(activas, CONCURRENCIA_CODIGO, async (seccion) => {
      const assetsSec = bp.assets.filter((a) => a.seccionId === seccion.id && a.activo)
      const capSecsDeEsta = seccion.capturaSeccionIndices
        .map((idx) => capSecciones.find((c) => c.indice === idx))
        .filter((c): c is (typeof capSecciones)[number] => Boolean(c))
      const res = await generarSeccionLiquid({
        sessionId: id,
        userId: row.user_id,
        seccion,
        assetsSeccion: assetsSec,
        sistemaVisual: bp.sistemaVisual,
        ficha,
        sourceDomain: row.source_domain,
        capturaSecciones: capSecsDeEsta,
        estiloPaleta: opciones.estiloPaleta,
        capturaTokens,
        terminosProhibidos,
      })
      mapa.set(seccion.id, res)
      await actualizarClonador(id, { secciones_codigo: activas.map((s) => mapa.get(s.id)!) })
      return res
    })

    return 'ok'
  } catch (e) {
    console.error(`[clonador] pasoGenerarCodigo ${id} falló:`, e)
    return 'error'
  }
}

export async function pasoCerrarGeneracion(id: string): Promise<'listo' | 'parcial' | 'error'> {
  'use step'
  const row = await cargar(id)
  const bpP = BlueprintPaginaSchema.safeParse(row.blueprint)
  const assets = leerAssets(row.assets)
  const codigo = leerCodigo(row.secciones_codigo)
  const secActivas = new Set(bpP.success ? bpP.data.secciones.filter((s) => s.activa).map((s) => s.id) : [])
  const assetsRequeridos = bpP.success
    ? new Set(bpP.data.assets.filter((a) => a.activo && secActivas.has(a.seccionId)).map((a) => a.id))
    : new Set<string>()

  const hayCodigoListo = codigo.some((c) => c.estado === 'listo')
  if (!hayCodigoListo) {
    await actualizarClonador(id, {
      generacion_estado: 'error',
      generacion_error: 'No pudimos generar el código Shopify. Vuelve a intentarlo.',
    })
    return 'error'
  }

  const hayAssetError = assets.some((a) => assetsRequeridos.has(a.id) && a.estado === 'error')
  const hayCodigoError = codigo.some((c) => c.estado === 'error')
  const estado = hayAssetError || hayCodigoError ? 'parcial' : 'listo'

  let previewHtml = row.preview_html
  if (bpP.success) {
    const fichaRow = await getFichaRow(row.ficha_id, row.user_id)
    const ficha = fichaRow ? toFicha(fichaRow) : null
    previewHtml = ensamblarPreviewHtml({
      productoNombre: ficha?.nombre ?? (row.titulo || row.source_domain),
      productoPrecio: ficha?.precio,
      sistemaVisual: bpP.data.sistemaVisual,
      secciones: codigo,
      assets,
      incluirStickyBar: leerOpcionesClonador(row.opciones).incluirStickyBar,
    })
  }

  await actualizarClonador(id, {
    preview_html: previewHtml,
    generacion_estado: estado,
    generacion_error: hayAssetError
      ? 'Algunas imágenes no se generaron. Puedes reintentarlas individualmente desde el panel.'
      : null,
  })
  return estado
}

export async function pasoRegenerarAsset(
  id: string,
  assetId: string,
  instruccion: string | null,
  owner: CreditOwner | null,
): Promise<'listo' | 'error'> {
  'use step'
  try {
    const row = await cargar(id)
    const bpP = BlueprintPaginaSchema.safeParse(row.blueprint)
    const capP = CapturaPaginaSchema.safeParse(row.captura)
    if (!bpP.success || !capP.success) return 'error'
    const asset = bpP.data.assets.find((a) => a.id === assetId)
    if (!asset) return 'error'
    const fichaRow = await getFichaRow(row.ficha_id, row.user_id)
    if (!fichaRow) return 'error'
    const ficha = toFicha(fichaRow)

    const r = await generarAsset({
      sessionId: id,
      userId: row.user_id,
      owner,
      asset,
      sistemaVisual: bpP.data.sistemaVisual,
      ficha,
      captura: capP.data,
      instruccionExtra: instruccion,
    })

    const mapa = new Map<string, AssetGenerado>(leerAssets(row.assets).map((a) => [a.id, a]))
    mapa.set(assetId, r.asset)
    const nuevosAssets = bpP.data.assets.map((a) => mapa.get(a.id)!).filter(Boolean)
    const codigo = leerCodigo(row.secciones_codigo)
    const previewHtml = codigo.length
      ? ensamblarPreviewHtml({
          productoNombre: ficha.nombre,
          productoPrecio: ficha.precio,
          sistemaVisual: bpP.data.sistemaVisual,
          secciones: codigo,
          assets: nuevosAssets,
          incluirStickyBar: leerOpcionesClonador(row.opciones).incluirStickyBar,
        })
      : row.preview_html

    await actualizarClonador(id, {
      assets: nuevosAssets,
      preview_html: previewHtml,
    })
    return r.asset.estado === 'listo' ? 'listo' : 'error'
  } catch (e) {
    console.error(`[clonador] pasoRegenerarAsset ${id}/${assetId} falló:`, e)
    return 'error'
  }
}
