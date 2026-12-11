// La lógica de negocio de los lotes de anuncios: valida, comprueba créditos, escribe las filas y
// dice qué workflow lanzar. Las rutas (`app/api/generador-anuncios/lotes/**`) son envoltorios
// delgados sobre esto; el modo "con mi referencia" tiene su parte en `referencia.ts`.
//
// ⚠️ EL CRÉDITO SE COBRA AL TERMINAR CADA ANUNCIO, no al crear el lote. Acá solo se comprueba que
// ALCANCEN (1 por anuncio) para no arrancar un lote que va a quedar a medias; cada pieza vuelve a
// pasar por `checkGenQuota` antes de generar. Así un anuncio que falla, o uno que se descarta en
// cola, nunca se cobró — no hay nada que "devolver".
import { fotoDelProducto, isCategoryId } from '@ph/shared'
import { structured } from '@/lib/ai-sdk'
import { deleteSession } from '@/lib/db'
import { getFichaRow, nombresDeFichas, toFicha } from '@/lib/fichas/db'
import { relacionDe, type Descarga, type Entrada, type EntradaPlantilla, type EntradaSinBase, type Lote } from '@/lib/client/ports/anuncios'
import type { Ficha } from '@/lib/client/types'
import { disponiblesPara, esPlantillaId, plantillaDelCatalogo, VIGENTES } from './catalogo'
import { exigirCreditos, type Ctx } from './cobro'
import { AnunciosError } from './core'
import {
  aFila, aLote, angulosDe, creditosPorLote, deleteLote, getLoteRow, insertAngulos, insertLote, insertPiezas, listLoteRows, moverPiezas,
  getPieza, piezasDe, updateAngulo, updateLote, updatePieza, type LoteFila, type LoteRow,
} from './lotes-db'
import { angulosSchema, CONCIENCIA_TEXTO, cuandoDe, ofertaDe, promptAngulos, QUE_ES, REDACTOR_SYSTEM, type Contexto, type Formato } from './plantillas'
import { crearReferencia, filaReferencia, leerReferencia } from './referencia'

export type { Ctx }

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

// ─── Lecturas ────────────────────────────────────────────────────────────────

export async function fichaDe(fichaId: string, userId: string): Promise<Ficha> {
  const row = await getFichaRow(fichaId, userId)
  if (!row) throw new AnunciosError('No encontramos esa ficha. Recarga la página.', 404)
  return toFicha(row)
}

async function loteDe(id: string, userId: string): Promise<LoteRow> {
  const l = await getLoteRow(id, userId)
  if (!l) throw new AnunciosError('No encontramos ese lote. Puede que se haya eliminado.', 404)
  return l
}

export async function leerLote(id: string, userId: string): Promise<Lote> {
  const l = await loteDe(id, userId)
  return armar(l)
}

async function armar(l: LoteRow): Promise<Lote> {
  const piezas = await piezasDe([l.id])
  const creditos = (await creditosPorLote([l], piezas)).get(l.id) ?? 0
  if (l.modo === 'referencia') return leerReferencia(l, piezas, creditos)
  return aLote(l, piezas, l.modo === 'sin_base' ? await angulosDe(l.id) : [], creditos)
}

export async function ultimoLote(userId: string, fichaId: string): Promise<Lote | null> {
  const [l] = await listLoteRows(userId, fichaId, 1)
  return l ? armar(l) : null
}

/** "Lotes anteriores" y el historial. `fichaId` null = todas las fichas (con el nombre de la ficha). */
export async function listarLotes(userId: string, fichaId: string | null, limit = 50): Promise<(LoteFila & { fichaNombre: string | null })[]> {
  const lotes = await listLoteRows(userId, fichaId, limit)
  const piezas = await piezasDe(lotes.map((l) => l.id))
  const [creditos, nombres] = await Promise.all([
    creditosPorLote(lotes, piezas),
    fichaId ? Promise.resolve(new Map<string, string>()) : nombresDeFichas(userId, [...new Set(lotes.map((l) => l.ficha_id))]),
  ])
  return lotes.map((l) => {
    const suyas = piezas.filter((p) => p.lote_id === l.id)
    const fila = l.modo === 'referencia' ? filaReferencia(l, suyas, creditos.get(l.id) ?? 0) : aFila(l, suyas, creditos.get(l.id) ?? 0)
    return { ...fila, fichaNombre: nombres.get(l.ficha_id) ?? null }
  })
}

// ─── Crear ───────────────────────────────────────────────────────────────────

