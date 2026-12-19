// Generación de assets propios (imágenes IA optimizadas a .webp + SVGs limpios)
// para el Clonador de Product Page (2026-12-19, Fase 2).
//
// - Imágenes (`tipo === 'imagen'`): gastan 1 crédito (`clonador-asset:<id>`). Se generan con
//   `imagen()` (`gpt-image-2.5-sunburst` primario + `NANO_BANANA_PRO` respaldo), se optimizan
//   con `sharp` a WebP <= 1400 px y se guardan en Supabase Storage.
// - SVGs (`tipo === 'svg'`): 0 créditos (`clonador-svg`). Se sanitizan estrictamente en código.
import sharp from 'sharp'
import { z } from 'zod'
import { fotoPropia, type CapturaPagina } from '@ph/shared'
import { imagen, structured, type ImagenEntrada } from '@/lib/ai-sdk'
import type { CreditOwner } from '@/lib/credits'
import type { Ficha } from '@/lib/client/types'
import { checkGenQuota, recordGenQuota } from '@/lib/gen-quota'
import { NANO_BANANA_PRO } from '@/lib/modelos'
import { fetchAsBuffer, uploadToStorage } from '@/lib/storage'
import type { AssetGenerado, BlueprintAsset, SistemaVisual } from './schemas'

const MAX_SVG_BYTES = 12_288
const MAX_IMG_WIDTH = 1400

const SvgOut = z.object({
  svg: z.string().describe('Código SVG vectorial limpio (<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">...</svg>), estilo moderno stroke/duotone, sin scripts ni URLs externas.'),
})

const SvgsBatchOut = z.object({
  items: z.array(
    z.object({
      id: z.string().describe('ID exacto del asset solicitado.'),
      svg: z.string().describe('Código SVG vectorial limpio (<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">...</svg>), sin scripts ni URLs externas.'),
    }),
  ).describe('Un elemento por cada ícono solicitado.'),
})

