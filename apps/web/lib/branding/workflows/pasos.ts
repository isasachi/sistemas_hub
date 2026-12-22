// Los PASOS durables de la herramienta nueva de branding (Workflow SDK, `"use step"`). Mismo
// criterio que anuncios (`lib/anuncios/workflows/pasos.ts`):
//
// ⚠️ LOS PASOS QUE GENERAN UNA IMAGEN NO TIRAN: marcan el resultado y devuelven. Un paso que tira se
// REINTENTA, y reintentar una imagen es pagar otra; `imagen()` ya trae su respaldo adentro.
// La LECTURA de la dirección sí tira (texto barato: reintentarla es lo correcto).
//
// ⚠️ El crédito se cobra AL TERMINAR BIEN (`recordGenQuota`). `session_id`: la marca para la
// identidad, la etiqueta y el mockup (tope por paso = 1 + 3 rehechas de cada pieza) y el id de CADA
// logo para los logos (así la tanda de 4 no choca con ese tope).
import { FatalError } from 'workflow'
import { conFotoDeMarca } from '@ph/shared'
import { imagen, type ImagenEntrada } from '@/lib/ai-sdk'
import type { CreditOwner } from '@/lib/credits'
import type { Ficha } from '@/lib/client/types'
import type { PiezaMarca } from '@/lib/client/ports/branding'
import { getFichaRow, patchFichaRow, toFicha } from '@/lib/fichas/db'
import { checkGenQuota, recordGenQuota } from '@/lib/gen-quota'
import { fetchAsBase64, uploadToStorage } from '@/lib/storage'
import { recortarProducto } from '@/lib/anuncios/recorte'
import { aspectFor, RESPALDO_POR_ETAPA } from '../generation'
import { escribirConcepto, leerSistemaDeMarca } from '../direccion'
import { getMarcaInterna, getRebrandingInterno, logoAvance, piezaAvance, updateMarca, type ClavePieza, type ClaveRebranding, type MarcaRow } from '../marcas-db'
import { promptRebranding } from '../prompts-rebranding'
import { referenciaDe, type FotoMockup } from '../marcas'
import { promptEtiqueta, promptIdentidad, promptLogo, promptMockup } from '../prompts-marca'
import { analizarReferenciasFicha, fotosReferenciaDeFicha, referenciaVigente, type ReferenciaVisual } from '../referencias-ficha'

const MAX_FOTO = 10 * 1024 * 1024

async function cargar(marcaId: string): Promise<MarcaRow> {
  const row = await getMarcaInterna(marcaId)
  if (!row) throw new FatalError(`marca ${marcaId} no existe (¿se eliminó?)`)
  return row
}

async function fichaDe(row: MarcaRow) {
  const f = row.ficha_id ? await getFichaRow(row.ficha_id, row.user_id) : null
  if (!f) throw new FatalError(`la ficha de la marca ${row.id} ya no existe`)
  return toFicha(f)
}

const bajar = async (url: string) => {
  const b = await fetchAsBase64(url, MAX_FOTO)
  return { data: Buffer.from(b.data, 'base64'), mediaType: b.mimeType }
}

const bajarSeguro = async (url: string): Promise<ImagenEntrada | null> => {
  try {
    return await bajar(url)
  } catch (e) {
    console.warn(`[branding] no se pudo bajar referencia ${url}`, e)
    return null
  }
}

/**
 * Reutiliza el análisis cacheado en `image_analysis` si las fotos de la ficha no cambiaron; si no,
 * analiza las fotos de referencia (excluyendo `branding`) y guarda el resultado.
 */
async function asegurarReferencias(row: MarcaRow, ficha: Ficha): Promise<ReferenciaVisual | null> {
  const vigente = referenciaVigente(row.image_analysis, ficha.fotos)
  if (vigente) return vigente
  const candidatas = fotosReferenciaDeFicha(ficha.fotos)
  if (!candidatas.length) return null
  const resultados = await Promise.allSettled(
    candidatas.map(async (f) => ({ url: f.url, ...(await bajar(f.url)) })),
  )
  const descargadas = resultados.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
  if (!descargadas.length) return null
  const ref = await analizarReferenciasFicha(descargadas, ficha.nombre)
  await updateMarca(row.id, { image_analysis: ref })
  return ref
}