function exigirFoto(ficha: Ficha) {
  if (!fotoDelProducto(ficha.fotos)) throw new AnunciosError('Falta la foto de tu producto: genérala en Branding o súbela en la ficha.', 409)
}

/** Crea el lote, sus piezas en cola y lanza el workflow. Devuelve el lote como lo pinta la vista. */
export async function crearLote(ctx: Ctx, fichaId: string, entrada: Entrada): Promise<Lote> {
  const ficha = await fichaDe(fichaId, ctx.userId)
  // El modo referencia escribe el copy de forma síncrona (gratis) y genera recién al elegirlo.
  if (entrada.modo === 'referencia') return crearReferencia(ctx, ficha, entrada.referenciaUrl)
  exigirFoto(ficha)
  return entrada.modo === 'plantilla' ? crearPlantilla(ctx, ficha, entrada) : crearSinBase(ctx, ficha, entrada)
}

async function crearPlantilla(ctx: Ctx, ficha: Ficha, e: EntradaPlantilla): Promise<Lote> {
  const p = esPlantillaId(e.plantillaId) ? plantillaDelCatalogo(e.plantillaId)! : null
  if (!p || p.retirada) throw new AnunciosError('Esa plantilla ya no existe. Elige otra.', 400)
  if (p.testimoniosRequeridos > ficha.testimonios.length)
    throw new AnunciosError('Esa plantilla pide testimonios reales. Agrégalos a la ficha o elige otra.', 409)
  if (p.pideOferta && !ofertaDe(e.oferta).texto)
    throw new AnunciosError('Esa plantilla necesita una oferta: escribe el descuento o los regalos.', 409)
  const n = Math.min(4, Math.max(1, Math.round(e.cantidad)))
  await exigirCreditos(ctx.owner, n)
  const entrada: EntradaPlantilla = { modo: 'plantilla', plantillaId: p.id, oferta: { descuento: e.oferta.descuento.trim().slice(0, 60), regalos: e.oferta.regalos.trim().slice(0, 60) }, cantidad: n, relacion: relacionDe(e) }
  const lote = await insertLote({
    user_id: ctx.userId, ficha_id: ficha.id, modo: 'plantilla', titulo: `${p.nombre} · ${plural(n, 'anuncio', 'anuncios')}`,
    entrada, plantilla_id: p.id, resumen: null, sesion_id: null,
  })
  const piezas = await insertPiezas(Array.from({ length: n }, (_, i) => ({ lote_id: lote.id, angulo_id: null, numero: i + 1, plantilla_id: p.id })))
  await ctx.lanzar({ tipo: 'lote', loteId: lote.id, grupos: [{ anguloId: null, piezaIds: piezas.map((x) => x.id) }], owner: ctx.owner })
  return aLote(lote, piezas, [], 0)
}

/** El contexto mínimo para proponer ángulos: la ficha, sin oferta ni insumos todavía. */
const ctxAngulos = (ficha: Ficha): Contexto => ({ ficha, oferta: ofertaDe({ descuento: '', regalos: '' }), frio: false, angulo: null, research: null, scan: null })

