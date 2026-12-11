// Los PASOS durables del generador de anuncios (Workflow SDK, `"use step"`). Cada uno corre con
// Node completo, se reintenta solo y su resultado queda en el log del run: si la función se cae a
// mitad de un lote, el run retoma desde el último paso terminado y no vuelve a pagar lo que ya hizo.
//
// ⚠️ LOS PASOS QUE GENERAN NO TIRAN: marcan la pieza en `error` y devuelven. Un paso que tira se
// REINTENTA, y un reintento de imagen es otra imagen pagada; el modelo de imagen ya trae su propio
// respaldo adentro (`imagen()`), así que reintentar el paso entero solo duplica el gasto.
// Los que preparan (insumos, redacción) sí tiran: son texto barato y reintentarlos es lo correcto.
//
// ⚠️ El crédito se cobra AL TERMINAR BIEN (`recordGenQuota` con session_id = id de la pieza). Una
// pieza que falla, o que se cancela en cola, nunca se cobró.
import { FatalError } from 'workflow'
import { fotoDelProducto } from '@ph/shared'
import { imagen, structured } from '@/lib/ai-sdk'
import type { CreditOwner } from '@/lib/credits'
import { relacionDe } from '@/lib/client/ports/anuncios'
import { getFichaRow, toFicha } from '@/lib/fichas/db'
import { getSession } from '@/lib/db'
import { checkGenQuota, recordGenQuota } from '@/lib/gen-quota'
import { refinePrompt } from '@/lib/gemini'
import { NANO_BANANA_2 } from '@/lib/modelos'
import { PRODUCT_RULE, SOLO_EL_PRODUCTO } from '@/lib/reglas-imagen'
import { fetchAsBase64, uploadToStorage } from '@/lib/storage'
import { AnunciosError, generateAd, refineAd } from '../core'
import { esConceptoId, plantillaDelCatalogo, urlPlantilla, type PlantillaId } from '../catalogo'
import { CONCEPTOS } from '../conceptos'
import { dirigir, varianteElegida, type DireccionAnuncio, type MarcaDeBranding } from '../director'
import { archivoVariante } from '../variantes'
import { listarMarcaRows } from '@/lib/branding/marcas-db'
import {
  angulosDe, getLoteRowInterno, getPieza, piezasDe, updateLote, updatePieza, type AnguloRow, type Insumos, type LoteRow, type PiezaRow,
} from '../lotes-db'
import {
  claveDe, instruccionLibre, instruccionPlantilla, loteSchema, ofertaDe, PRODUCT_RULE_LIBRE, promptRedactor, REDACTOR_SYSTEM, verificarCasillas,
  type Casillas, type Contexto, type Formato,
} from '../plantillas'
import { recortarProducto } from '../recorte'
import { researchMarket } from '../research'
import { ProductScanOut } from '../schemas'

const MAX_FOTO = 10 * 1024 * 1024
const FALLO = 'No se pudo generar este anuncio. No se cobró: pide uno nuevo.'

// ─── Lecturas comunes ────────────────────────────────────────────────────────

async function cargar(loteId: string) {
  const lote = await getLoteRowInterno(loteId)
  if (!lote) throw new FatalError(`lote ${loteId} no existe (¿se eliminó?)`)
  const row = await getFichaRow(lote.ficha_id, lote.user_id)
  if (!row) throw new FatalError(`la ficha del lote ${loteId} ya no existe`)
  return { lote, ficha: toFicha(row) }
}

function contexto(lote: LoteRow, ficha: ReturnType<typeof toFicha>, angulo: AnguloRow | null): Contexto {
  const e = lote.entrada
  return {
    ficha,
    oferta: e.modo === 'plantilla' ? ofertaDe(e.oferta) : { texto: null, pct: null, regalos: false },
    frio: e.modo === 'sin_base' && e.conciencia === 'frio',
    angulo: angulo ? { titulo: angulo.titulo, descripcion: angulo.descripcion, gancho: angulo.gancho } : null,
    research: lote.insumos?.research ?? null,
    scan: lote.insumos?.scan ?? null,
    direccion: lote.insumos?.direccion ?? null,
    relacion: e.modo === 'referencia' ? '4:5' : relacionDe(e),
  }
}