/** El mensaje del tope (sin créditos, límite de rehechas) para el usuario. */
async function motivoBloqueo(blocked: Response, porDefecto: string): Promise<string> {
  const body = (await blocked.json().catch(() => ({}))) as { error?: string }
  return body.error ?? porDefecto
}

const brief = (row: MarcaRow) => ({ nombre: row.brand_name ?? '', vibras: row.vibras ?? [], estilos: row.estilos ?? [] })

// ─── Dirección ───────────────────────────────────────────────────────────────

const FALLO_DIRECCION = 'No salió la dirección de marca y no se cobró. Vuelve a proponerla.'

/** Analiza y cachea las referencias visuales de la ficha. Texto barato: se reintenta si falla. */
export async function analizarReferencias(marcaId: string): Promise<void> {
  'use step'
  const row = await cargar(marcaId)
  const ficha = await fichaDe(row)
  const ref = await asegurarReferencias(row, ficha)
  if (ref) console.log(`[branding] marca ${marcaId}: referencias analizadas (brandingEnProducto=${ref.brandingEnProducto})`)
}

/** El board de identidad: el prompt maestro de siempre con la ficha, sus referencias y el panel. Nunca tira. */
export async function generarIdentidad(marcaId: string, owner: CreditOwner | null): Promise<'listo' | 'error'> {
  'use step'
  try {
    const row = await cargar(marcaId)
    if (row.mockup_url) return 'listo' // un intento anterior del run ya la hizo
    const q = await checkGenQuota('branding-identidad', owner)
    if (q.blocked) {
      await updateMarca(marcaId, { direccion_error: await motivoBloqueo(q.blocked, FALLO_DIRECCION) })
      return 'error'
    }
    const ficha = await fichaDe(row)
    const ref = await asegurarReferencias(row, ficha).catch((e) => {
      console.warn(`[branding] marca ${marcaId}: análisis de referencias falló en identidad`, e)
      return null
    })
    const imagenes: ImagenEntrada[] = []
    let refUsada: ReferenciaVisual | null = null
    if (ref) {
      const marcaImg = await bajarSeguro(ref.fotoMarcaUrl)
      if (marcaImg) {
        imagenes.push(marcaImg)
        if (ref.fotoProductoUrl && ref.fotoProductoUrl !== ref.fotoMarcaUrl) {
          const prodImg = await bajarSeguro(ref.fotoProductoUrl)
          if (prodImg) {
            imagenes.push(prodImg)
            refUsada = ref
          } else {
            refUsada = { ...ref, fotoProductoUrl: ref.fotoMarcaUrl }
          }
        } else {
          refUsada = { ...ref, fotoProductoUrl: ref.fotoMarcaUrl }
        }
      }
    }
    const out = await imagen({
      name: 'branding_identidad', imagenes, texto: promptIdentidad(ficha, brief(row), refUsada),
      aspectRatio: aspectFor('identidad') as `${number}:${number}`, respaldo: RESPALDO_POR_ETAPA.identidad,
    })
    const url = await uploadToStorage(marcaId, out.data, out.mediaType, 'identidad')
    // `mockup_url` = la identidad: la convención de columnas del flujo viejo (la lee la landing).
    await updateMarca(marcaId, { mockup_url: url, direccion_error: null })
    await recordGenQuota(marcaId, 'branding-identidad', row.user_id)
    console.log(`[branding] marca ${marcaId}: identidad por ${out.model}`)
    return 'listo'
  } catch (e) {
    console.error(`[branding] identidad de ${marcaId} falló`, e)
    await updateMarca(marcaId, { direccion_error: FALLO_DIRECCION }).catch(() => {})
    return 'error'
  }
}