async function crearSinBase(ctx: Ctx, ficha: Ficha, e: EntradaSinBase): Promise<Lote> {
  const n = [3, 6, 9].includes(e.cantidad) ? e.cantidad : 6
  if (!isCategoryId(e.nicho)) throw new AnunciosError('Elige un nicho de la lista.', 400)
  if (!(e.conciencia in CONCIENCIA_TEXTO)) throw new AnunciosError('Elige el nivel de conciencia.', 400)
  const propio = e.angulo?.trim().slice(0, 160) || null
  await exigirCreditos(ctx.owner, n)

  // Proponer los ángulos es texto y NO se cobra (lo dice el botón). Va antes de crear el lote para
  // que la vista los muestre desde la primera respuesta ("Descartar antes de generar").
  // Los formatos del catálogo son el conocimiento de los ángulos: la vista no los muestra (decisión
  // del dueño, 2026-12-11). Sin base no lleva oferta, así que quedan fuera los que la piden.
  const disponibles = disponiblesPara(ficha.testimonios.length).filter((p) => !p.pideOferta)
  const formatos: Formato[] = [...disponibles.map((p) => p.id), 'libre']
  const esperados = propio ? 1 : 3
  const { output, model } = await structured({
    name: 'angulos', schema: angulosSchema(formatos), system: REDACTOR_SYSTEM,
    content: [{ type: 'text', text: promptAngulos({
      ctx: ctxAngulos(ficha), nicho: e.nicho, conciencia: e.conciencia, propio,
      formatos: formatos.map((id) => ({ id, nombre: id === 'libre' ? 'Formato libre' : plantillaDelCatalogo(id)!.nombre, que: QUE_ES[id], cuando: cuandoDe(id) })),
    }) }],
    validate: (o) => (o.angulos.length === esperados ? null : `Devuelve EXACTAMENTE ${esperados} ${esperados === 1 ? 'ángulo' : 'ángulos'} en "angulos".`),
    intentos: 2,
  })
  const angulos = output.angulos.slice(0, esperados)
  if (angulos.length !== esperados) throw new AnunciosError('No pudimos proponer los ángulos. Vuelve a intentarlo.', 502)
  console.log(`[anuncios] ángulos por ${model}`)

  const faltanTestimonios = VIGENTES.some((p) => p.testimoniosRequeridos > ficha.testimonios.length)
  const resumen = {
    titulo: 'Cómo se armó este lote',
    texto: [output.resumen.trim(), faltanTestimonios ? 'Los formatos con testimonios quedaron fuera: tu ficha no tiene los suficientes.' : ''].filter(Boolean).join(' '),
    faltanTestimonios,
  }
  const lote = await insertLote({
    user_id: ctx.userId, ficha_id: ficha.id, modo: 'sin_base',
    titulo: propio ? `Tu ángulo · ${plural(n, 'anuncio', 'anuncios')}` : `Sin base · ${plural(esperados, 'ángulo', 'ángulos')}`,
    entrada: { modo: 'sin_base', nicho: e.nicho, conciencia: e.conciencia, angulo: propio, cantidad: n, relacion: relacionDe(e) },
    plantilla_id: null, resumen, sesion_id: null,
  })
  const filas = await insertAngulos(angulos.map((a, i) => ({
    lote_id: lote.id, numero: i + 1, plantilla_id: a.formato === 'libre' ? null : a.formato,
    titulo: propio ?? a.titulo.trim(), descripcion: a.descripcion.trim(), gancho: a.gancho.trim(), propio: !!propio,
  })))
  const porAngulo = n / esperados
  const piezas = await insertPiezas(filas.flatMap((a) => Array.from({ length: porAngulo }, (_, i) => ({ lote_id: lote.id, angulo_id: a.id, numero: i + 1, plantilla_id: a.plantilla_id }))))
  await ctx.lanzar({
    tipo: 'lote', loteId: lote.id, owner: ctx.owner,
    grupos: filas.map((a) => ({ anguloId: a.id, piezaIds: piezas.filter((p) => p.angulo_id === a.id).map((p) => p.id) })),
  })
  return aLote(lote, piezas, filas, 0)
}

// ─── Acciones sobre un lote ──────────────────────────────────────────────────

/**
 * Regenera un anuncio con una instrucción. 1 crédito al terminar bien, sin otro tope: desde
 * 2026-11-23 los créditos son el único límite de generación (ver `lib/gen-quota.ts`).
 */
export async function ajustarAnuncio(ctx: Ctx, loteId: string, anuncioId: string, instruccion: string): Promise<Lote> {
  const texto = instruccion.trim()
  if (!texto) throw new AnunciosError('Escribe qué quieres cambiar del anuncio.', 400)
  if (texto.length > 1000) throw new AnunciosError('La instrucción es muy larga: resúmela en menos de 1000 caracteres.', 400)
  const lote = await loteDe(loteId, ctx.userId)
  const pieza = (await piezasDe([lote.id])).find((p) => p.id === anuncioId)
  if (!pieza) throw new AnunciosError('No encontramos ese anuncio en el lote. Recarga la página.', 404)
  if (pieza.estado !== 'listo' || !pieza.imagen_url) throw new AnunciosError('Ese anuncio todavía no está listo para ajustarse.', 409)
  await exigirCreditos(ctx.owner, 1)
  await updatePieza(pieza.id, { estado: 'generando', error: null })
  await ctx.lanzar(lote.modo === 'referencia'
    ? { tipo: 'referencia', loteId: lote.id, piezaId: pieza.id, instruccion: texto, owner: ctx.owner }
    : { tipo: 'ajuste', piezaId: pieza.id, instruccion: texto, owner: ctx.owner })
  return armar(lote)
}