const formatoDe = (p: Pick<PiezaRow, 'plantilla_id'>): Formato => (plantillaDelCatalogo(p.plantilla_id ?? '')?.id ?? 'libre')

/** La imagen de la plantilla que corresponde: sin la franja de oferta si no hay qué ofrecer. */
function archivoDe(id: PlantillaId, ctx: Contexto): string {
  // Un concepto se arma sobre la variante que eligió el director (o la de la miniatura).
  if (esConceptoId(id)) return archivoVariante(varianteElegida(id, ctx.direccion))
  const p = plantillaDelCatalogo(id)!
  const sinOferta = ctx.frio || !ctx.oferta.texto || (id === 'linea-tiempo' && !(ctx.ficha.precio > 0))
  return sinOferta && p.archivoSinOferta ? p.archivoSinOferta : p.archivo
}

const aEntrada = (b: { data: string; mimeType: string }) => ({ data: Buffer.from(b.data, 'base64'), mediaType: b.mimeType })

// ─── Paso 1: los insumos del lote (una vez) ──────────────────────────────────

/**
 * La foto del producto copiada al bucket del lote, su scan (descripción, etiqueta, paleta) y la
 * investigación de mercado. Corre UNA vez: un "2 más de este ángulo" la encuentra hecha.
 */
export async function prepararInsumos(loteId: string): Promise<void> {
  'use step'
  const { lote, ficha } = await cargar(loteId)
  if (lote.insumos) return
  const foto = fotoDelProducto(ficha.fotos)
  if (!foto) throw new FatalError('La ficha no tiene foto del producto.')
  const img = await fetchAsBase64(foto.url, MAX_FOTO)
  const original = Buffer.from(img.data, 'base64')
  // La foto de la tienda es una infografía del anunciante: se recorta el producto para que el
  // modelo de imagen no vea (ni copie) sus sellos y titulares. Ver `recorte.ts`.
  const recorte = foto.origen === 'tienda' ? await recortarProducto(original, img.mimeType) : null
  const bytes = recorte ?? original
  const mime = recorte ? 'image/png' : img.mimeType
  if (foto.origen === 'tienda') console.log(`[anuncios] lote ${loteId}: foto de la tienda ${recorte ? 'recortada' : 'SIN recorte (se usa completa)'}`)
  const [productoUrl, scan, research, direccion] = await Promise.all([
    uploadToStorage(loteId, bytes, mime, 'producto'),
    // Solo lo que el anuncio necesita del envase: qué es, qué dice la etiqueta y su paleta. Si falla,
    // el anuncio sale con la paleta de la plantilla (el fail-safe es preservar).
    structured({
      name: 'product_scan', schema: ProductScanOut, system: REDACTOR_SYSTEM,
      content: [
        { type: 'file', data: bytes, mediaType: mime },
        { type: 'text', text: [
          'La imagen es el PRODUCTO que se va a anunciar.',
          'productDescription: qué es y cómo se ve (forma, envase, colores, acabado), en inglés, una o dos frases.',
          'brandingDescription: solo el texto realmente impreso en el envase; null si no se lee ninguno.',
          'brandColors: la paleta de la marca en hex, por prominencia, leída del envase y nunca del fondo ni de la luz. Máximo 4. null si el envase no tiene una paleta deliberada.',
          'styleCompatibilityNote: null. summaryForUser: una frase en español.',
        ].join('\n') },
      ],
    }).then((r) => ({ productDescription: r.output.productDescription, brandingDescription: r.output.brandingDescription, brandColors: r.output.brandColors }))
      .catch((e) => { console.warn(`[anuncios] lote ${loteId}: scan del producto falló, sigue sin paleta`, e); return null }),
    researchMarket({ productName: ficha.nombre, whatItIs: null, whatItDoes: [ficha.problema, ...ficha.beneficios].filter(Boolean).join('. '), targetAudience: ficha.publico }),
    dirigirLote(lote, ficha, { data: bytes, mediaType: mime }),
  ])
  const insumos: Insumos = { productoUrl, scan, research, direccion }
  await updateLote(loteId, { insumos })
}