/** Paleta, tipografía y concepto, leídos del board. Tira si falla (texto: se reintenta). */
export async function leerDireccion(marcaId: string): Promise<void> {
  'use step'
  const row = await cargar(marcaId)
  if (!row.mockup_url) throw new FatalError(`la marca ${marcaId} no tiene board`)
  if (row.brand_system && row.concepto) return
  const ficha = await fichaDe(row)
  const board = await bajar(row.mockup_url)
  const [{ sistema, model }, concepto] = await Promise.all([
    leerSistemaDeMarca(board),
    escribirConcepto(board, brief(row), ficha.nombre),
  ])
  await updateMarca(marcaId, { brand_system: sistema, concepto, direccion_error: null })
  console.log(`[branding] marca ${marcaId}: dirección leída por ${model}`)
}

export async function fallarDireccion(marcaId: string, mensaje: string): Promise<void> {
  'use step'
  await updateMarca(marcaId, { direccion_error: mensaje })
}

// ─── Logos ───────────────────────────────────────────────────────────────────

/** Un logo de la tanda, a partir del board. Nunca tira. */
export async function generarLogo(marcaId: string, logo: { id: string; opcion: number }, ronda: number, owner: CreditOwner | null): Promise<'listo' | 'error'> {
  'use step'
  try {
    const row = await cargar(marcaId)
    if ((row.logos ?? []).some((l) => l.id === logo.id)) return 'listo'
    if (!row.mockup_url) throw new Error('la marca no tiene board')
    const q = await checkGenQuota('branding-logo', owner)
    if (q.blocked) {
      console.warn(`[branding] logo ${logo.id} bloqueado: ${await motivoBloqueo(q.blocked, 'sin créditos')}`)
      await logoAvance(marcaId, null)
      return 'error'
    }
    const ficha = await fichaDe(row)
    const ref = await asegurarReferencias(row, ficha).catch((e) => {
      console.warn(`[branding] marca ${marcaId}: análisis de referencias falló en logo`, e)
      return null
    })
    const imagenes: ImagenEntrada[] = [await bajar(row.mockup_url)]
    let refLogoUsada: ReferenciaVisual | null = null
    if (ref?.tieneLogoReferencia && ref.fotoMarcaUrl) {
      const refImg = await bajarSeguro(ref.fotoMarcaUrl)
      if (refImg) {
        imagenes.push(refImg)
        refLogoUsada = ref
      }
    }
    const out = await imagen({
      name: 'branding_logo', imagenes,
      texto: promptLogo(row.brand_name ?? '', logo.opcion, { brief: brief(row), ref: refLogoUsada }),
      aspectRatio: '1:1', respaldo: RESPALDO_POR_ETAPA.logo,
    })
    const url = await uploadToStorage(marcaId, out.data, out.mediaType, `logo-${logo.id}`)
    await logoAvance(marcaId, { id: logo.id, url, ronda, modelo: out.model })
    await recordGenQuota(logo.id, 'branding-logo', row.user_id)
    return 'listo'
  } catch (e) {
    console.error(`[branding] logo ${logo.id} de ${marcaId} falló`, e)
    await logoAvance(marcaId, null).catch(() => {})
    return 'error'
  }
}

// ─── Etiqueta y mockup ───────────────────────────────────────────────────────

const FALLO_PIEZA = 'No salió y no se cobró. Vuelve a generarla.'
/** La columna del flujo viejo de cada pieza (la landing y el kit viejo las leen). */
const COLUMNA: Record<ClavePieza, 'label_url' | 'container_url'> = { etiqueta: 'label_url', mockup: 'container_url' }

/**
 * Etiqueta o mockup con el logo elegido. Imágenes, en este orden (los prompts las nombran así):
 * [el board, el logo elegido, la forma (solo el mockup, si hay): el envase que subió el usuario o una
 * foto del producto]. Nunca tira.
 */