/** Encola 2 anuncios más de un ángulo (sin base). */
export async function masDelAngulo(ctx: Ctx, loteId: string, anguloId: string): Promise<Lote> {
  const lote = await loteDe(loteId, ctx.userId)
  const angulo = (await angulosDe(lote.id)).find((a) => a.id === anguloId)
  if (lote.modo !== 'sin_base' || !angulo) throw new AnunciosError('No encontramos ese ángulo. Recarga la página.', 404)
  if (angulo.descartado) throw new AnunciosError('Ese ángulo está descartado.', 409)
  await exigirCreditos(ctx.owner, 2)
  const ultimo = Math.max(0, ...(await piezasDe([lote.id])).filter((p) => p.angulo_id === angulo.id).map((p) => p.numero))
  const nuevas = await insertPiezas([1, 2].map((i) => ({ lote_id: lote.id, angulo_id: angulo.id, numero: ultimo + i, plantilla_id: angulo.plantilla_id })))
  await ctx.lanzar({ tipo: 'lote', loteId: lote.id, grupos: [{ anguloId: angulo.id, piezaIds: nuevas.map((p) => p.id) }], owner: ctx.owner })
  return armar(lote)
}

/**
 * Descarta un ángulo: lo que estaba en cola no se genera (`cancelado`). `devueltos` = cuántos
 * anuncios no se van a cobrar — nunca se cobraron, porque se cobra al terminar.
 */
export async function descartarAngulo(userId: string, loteId: string, anguloId: string): Promise<{ lote: Lote; devueltos: number }> {
  const lote = await loteDe(loteId, userId)
  const angulo = (await angulosDe(lote.id)).find((a) => a.id === anguloId)
  if (lote.modo !== 'sin_base' || !angulo) throw new AnunciosError('No encontramos ese ángulo. Recarga la página.', 404)
  await updateAngulo(angulo.id, { descartado: true })
  const enCola = (await piezasDe([lote.id])).filter((p) => p.angulo_id === angulo.id).map((p) => p.id)
  const cancelados = await moverPiezas(enCola, 'en_cola', 'cancelado')
  return { lote: await armar(lote), devueltos: cancelados.length }
}

export async function renombrarLote(userId: string, loteId: string, titulo: string): Promise<void> {
  const t = titulo.trim().slice(0, 80)
  if (!t) throw new AnunciosError('Escribe un nombre para el lote.', 400)
  await loteDe(loteId, userId)
  await updateLote(loteId, { titulo: t })
}

export async function eliminarLote(userId: string, loteId: string): Promise<void> {
  const lote = await loteDe(loteId, userId)
  if (!(await deleteLote(loteId, userId))) throw new AnunciosError('No encontramos ese lote. Puede que ya se haya eliminado.', 404)
  // La sesión del modo referencia no cuelga en cascada del lote (es la tabla vieja): se borra a mano.
  if (lote.sesion_id) await deleteSession(lote.sesion_id, userId).catch((e) => console.error('[anuncios] borrando la sesión', e))
}

const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'lote'

/** Un anuncio, o todos los listos del lote. La URL pasa por la ruta de archivo (descarga con nombre). */
export async function descargas(userId: string, loteId: string, anuncioId?: string): Promise<Descarga[]> {
  const lote = await loteDe(loteId, userId)
  const listas = (await piezasDe([lote.id])).filter((p) => p.estado === 'listo' && p.imagen_url && (!anuncioId || p.id === anuncioId))
  if (!listas.length) throw new AnunciosError(anuncioId ? 'Ese anuncio todavía no está listo.' : 'Este lote todavía no tiene anuncios listos.', 409)
  return listas.map((p, i) => ({
    url: `/api/generador-anuncios/piezas/${p.id}/archivo`,
    nombre: `anuncio-${slug(lote.titulo)}-${p.angulo_id ? `${i + 1}` : p.numero}.png`,
  }))
}

/** La imagen de una pieza del usuario, para la ruta de descarga. Lanza si no es suya o no está lista. */
export async function archivoDePieza(userId: string, piezaId: string): Promise<{ url: string; nombre: string }> {
  const pieza = await getPieza(piezaId)
  const lote = pieza ? await getLoteRow(pieza.lote_id, userId) : null
  if (!pieza || !lote) throw new AnunciosError('No encontramos ese anuncio.', 404)
  if (pieza.estado !== 'listo' || !pieza.imagen_url) throw new AnunciosError('Ese anuncio todavía no está listo.', 409)
  return { url: pieza.imagen_url, nombre: `anuncio-${slug(lote.titulo)}-${pieza.numero}.png` }
}