/**
 * El director de diseño del lote: elige la variante de cada concepto y escribe el sistema de diseño
 * (con la marca de Branding si la ficha tiene una). Una llamada de texto+visión. Si falla, el lote
 * sigue con la miniatura de cada concepto y su aspecto (fail-safe: el anuncio igual sale), y se loguea.
 */
async function dirigirLote(lote: LoteRow, ficha: ReturnType<typeof toFicha>, producto: { data: Buffer; mediaType: string }): Promise<DireccionAnuncio | null> {
  const ids = lote.entrada.modo === 'plantilla'
    ? [lote.entrada.plantillaId]
    : lote.entrada.modo === 'sin_base' ? (await angulosDe(lote.id)).map((a) => a.plantilla_id ?? '') : []
  const conceptos = [...new Set(ids)].filter(esConceptoId)
  if (!conceptos.length) return null
  try {
    const marca = await marcaDeLaFicha(lote.user_id, ficha.id)
    const { direccion, model } = await dirigir({ ficha, producto, marca, conceptos: conceptos.map((id) => ({ id, que: CONCEPTOS[id].que })) })
    console.log(`[anuncios] lote ${lote.id}: director por ${model}${marca ? ' (con la marca de Branding)' : ''} → ${direccion.escenas.map((e) => e.variante).join(', ')}`)
    return direccion
  } catch (e) {
    console.warn(`[anuncios] lote ${lote.id}: el director falló, sigue con la miniatura de cada concepto`, e)
    return null
  }
}

/** La marca de Branding de la ficha (la última con sistema de diseño), si la tiene. */
async function marcaDeLaFicha(userId: string, fichaId: string): Promise<MarcaDeBranding | null> {
  const m = (await listarMarcaRows(userId, fichaId, 5)).find((r) => r.brand_system)
  return m ? { nombre: m.brand_name, concepto: m.concepto, vibras: m.vibras ?? [], sistema: m.brand_system! } : null
}

// ─── Paso 2: el redactor llena las casillas de un grupo de piezas ────────────

/**
 * Escribe las casillas de las piezas de un grupo (todo el lote de plantilla, o un ángulo) en UNA
 * llamada: así los N anuncios salen distintos entre sí. El código verifica lo que el schema no puede
 * (cuentas, citas literales, repeticiones) y el redactor reintenta con la corrección.
 */
export async function redactar(loteId: string, piezaIds: string[], anguloId: string | null): Promise<void> {
  'use step'
  const { lote, ficha } = await cargar(loteId)
  const todas = await piezasDe([loteId])
  const piezas = todas.filter((p) => piezaIds.includes(p.id) && !p.casillas)
  if (!piezas.length) return
  const angulo = anguloId ? (await angulosDe(loteId)).find((a) => a.id === anguloId) ?? null : null
  const ctx = contexto(lote, ficha, angulo)
  const f = formatoDe(piezas[0])
  // Lo que ya dicen las otras piezas del grupo (un "2 más" no repite los titulares de antes).
  const evitar = todas
    .filter((p) => p.casillas && p.angulo_id === anguloId && !piezaIds.includes(p.id))
    .map((p) => { const v = (p.casillas as Record<string, unknown>)[claveDe(f)]; return Array.isArray(v) ? v.join(' / ') : String(v ?? '') })
    .filter(Boolean)
  const plantilla = f !== 'libre' ? await fetchAsBase64(urlPlantilla(archivoDe(f, ctx))) : null

  const { output, model } = await structured({
    name: `casillas_${f}`,
    schema: loteSchema(f),
    system: REDACTOR_SYSTEM,
    content: [
      ...(plantilla ? [{ type: 'file' as const, data: Buffer.from(plantilla.data, 'base64'), mediaType: plantilla.mimeType }] : []),
      { type: 'text', text: promptRedactor(f, piezas.length, ctx, evitar) },
    ],
    validate: (o) => verificarCasillas(f, o.anuncios as Record<string, unknown>[], piezas.length, ctx),
    intentos: 3,
  })
  const anuncios = output.anuncios as Casillas[]
  const falla = verificarCasillas(f, anuncios as Record<string, unknown>[], piezas.length, ctx)
  // Tras 3 intentos `structured` devuelve lo último: si sigue sin pasar, NO se imprime (una cita que
  // no es de un cliente real, o un corchete en el anuncio, es peor que no generarlo).
  if (falla) throw new FatalError(`casillas inválidas tras los reintentos (${model}): ${falla}`)
  console.log(`[anuncios] lote ${loteId}: ${piezas.length} casillas ${f} por ${model}`)
  for (const [i, p] of piezas.entries()) await updatePieza(p.id, { casillas: anuncios[i] })
}