/** Sanitizador estricto para SVGs generados por IA o re-empaquetados para Shopify. */
export function sanitizarSvg(raw: string | null | undefined): string | null {
  if (!raw) return null
  const match = raw.trim().match(/<svg[\s\S]*?<\/svg>/i)
  if (!match) return null
  const svg = match[0].trim()
  if (svg.length > MAX_SVG_BYTES) return null

  if (/<\s*(script|iframe|object|embed|foreignObject|link|style|meta)\b/i.test(svg)) return null
  if (/\son[a-z]+\s*=/i.test(svg)) return null
  if (/javascript\s*:/i.test(svg)) return null
  if (/data\s*:\s*(?!image\/)/i.test(svg)) return null

  // Bloquear URLs externas excepto el namespace oficial de SVG
  const urls = svg.match(/https?:\/\/[^\s"'<>)]+/gi) ?? []
  if (urls.some((u) => !/^https?:\/\/www\.w3\.org\/2000\/svg\/?$/i.test(u))) return null

  if (!/xmlns\s*=/i.test(svg)) {
    return svg.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"')
  }
  return svg
}

function svgFallback(acento: string): string {
  const color = /^#[0-9a-fA-F]{6}$/.test(acento) ? acento : '#111111'
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.3 2.3 4.7-5"/></svg>`
}

/** Recolorea trazos/rellenos sólidos de un SVG DOM limpio al color de acento del sistema visual. */
export function recolorearSvg(svgSanitizado: string, acento: string): string {
  const color = /^#[0-9a-fA-F]{6}$/.test(acento.trim()) ? acento.trim().toUpperCase() : '#111111'
  const esPreservado = (val: string) => {
    const v = val.trim().toLowerCase()
    return (
      !v ||
      v === 'none' ||
      v === 'transparent' ||
      v === 'currentcolor' ||
      v === 'white' ||
      v === '#fff' ||
      v === '#ffffff' ||
      v.startsWith('url(')
    )
  }
  return svgSanitizado.replace(/\b(stroke|fill)\s*=\s*(["'])([^"']+)\2/gi, (full, attr: string, q: string, val: string) => {
    if (esPreservado(val)) return full
    return `${attr}=${q}${color}${q}`
  })
}

/**
 * Resuelve todos los assets SVG pendientes de una sola vez:
 * 1. Si el DOM capturado ya trae un SVG limpio para `assetOrigenId`, lo sanitiza y recolorea (0 ms, 0 LLM calls).
 * 2. Para los restantes, genera TODOS en una sola llamada `structured()` por lote.
 */
export async function generarSvgsEnLote(args: {
  sessionId: string
  userId: string
  assets: BlueprintAsset[]
  sistemaVisual: SistemaVisual
  captura: CapturaPagina
}): Promise<AssetGenerado[]> {
  const { sessionId, userId, assets, sistemaVisual, captura } = args
  if (!assets.length) return []

  const now = new Date().toISOString()
  const porId = new Map<string, AssetGenerado>()
  const faltantes: BlueprintAsset[] = []

  for (const a of assets) {
    if (a.assetOrigenId) {
      const origen = captura.assets.find((x) => x.id === a.assetOrigenId && x.tipo === 'svg' && x.svgCodigo)
      const limpio = sanitizarSvg(origen?.svgCodigo)
      if (limpio) {
        porId.set(a.id, {
          id: a.id,
          archivo: a.archivo,
          seccionId: a.seccionId,
          tipo: 'svg',
          estado: 'listo',
          url: null,
          svgCodigo: recolorearSvg(limpio, sistemaVisual.acento),
          modelo: 'dom-recolor',
          error: null,
          actualizadoEn: now,
        })
        continue
      }
    }
    faltantes.push(a)
  }

  if (faltantes.length > 0) {
    let batchModel = 'fallback-svg'
    const generados = new Map<string, string>()
    try {
      const { output, model } = await structured({
        name: 'clonador_svgs_batch',
        schema: SvgsBatchOut,
        system: 'Eres un diseñador de íconos vectoriales minimalistas para ecommerce. Devuelve TODOS los SVGs solicitados en una sola respuesta, cada uno limpio, legible a 24-64 px, usando el color de acento indicado.',
        content: [{
          type: 'text',
          text: JSON.stringify(
            {
              acento: sistemaVisual.acento,
              fondo: sistemaVisual.fondo,
              requisitos: 'Cada item debe tener viewBox="0 0 24 24" (o "0 0 48 48" si es badge), sin scripts, sin <style>, sin eventos ni URLs externas.',
              iconos: faltantes.map((f) => ({ id: f.id, rol: f.rol, descripcion: f.descripcion })),
            },
            null,
            2,
          ),
        }],
        intentos: 2,
        maxRetries: 0,
        timeoutMs: 45_000,
        validate: (o) => {
          const malos = o.items.filter((it) => !sanitizarSvg(it.svg)).map((it) => it.id)
          if (malos.length) return `Estos SVGs no pasaron sanitización: ${malos.join(', ')}. Devuélvelos puros.`
          return null
        },
      })
      batchModel = model
      for (const it of output.items) {
        const s = sanitizarSvg(it.svg)
        if (s) generados.set(it.id, s)
      }
    } catch (e) {
      console.warn(`[clonador/assets] lote SVG (${faltantes.length}) falló, usando fallback:`, e instanceof Error ? e.message : e)
    }

    for (const a of faltantes) {
      const code = generados.get(a.id)
      porId.set(a.id, {
        id: a.id,
        archivo: a.archivo,
        seccionId: a.seccionId,
        tipo: 'svg',
        estado: 'listo',
        url: null,
        svgCodigo: code ?? svgFallback(sistemaVisual.acento),
        modelo: code ? batchModel : 'fallback-svg',
        error: null,
        actualizadoEn: now,
      })
    }
  }

  await recordGenQuota(sessionId, 'clonador-svg', userId)
  return assets.map((a) => porId.get(a.id)!)
}

export interface ResultadoGenerarAsset {
  asset: AssetGenerado
  bloqueadoPorCreditos?: boolean
}

export async function generarAsset(args: {
  sessionId: string
  userId: string
  owner: CreditOwner | null
  asset: BlueprintAsset
  sistemaVisual: SistemaVisual
  ficha: Ficha
  captura: CapturaPagina
  instruccionExtra?: string | null
}): Promise<ResultadoGenerarAsset> {
  const { sessionId, userId, owner, asset, sistemaVisual, ficha, captura, instruccionExtra } = args
  const now = new Date().toISOString()

  if (asset.tipo === 'svg') {
    let svgCodigo: string | null = null
    let modelo: string | null = null
    try {
      const { output, model } = await structured({
        name: 'clonador_svg',
        schema: SvgOut,
        system: 'Eres un diseñador de íconos vectoriales minimalistas para ecommerce. Devuelve únicamente un `<svg>` limpio, legible a 24-64 px, usando el color de acento indicado.',
        content: [{
          type: 'text',
          text: [
            `Diseña un ícono SVG para: ${asset.descripcion}`,
            `Rol visual: ${asset.rol}`,
            `Color de acento principal: ${sistemaVisual.acento}`,
            `Fondo donde se mostrará: ${sistemaVisual.fondo}`,
            ...(instruccionExtra?.trim() ? [`Cambio solicitado: ${instruccionExtra.trim()}`] : []),
            'Requisitos: viewBox="0 0 24 24" (o "0 0 48 48" si es badge), sin texto embebido complejo, sin scripts ni referencias externas.',
          ].join('\n'),
        }],
        intentos: 2,
        maxRetries: 0,
        timeoutMs: 30_000,
        validate: (o) => (sanitizarSvg(o.svg) ? null : 'El SVG no pasó sanitización o falta la etiqueta <svg>...</svg>. Devuelve un SVG puro sin <script>, <style>, eventos ni URLs externas.'),
      })
      svgCodigo = sanitizarSvg(output.svg)
      modelo = model
    } catch (e) {
      console.warn(`[clonador/assets] svg ${asset.id} falló, usando fallback:`, e instanceof Error ? e.message : e)
    }

    await recordGenQuota(sessionId, 'clonador-svg', userId)
    return {
      asset: {
        id: asset.id,
        archivo: asset.archivo,
        seccionId: asset.seccionId,
        tipo: 'svg',
        estado: 'listo',
        url: null,
        svgCodigo: svgCodigo ?? svgFallback(sistemaVisual.acento),
        modelo: modelo ?? 'fallback-svg',
        error: null,
        actualizadoEn: now,
      },
    }
  }

  // Imagen IA (1 crédito)
  const kind = `clonador-asset:${asset.id}`
  const { blocked } = await checkGenQuota(kind, owner)
  if (blocked) {
    const body = (await blocked.json().catch(() => ({}))) as { error?: string }
    return {
      bloqueadoPorCreditos: true,
      asset: {
        id: asset.id,
        archivo: asset.archivo,
        seccionId: asset.seccionId,
        tipo: 'imagen',
        estado: 'error',
        url: null,
        svgCodigo: null,
        modelo: null,
        error: body.error ?? 'No tienes créditos suficientes para generar esta imagen.',
        actualizadoEn: now,
      },
    }
  }

  try {
    const referencias: ImagenEntrada[] = []
    const notasRef: string[] = []

    if (asset.usaProducto) {
      const propia = fotoPropia(ficha.fotos)
      if (propia) {
        const buf = await fetchAsBuffer(propia.url)
        referencias.push({ data: buf.buffer, mediaType: buf.mimeType })
        notasRef.push(`Image ${referencias.length} is the USER's real product photo. Reproduce this exact product packaging, shape, colors and label faithfully.`)
      }
    }

    if (asset.assetOrigenId) {
      const origen = captura.assets.find((a) => a.id === asset.assetOrigenId && a.urlCopia)
      if (origen?.urlCopia) {
        try {
          const refBuf = await fetchAsBuffer(origen.urlCopia)
          referencias.push({ data: refBuf.buffer, mediaType: refBuf.mimeType })
          notasRef.push(`Image ${referencias.length} is ONLY a layout/composition/framing reference. Do NOT copy its product, brand, logo, text or faces; create an original photo for the user's product.`)
        } catch (e) {
          console.warn(`[clonador/assets] ref ${asset.assetOrigenId} omitida:`, e instanceof Error ? e.message : e)
        }
      }
    }

    const textoPrompt = [
      `Create a high-converting ecommerce visual asset for the product "${ficha.nombre}".`,
      `Role: ${asset.rol}.`,
      `Visual description: ${asset.prompt}`,
      `Brand palette harmony: background ${sistemaVisual.fondo}, surface ${sistemaVisual.superficie}, accent ${sistemaVisual.acento}.`,
      ...notasRef,
      ...(instruccionExtra?.trim() ? [`User adjustment request (apply precisely): ${instruccionExtra.trim()}`] : []),
      'Clean commercial photography / graphic aesthetic, sharp focus, no watermarks, no competitor logos, no random text overlays.',
    ].join('\n')

    const res = await imagen({
      name: `clonador-${asset.id}`,
      imagenes: referencias,
      texto: textoPrompt,
      aspectRatio: asset.aspectRatio,
      respaldo: NANO_BANANA_PRO,
      maxRetries: 0,
      timeoutMs: 90_000,
      timeoutGoogleMs: 60_000,
      reglaIdioma: false,
    })

    const webp = await sharp(res.data)
      .resize({ width: MAX_IMG_WIDTH, withoutEnlargement: true })
      .webp({ quality: 86 })
      .toBuffer()

    const publicUrl = await uploadToStorage(`clonador/${sessionId}/assets`, webp, 'image/webp', asset.id)
    await recordGenQuota(sessionId, kind, userId)

    return {
      asset: {
        id: asset.id,
        archivo: asset.archivo,
        seccionId: asset.seccionId,
        tipo: 'imagen',
        estado: 'listo',
        url: publicUrl,
        svgCodigo: null,
        modelo: res.model,
        error: null,
        actualizadoEn: now,
      },
    }
  } catch (e) {
    console.error(`[clonador/assets] imagen ${asset.id} falló:`, e)
    return {
      asset: {
        id: asset.id,
        archivo: asset.archivo,
        seccionId: asset.seccionId,
        tipo: 'imagen',
        estado: 'error',
        url: null,
        svgCodigo: null,
        modelo: null,
        error: 'No pudimos generar esta imagen y no se cobró crédito. Vuelve a intentarlo.',
        actualizadoEn: now,
      },
    }
  }
}