export async function generarPieza(
  marcaId: string, clave: ClavePieza, logoId: string, foto: FotoMockup | null, owner: CreditOwner | null,
): Promise<'listo' | 'error'> {
  'use step'
  const base: PiezaMarca = { estado: 'generando', imagenUrl: null, logoId, ...(clave === 'mockup' ? referenciaDe(foto) : {}) }
  try {
    const row = await cargar(marcaId)
    // La ruta la pasó a `generando` antes de lanzar: si ya está lista, la hizo un intento anterior
    // de este mismo paso (que se cayó después de guardar) y no se paga dos veces.
    const ya = row.piezas?.[clave]
    if (ya?.estado === 'listo' && ya.logoId === logoId) return 'listo'
    const logo = (row.logos ?? []).find((l) => l.id === logoId)
    if (!row.mockup_url || !logo) throw new Error('faltan el board o el logo')
    const q = await checkGenQuota(`branding-${clave}`, owner)
    if (q.blocked) {
      await piezaAvance(marcaId, clave, { ...base, estado: 'error', error: await motivoBloqueo(q.blocked, FALLO_PIEZA) }, true)
      return 'error'
    }
    const ficha = await fichaDe(row)
    const ref = await asegurarReferencias(row, ficha).catch((e) => {
      console.warn(`[branding] marca ${marcaId}: análisis de referencias falló en ${clave}`, e)
      return null
    })
    const boardImg = await bajar(row.mockup_url)
    const briefActual = brief(row)
    let imagenes: ImagenEntrada[]
    let texto: string

    if (clave === 'etiqueta') {
      const logoImg = await bajar(logo.url)
      imagenes = [boardImg, logoImg]
      if (ref?.fotoMarcaUrl) {
        const refImg = await bajarSeguro(ref.fotoMarcaUrl)
        if (refImg) imagenes.push(refImg)
      }
      texto = promptEtiqueta(row.brand_name ?? '', {
        brief: briefActual,
        ref,
        conImagenReferencia: imagenes.length === 3,
      })
    } else {
      // Para el mockup preferimos: (1) envase subido en Branding, (2) foto subida en la ficha,
      // (3) foto de producto limpia elegida por el análisis (evita banners/collages), (4) foto recibida.
      const fotoLimpia = ref?.fotoProductoUrl
        ? ficha.fotos.find((f) => f.url === ref.fotoProductoUrl && f.origen !== 'branding')
        : undefined
      const fotoMockup: FotoMockup | null =
        foto?.origen === 'envase' || foto?.origen === 'subida'
          ? foto
          : fotoLimpia
            ? { url: fotoLimpia.url, origen: fotoLimpia.origen === 'tienda' ? 'tienda' : 'subida' }
            : foto
      let fotoProcesada: ImagenEntrada | null = null
      if (fotoMockup) {
        const f = await bajar(fotoMockup.url)
        // La foto de la tienda es una infografía del anunciante y el envase puede venir en cualquier
        // escena: se recorta el objeto para que el modelo tome su forma y no el fondo, los sellos ni la
        // etiqueta (mismo criterio que anuncios, `recorte.ts`). Si no hay caja, va la foto entera.
        const recorte = fotoMockup.origen !== 'subida' ? await recortarProducto(f.data, f.mediaType) : null
        fotoProcesada = recorte ? { data: recorte, mediaType: 'image/png' } : f
      }
      const forma = fotoProcesada && fotoMockup ? (fotoMockup.origen === 'envase' ? 'envase' : 'producto') : null
      if (forma === 'producto' && ref?.brandingEnProducto === 'ninguno') {
        // Sin branding en el cuerpo físico: NO adjuntamos el logo para no tentar al modelo a estamparlo.
        imagenes = [boardImg, fotoProcesada!]
      } else {
        const logoImg = await bajar(logo.url)
        imagenes = fotoProcesada ? [boardImg, logoImg, fotoProcesada] : [boardImg, logoImg]
      }
      texto = promptMockup(row.brand_name ?? '', forma, {
        brief: briefActual,
        ref,
        brandSystem: row.brand_system,
      })
    }
    const out = await imagen({
      name: `branding_${clave}`, imagenes, texto,
      aspectRatio: aspectFor(clave) as `${number}:${number}`, respaldo: RESPALDO_POR_ETAPA[clave],
    })
    const url = await uploadToStorage(marcaId, out.data, out.mediaType, clave)
    await piezaAvance(marcaId, clave, { ...base, estado: 'listo', imagenUrl: url }, true)
    await updateMarca(marcaId, { [COLUMNA[clave]]: url })
    await recordGenQuota(marcaId, `branding-${clave}`, row.user_id)
    console.log(`[branding] marca ${marcaId}: ${clave} por ${out.model}`)
    return 'listo'
  } catch (e) {
    console.error(`[branding] ${clave} de ${marcaId} falló`, e)
    await piezaAvance(marcaId, clave, { ...base, estado: 'error', error: FALLO_PIEZA }, true).catch(() => {})
    return 'error'
  }
}