// ─── Paso 3: una pieza ───────────────────────────────────────────────────────

/** Genera la imagen de una pieza. Nunca tira: devuelve cómo terminó. */
export async function generarPieza(piezaId: string, owner: CreditOwner | null): Promise<'listo' | 'error' | 'saltada'> {
  'use step'
  const pieza = await getPieza(piezaId)
  // Cancelada (su ángulo se descartó) o ya resuelta por un intento anterior del run.
  if (!pieza || (pieza.estado !== 'en_cola' && pieza.estado !== 'generando')) return 'saltada'
  try {
    const { lote, ficha } = await cargar(pieza.lote_id)
    if (!pieza.casillas) throw new Error('la pieza llegó sin casillas')
    // Créditos ANTES de gastar. El dueño se resolvió al crear el lote.
    const q = await checkGenQuota('anuncios-image', owner)
    if (q.blocked) {
      const body = (await q.blocked.json().catch(() => ({}))) as { error?: string }
      await updatePieza(pieza.id, { estado: 'error', error: body.error ?? 'Te quedaste sin créditos para este anuncio.' })
      return 'error'
    }
    await updatePieza(pieza.id, { estado: 'generando', error: null })

    const angulo = pieza.angulo_id ? (await angulosDe(lote.id)).find((a) => a.id === pieza.angulo_id) ?? null : null
    const ctx = contexto(lote, ficha, angulo)
    const f = formatoDe(pieza)
    const producto = aEntrada(await fetchAsBase64(lote.insumos?.productoUrl ?? fotoDelProducto(ficha.fotos)!.url, MAX_FOTO))
    const { imagenes, texto } = f === 'libre'
      ? { imagenes: [producto], texto: `${instruccionLibre(pieza.casillas as Casillas<'libre'>, ctx)}\n\n${PRODUCT_RULE_LIBRE}` }
      : {
          imagenes: [aEntrada(await fetchAsBase64(urlPlantilla(archivoDe(f, ctx)))), producto],
          texto: `${instruccionPlantilla(f, pieza.casillas, ctx)}\n\n${SOLO_EL_PRODUCTO}\n${PRODUCT_RULE}`,
        }
    // Respaldo nano-banana-2: como el resto de anuncios, se replica el LAYOUT de una pieza que ya
    // existe (la plantilla), no una pieza de identidad de marca.
    const out = await imagen({ name: `pieza_${f}`, imagenes, texto, aspectRatio: ctx.relacion ?? '4:5', respaldo: NANO_BANANA_2 })
    const url = await uploadToStorage(lote.id, out.data, out.mediaType, `pieza-${pieza.id}`)
    await updatePieza(pieza.id, { estado: 'listo', imagen_url: url, instruccion: texto, modelo: out.model, error: null })
    await recordGenQuota(pieza.id, 'anuncios-image', lote.user_id)
    console.log(`[anuncios] pieza ${pieza.id} (${f}) por ${out.model}`)
    return 'listo'
  } catch (e) {
    console.error(`[anuncios] pieza ${piezaId} falló`, e)
    await updatePieza(piezaId, { estado: 'error', error: FALLO }).catch(() => {})
    return 'error'
  }
}

/** Marca en error lo que quedó sin generar de un grupo (si falló la preparación o la redacción). */
export async function marcarError(piezaIds: string[], mensaje: string): Promise<void> {
  'use step'
  for (const id of piezaIds) {
    const p = await getPieza(id)
    if (p && (p.estado === 'en_cola' || p.estado === 'generando')) await updatePieza(id, { estado: 'error', error: mensaje })
  }
}

// ─── Ajustar una pieza ───────────────────────────────────────────────────────

/**
 * Regenera una pieza con una instrucción. La ruta ya la pasó a `generando`; si el ajuste falla, la
 * pieza vuelve a `listo` con su imagen de antes y el motivo en `error`.
 * Imágenes: [la plantilla, el producto, la pieza actual] — `refinePrompt` trae los tres candados
 * (identidad, zona+paleta, tipografía) y nombra la actual por su número. En formato libre no hay
 * plantilla: [producto, actual].
 */
export async function ajustarPieza(piezaId: string, instruccion: string, owner: CreditOwner | null): Promise<'listo' | 'error'> {
  'use step'
  const pieza = await getPieza(piezaId)
  if (!pieza || !pieza.imagen_url) return 'error'
  try {
    const { lote, ficha } = await cargar(pieza.lote_id)
    const q = await checkGenQuota('anuncios-image', owner)
    if (q.blocked) {
      const body = (await q.blocked.json().catch(() => ({}))) as { error?: string }
      await updatePieza(pieza.id, { estado: 'listo', error: body.error ?? 'No te quedan créditos para ajustar.' })
      return 'error'
    }
    const angulo = pieza.angulo_id ? (await angulosDe(lote.id)).find((a) => a.id === pieza.angulo_id) ?? null : null
    const ctx = contexto(lote, ficha, angulo)
    const f = formatoDe(pieza)
    const [producto, actual] = await Promise.all([
      fetchAsBase64(lote.insumos?.productoUrl ?? fotoDelProducto(ficha.fotos)!.url, MAX_FOTO).then(aEntrada),
      fetchAsBase64(pieza.imagen_url, MAX_FOTO).then(aEntrada),
    ])
    const imagenes = f === 'libre' ? [producto, actual] : [aEntrada(await fetchAsBase64(urlPlantilla(archivoDe(f, ctx)))), producto, actual]
    const out = await imagen({ name: `ajuste_${f}`, imagenes, texto: refinePrompt(imagenes.length, instruccion), aspectRatio: ctx.relacion ?? '4:5', respaldo: NANO_BANANA_2 })
    const url = await uploadToStorage(lote.id, out.data, out.mediaType, `pieza-${pieza.id}-${Date.now()}`)
    await updatePieza(pieza.id, { estado: 'listo', imagen_url: url, modelo: out.model, error: null })
    await recordGenQuota(pieza.id, 'anuncios-image', lote.user_id)
    return 'listo'
  } catch (e) {
    console.error(`[anuncios] ajuste de ${piezaId} falló`, e)
    await updatePieza(piezaId, { estado: 'listo', error: 'El ajuste no salió y no se cobró. Vuelve a intentarlo.' }).catch(() => {})
    return 'error'
  }
}

// ─── Modo "con mi referencia" ────────────────────────────────────────────────

/**
 * Genera (instruccion = null) o ajusta el anuncio del modo referencia con el NÚCLEO de siempre
 * (`core.ts`: STEP5 + la referencia del usuario), y refleja el resultado en la pieza del lote para
 * que la vista lo lea igual que en los otros modos. El cobro lo hace el núcleo (sobre la sesión).
 */
export async function pasoReferencia(loteId: string, piezaId: string, instruccion: string | null, owner: CreditOwner | null): Promise<'listo' | 'error'> {
  'use step'
  const [lote, pieza] = await Promise.all([getLoteRowInterno(loteId), getPieza(piezaId)])
  if (!lote?.sesion_id || !pieza) return 'error'
  const session = await getSession(lote.sesion_id, lote.user_id)
  if (!session) return 'error'
  const ctx = { userId: lote.user_id, owner }
  try {
    await updatePieza(piezaId, { estado: 'generando', error: null })
    const r = instruccion === null ? await generateAd(session, {}, ctx) : await refineAd(session, instruccion, ctx)
    await updatePieza(piezaId, { estado: 'listo', imagen_url: r.imageUrl, error: null })
    return 'listo'
  } catch (e) {
    console.error(`[anuncios] referencia ${loteId} falló`, e)
    // Un AnunciosError trae el mensaje para el usuario (sin créditos).
    const msg = e instanceof AnunciosError ? e.message : instruccion === null ? FALLO : 'El ajuste no salió y no se cobró. Vuelve a intentarlo.'
    await updatePieza(piezaId, { estado: instruccion !== null && pieza.imagen_url ? 'listo' : 'error', error: msg }).catch(() => {})
    return 'error'
  }
}