/**
 * El mockup pasa a ser la foto PRINCIPAL de la ficha (el usuario vende con marca propia; anuncios y
 * video la usan). Lo hace el servidor al terminar: el usuario puede cerrar la pestaña antes. La
 * vista lo repite como red (`conFotoDeMarca` deja una sola foto de marca).
 */
export async function fijarFotoDeFicha(marcaId: string): Promise<void> {
  'use step'
  const row = await cargar(marcaId)
  const url = row.piezas?.mockup?.estado === 'listo' ? row.piezas.mockup.imagenUrl : null
  if (!url || !row.ficha_id) return
  const ficha = await fichaDe(row)
  if (ficha.fotos[0]?.url === url) return
  await patchFichaRow(row.ficha_id, row.user_id, { fotos: conFotoDeMarca(ficha.fotos, url) })
}

// ─── Rebranding ──────────────────────────────────────────────────────────────

const FALLO_REBRANDING = 'No salió y no se cobró. Vuelve a generarla.'
/** La columna del flujo viejo de cada pieza (la landing y el kit viejo las leen). */
const COLUMNA_REB: Record<ClaveRebranding, 'logo_url' | 'label_url' | 'container_url'> = { logo: 'logo_url', etiqueta: 'label_url', mockup: 'container_url' }

/**
 * Una pieza del rebranding: la foto del producto con su marca actual → la misma pieza con el nombre
 * nuevo. Una sola imagen de entrada, sin recortar: la etiqueta entera es lo que se reproduce. Va SIN
 * la regla de idioma: el texto de la etiqueta se queda en su idioma (ver `prompts-rebranding.ts`).
 * Nunca tira.
 */
export async function generarPiezaRebranding(id: string, clave: ClaveRebranding, owner: CreditOwner | null): Promise<'listo' | 'error'> {
  'use step'
  const base: PiezaMarca = { estado: 'generando', imagenUrl: null, logoId: null }
  try {
    const row = await getRebrandingInterno(id)
    if (!row) throw new FatalError(`rebranding ${id} no existe (¿se eliminó?)`)
    if (!row.uploaded_image_url || !row.brand_name) throw new Error('faltan la foto o el nombre nuevo')
    const q = await checkGenQuota(`branding-${clave}`, owner)
    if (q.blocked) {
      await piezaAvance(id, clave, { ...base, estado: 'error', error: await motivoBloqueo(q.blocked, FALLO_REBRANDING) }, true)
      return 'error'
    }
    const out = await imagen({
      name: `branding_rebranding_${clave}`,
      imagenes: [await bajar(row.uploaded_image_url)],
      texto: promptRebranding(clave, row.brand_name, row.image_analysis?.marcaActual ?? null, row.image_analysis?.composicion ?? null),
      aspectRatio: aspectFor(clave) as `${number}:${number}`,
      respaldo: RESPALDO_POR_ETAPA[clave],
      reglaIdioma: false,
    })
    const url = await uploadToStorage(id, out.data, out.mediaType, `rebranding-${clave}`)
    await piezaAvance(id, clave, { ...base, estado: 'listo', imagenUrl: url }, true)
    await updateMarca(id, { [COLUMNA_REB[clave]]: url })
    await recordGenQuota(id, `branding-${clave}`, row.user_id)
    console.log(`[branding] rebranding ${id}: ${clave} por ${out.model}`)
    return 'listo'
  } catch (e) {
    console.error(`[branding] rebranding ${clave} de ${id} falló`, e)
    await piezaAvance(id, clave, { ...base, estado: 'error', error: FALLO_REBRANDING }, true).catch(() => {})
    return 'error'
  }
}

/** Cierra la generación en curso (la vista deja de esperar). */
export async function terminar(marcaId: string): Promise<void> {
  'use step'
  await updateMarca(marcaId, { en_curso: null, generation_status: 'done' })
}
