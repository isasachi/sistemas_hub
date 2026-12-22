// La herramienta nueva de branding (front 2026-10-19): las reglas de cada paso y la forma `Marca` que
// lee la vista (`lib/client/ports/branding.ts`). Las rutas son delgadas y llaman acá; lo que genera
// corre en un workflow (`workflows/`), que esto lanza por `ctx.lanzar` (inyectable en los tests).
//
//   proponerDireccion → una marca NUEVA: board de identidad + su lectura (paleta, tipografía, concepto)
//   generarLogos      → 4 más, hasta MAX_LOGOS
//   elegirLogo        → sin costo
//   generarPiezas     → etiqueta + mockup con el logo elegido (y la forma del envase que subió el usuario
//                       o, si no, de la foto del producto)
//
// ⚠️ El crédito se cobra por imagen TERMINADA (`recordGenQuota` dentro de cada paso): acá solo se
// comprueba que alcance. Una imagen que falla no se cobra.
import { randomUUID } from 'node:crypto'
import { creditStatus, type CreditOwner } from '@/lib/credits'
import type { BrandKitResumen, BriefMarca, ColorMarca, DireccionMarca, Marca, PiezaMarca, RolColorMarca } from '@/lib/client/ports/branding'
import { getFichaRow, toFicha } from '@/lib/fichas/db'
import { fetchAsBuffer } from '@/lib/storage'
import { brandSlug } from './brief'
import { esSubidaDe } from './subidas'
import type { BrandSystem } from './brand-system'
import { CATALOGO_MARCA, COSTOS, ESTILOS, LOGOS_POR_TANDA, MAX_LOGOS } from './catalogo-marca'
import { buildKit } from './kit'
import { isFlagged } from './moderation'
import {
  borrarMarcaRow, crearMarcaRow, creditosDe, getMarcaRow, listarMarcaRows, updateMarca, type ClavePieza, type EnCursoGuardado, type MarcaRow,
} from './marcas-db'

export class BrandingError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message)
  }
  get body() {
    return { error: this.message }
  }
}

/**
 * La imagen de la que sale la FORMA del mockup: `envase` = el que subió el usuario en Branding (solo
 * el formato); `subida` / `tienda` = una foto de la ficha.
 */
export type FotoMockup = { url: string; origen: 'subida' | 'tienda' | 'envase' }

export type LanzamientoMarca =
  | { tipo: 'direccion'; marcaId: string; owner: CreditOwner | null }
  | { tipo: 'logos'; marcaId: string; logos: { id: string; opcion: number }[]; ronda: number; owner: CreditOwner | null }
  | { tipo: 'piezas'; marcaId: string; logoId: string; foto: FotoMockup | null; owner: CreditOwner | null }
  | { tipo: 'rebranding'; id: string; owner: CreditOwner | null }

export interface Ctx {
  userId: string
  owner: CreditOwner | null
  /** Arranca el workflow y devuelve su runId. Lo inyecta la ruta (`lanzar.ts`). */
  lanzar: (l: LanzamientoMarca) => Promise<string>
}

/**
 * Un trabajo que no terminó en este tiempo se da por muerto: la vista deja de esperarlo y deja volver
 * a generar. El peor caso real es una tanda de 4 logos o el par etiqueta+mockup (~1-2 min con el
 * respaldo); 15 min es holgado. Sin esto, un run caído dejaba la marca bloqueada para siempre.
 */
export const VENCE_MS = 15 * 60_000

export const vencido = (e: EnCursoGuardado | null, ahora: number) => !!e && ahora - Date.parse(e.desde) > VENCE_MS

// ─── La fila → `Marca` ───────────────────────────────────────────────────────

/** Rol de `brand_system` → rol de la vista (el contrato del puerto). */
const ROL: Record<string, RolColorMarca> = { background: 'fondo', primary: 'texto', accent: 'acento', secondary: 'apoyo', neutral: 'apoyo' }

export function direccionDe(bs: BrandSystem | null, concepto: string | null): DireccionMarca | null {
  if (!bs || concepto === null) return null
  // El fondo primero: la vista y las muestras toman el primer color de un rol.
  const paleta: ColorMarca[] = [...bs.palette]
    .sort((a, b) => Number(b.role === 'background') - Number(a.role === 'background'))
    .map((c) => ({ hex: c.hex.toUpperCase(), nombre: c.name, rol: ROL[c.role] ?? 'apoyo' }))
  return {
    concepto,
    tipografia: { titulares: bs.font_family, texto: bs.font_accent ?? bs.font_family },
    paleta,
  }
}

const SIN_PIEZA: PiezaMarca = { estado: 'sin_iniciar', imagenUrl: null, logoId: null }
const VENCIDA = 'La generación se cortó y no se cobró. Vuelve a generarla.'

function pieza(row: MarcaRow, clave: ClavePieza, muerto: boolean): PiezaMarca {
  const p = row.piezas?.[clave] ?? SIN_PIEZA
  return muerto && p.estado === 'generando' ? { ...p, estado: 'error', error: VENCIDA } : p
}

export function aMarca(row: MarcaRow, creditos: number, ahora = Date.now()): Marca {
  const muerto = vencido(row.en_curso, ahora)
  const e = muerto ? null : row.en_curso
  return {
    id: row.id,
    fichaId: row.ficha_id ?? '',
    creadaEn: row.created_at,
    brief: { nombre: row.brand_name ?? '', vibras: row.vibras ?? [], estilos: row.estilos ?? [] },
    direccion: direccionDe(row.brand_system, row.concepto),
    logos: (row.logos ?? []).map((l) => ({ id: l.id, imagenUrl: l.url, muestra: null })),
    logoElegido: row.logo_elegido,
    etiqueta: pieza(row, 'etiqueta', muerto),
    mockup: pieza(row, 'mockup', muerto),
    creditos,
    enCurso: e ? { etapa: e.etapa, jobId: e.runId, hecho: Math.min(e.hecho, e.total), total: e.total } : null,
  }
}

async function conCreditos(rows: MarcaRow[]): Promise<Marca[]> {
  const c = await creditosDe(rows)
  const ahora = Date.now()
  return rows.map((r) => aMarca(r, c.get(r.id) ?? 0, ahora))
}

// ─── Lecturas ────────────────────────────────────────────────────────────────

async function filaDe(userId: string, id: string): Promise<MarcaRow> {
  const row = await getMarcaRow(id, userId)
  if (!row || !row.ficha_id) throw new BrandingError('No encontramos esa marca. Ábrela otra vez desde el historial.', 404)
  return row
}

export async function obtenerMarca(userId: string, id: string): Promise<Marca> {
  return (await conCreditos([await filaDe(userId, id)]))[0]
}

export async function marcaActual(userId: string, fichaId: string): Promise<Marca | null> {
  const [row] = await listarMarcaRows(userId, fichaId, 1)
  return row ? (await conCreditos([row]))[0] : null
}

/** Para el historial: la marca, la fecha de su último cambio y el nombre de la ficha. */
export async function listarMarcas(userId: string, fichaId: string | null, limit: number): Promise<(Marca & { actualizadaEn: string })[]> {
  const rows = await listarMarcaRows(userId, fichaId, limit)
  const marcas = await conCreditos(rows)
  return marcas.map((m, i) => ({ ...m, actualizadaEn: rows[i].actualizada_en }))
}

const completa = (m: Marca) => m.etiqueta.estado === 'listo' && m.mockup.estado === 'listo'

export async function kitsDe(userId: string, fichaId: string): Promise<BrandKitResumen[]> {
  const rows = (await listarMarcaRows(userId, fichaId, 50))
  const marcas = await conCreditos(rows)
  return marcas.flatMap((m, i): BrandKitResumen[] => {
    if (!m.direccion) return []
    const n = m.logos.findIndex((l) => l.id === m.logoElegido)
    return [{
      marcaId: m.id,
      nombre: m.brief.nombre,
      paleta: m.direccion.paleta,
      tipografia: m.direccion.tipografia,
      logo: n < 0 ? null : { opcion: n + 1, imagenUrl: m.logos[n].imagenUrl, muestra: null },
      completo: completa(m),
      actualizadaEn: rows[i].actualizada_en,
    }]
  })
}

// ─── Créditos ────────────────────────────────────────────────────────────────

/** Lanza si no alcanzan `n` créditos. Solo COMPRUEBA: el cobro es por imagen terminada. */
export async function exigirCreditos(owner: CreditOwner | null, n: number): Promise<void> {
  if (!owner) {
    if (process.env.AUTH_DISABLED === 'true') return
    throw new BrandingError('Inicia sesión para generar tu marca.', 401)
  }
  const { restantes } = await creditStatus(owner.userId, owner.access)
  if (restantes < n)
    throw new BrandingError(
      restantes === 0
        ? 'Te quedaste sin créditos este mes. Mejora tu plan o espera a que se renueven.'
        : `Te faltan créditos: este paso usa ${n} y te quedan ${restantes}. Mejora tu plan o espera a que se renueven.`,
      429,
    )
}

function sinTrabajoEnCurso(row: MarcaRow) {
  if (row.en_curso && !vencido(row.en_curso, Date.now()))
    throw new BrandingError('Ya hay una generación en curso para esta marca. Espera a que termine.', 409)
}

export const enCurso = (etapa: EnCursoGuardado['etapa'], total: number, extra: Partial<EnCursoGuardado> = {}): EnCursoGuardado =>
  ({ etapa, runId: '', hecho: 0, total, desde: new Date().toISOString(), ...extra })

/** Guarda el runId apenas el workflow quedó encolado (la barra de trabajos lo lista por ese id). */
export async function arrancar(ctx: Ctx, row: Pick<MarcaRow, 'id'>, e: EnCursoGuardado, l: LanzamientoMarca): Promise<void> {
  try {
    const runId = await ctx.lanzar(l)
    await updateMarca(row.id, { en_curso: { ...e, runId } })
  } catch (err) {
    // Sin run no hay nada que esperar: se libera la marca para que se pueda volver a intentar.
    await updateMarca(row.id, { en_curso: null }).catch(() => {})
    console.error('[branding] no se pudo lanzar el workflow', err)
    throw new BrandingError('No pudimos empezar la generación. No se cobró: vuelve a intentarlo.', 500)
  }
}

// ─── Escrituras ──────────────────────────────────────────────────────────────

function validarBrief(b: BriefMarca): BriefMarca {
  const nombre = b.nombre.trim()
  if (nombre.length < CATALOGO_MARCA.nombreMin) throw new BrandingError('Falta el nombre de la marca. Escríbelo o pide una sugerencia.')
  if (nombre.length > CATALOGO_MARCA.nombreMax) throw new BrandingError(`El nombre no puede pasar de ${CATALOGO_MARCA.nombreMax} caracteres. Acórtalo y vuelve a intentarlo.`)
  const vibras = b.vibras.filter((v) => CATALOGO_MARCA.vibras.some((o) => o.value === v)).slice(0, CATALOGO_MARCA.vibraMax)
  const estilos = b.estilos.filter((e) => ESTILOS.some((o) => o.value === e)).slice(0, CATALOGO_MARCA.estiloMax)
  return { nombre, vibras, estilos }
}

/** Crea una marca NUEVA y arranca su dirección. La anterior queda en el historial. */
export async function proponerDireccion(ctx: Ctx, fichaId: string, brief: BriefMarca): Promise<Marca> {
  const b = validarBrief(brief)
  const fichaRow = await getFichaRow(fichaId, ctx.userId)
  if (!fichaRow) throw new BrandingError('No encontramos esa ficha. Elige otra en la barra de arriba.', 404)
  const ficha = toFicha(fichaRow)
  // Gratis y antes de pagar una imagen que el motor rechazaría igual.
  if (await isFlagged([b.nombre, ficha.nombre].join('\n')))
    throw new BrandingError('El nombre no pasó la moderación. Prueba con otro nombre.')
  await exigirCreditos(ctx.owner, COSTOS.direccion)
  const e = enCurso('direccion', 1)
  const row = await crearMarcaRow({
    user_id: ctx.userId, ficha_id: fichaId, brand_name: b.nombre, vibras: b.vibras, estilos: b.estilos, en_curso: e,
    // Las columnas del flujo viejo que lee el historial viejo y la landing.
    product_type: ficha.nombre, target_audience: ficha.publico || null,
  })
  await arrancar(ctx, row, e, { tipo: 'direccion', marcaId: row.id, owner: ctx.owner })
  return obtenerMarca(ctx.userId, row.id)
}

/** Agrega hasta 4 logos más (MAX_LOGOS por marca). */
export async function generarLogos(ctx: Ctx, marcaId: string): Promise<Marca> {
  const row = await filaDe(ctx.userId, marcaId)
  if (!direccionDe(row.brand_system, row.concepto)) throw new BrandingError('Falta la dirección de marca. Espera a que esté lista y vuelve a intentarlo.', 409)
  sinTrabajoEnCurso(row)
  const hay = row.logos?.length ?? 0
  if (hay >= MAX_LOGOS) throw new BrandingError(`Esta marca ya tiene ${MAX_LOGOS} logos, el máximo. Elige uno o propón otra dirección.`, 409)
  const n = Math.min(LOGOS_POR_TANDA, MAX_LOGOS - hay)
  await exigirCreditos(ctx.owner, n)
  // La tanda es el número de pedido, no de logos guardados: un logo que falló no repite la variante.
  const ronda = Math.max(-1, ...(row.logos ?? []).map((l) => l.ronda)) + 1
  const logos = Array.from({ length: n }, (_, i) => ({ id: randomUUID(), opcion: ronda * LOGOS_POR_TANDA + i }))
  const e = enCurso('logos', n, { ronda })
  await updateMarca(marcaId, { en_curso: e })
  await arrancar(ctx, row, e, { tipo: 'logos', marcaId, logos, ronda, owner: ctx.owner })
  return obtenerMarca(ctx.userId, marcaId)
}

export async function elegirLogo(userId: string, marcaId: string, logoId: string): Promise<Marca> {
  const row = await filaDe(userId, marcaId)
  const logo = (row.logos ?? []).find((l) => l.id === logoId)
  if (!logo) throw new BrandingError('Ese logo ya no está en esta marca. Recarga la página.', 404)
  // `logo_url`: la columna del flujo viejo que lee la landing.
  await updateMarca(marcaId, { logo_elegido: logoId, logo_url: logo.url })
  return obtenerMarca(userId, marcaId)
}

/**
 * Etiqueta y mockup con el logo elegido. La FORMA del mockup sale, en este orden:
 *   1. `envaseUrl`: el envase que el usuario subió en Branding (`subidas.ts`). Solo se acepta si está
 *      en SU carpeta del bucket; de él se toma el formato, nunca lo impreso.
 *   2. `fotoReferencia`: una foto de la ficha (subida o de la tienda). Otra URL se ignora.
 */
export async function generarPiezas(ctx: Ctx, marcaId: string, fotoReferencia: string | null, envaseUrl: string | null = null): Promise<Marca> {
  const row = await filaDe(ctx.userId, marcaId)
  if (!row.logo_elegido || !(row.logos ?? []).some((l) => l.id === row.logo_elegido))
    throw new BrandingError('Falta elegir un logo. Elige una de las opciones y vuelve a intentarlo.', 409)
  sinTrabajoEnCurso(row)
  await exigirCreditos(ctx.owner, COSTOS.piezas)
  if (envaseUrl && !esSubidaDe(envaseUrl, ctx.userId))
    throw new BrandingError('No encontramos la foto del envase. Vuelve a subirla.', 400)
  const foto = envaseUrl ? { url: envaseUrl, origen: 'envase' as const } : await fotoDeFicha(ctx.userId, row, fotoReferencia)
  const logoId = row.logo_elegido
  const e = enCurso('piezas', 2)
  await updateMarca(marcaId, {
    en_curso: e,
    piezas: {
      etiqueta: { estado: 'generando', imagenUrl: null, logoId },
      mockup: { estado: 'generando', imagenUrl: null, logoId, ...referenciaDe(foto) },
    },
  })
  await arrancar(ctx, row, e, { tipo: 'piezas', marcaId, logoId, owner: ctx.owner, foto })
  return obtenerMarca(ctx.userId, marcaId)
}

/** La foto de la ficha que pidió la vista, si de verdad es de esa ficha y no es el mockup de marca. */
async function fotoDeFicha(userId: string, row: MarcaRow, url: string | null): Promise<FotoMockup | null> {
  if (!url || !row.ficha_id) return null
  const fichaRow = await getFichaRow(row.ficha_id, userId)
  const f = fichaRow ? toFicha(fichaRow).fotos.find((x) => x.url === url && x.origen !== 'branding') : null
  return f ? { url: f.url, origen: f.origen === 'tienda' ? 'tienda' : 'subida' } : null
}

/** Lo que el mockup guarda de su forma: la URL y si fue un envase o una foto del producto. */
export function referenciaDe(foto: FotoMockup | null): Pick<PiezaMarca, 'referenciaUrl' | 'referenciaTipo'> {
  return { referenciaUrl: foto?.url ?? null, referenciaTipo: foto ? (foto.origen === 'envase' ? 'envase' : 'producto') : null }
}

// ─── Descargas ───────────────────────────────────────────────────────────────

export type QueDescargar = 'logo' | 'etiqueta' | 'mockup' | 'kit'

/** Los bytes de una pieza o del kit (.zip), con su nombre. Pasa por la ruta: `<a download>` no baja de otro origen. */
export async function archivoDeMarca(userId: string, marcaId: string, que: QueDescargar): Promise<{ data: Buffer; mimeType: string; nombre: string }> {
  const row = await filaDe(userId, marcaId)
  const m = (await conCreditos([row]))[0]
  const slug = brandSlug(m.brief.nombre)
  const logo = m.logos.find((l) => l.id === m.logoElegido) ?? null
  const bajar = async (url: string | null) => (url ? (await fetchAsBuffer(url)).buffer : null)

  if (que === 'kit') {
    if (!m.direccion) throw new BrandingError('Esta marca todavía no tiene nada para descargar. Propón la dirección primero.', 409)
    const fichaRow = row.ficha_id ? await getFichaRow(row.ficha_id, userId) : null
    const [identidad, logoB, etiqueta, mockup] = await Promise.all([
      bajar(row.mockup_url), bajar(logo?.imagenUrl ?? null),
      bajar(m.etiqueta.estado === 'listo' ? m.etiqueta.imagenUrl : null), bajar(m.mockup.estado === 'listo' ? m.mockup.imagenUrl : null),
    ])
    const { zip, filename } = await buildKit({
      brandName: m.brief.nombre,
      productDescription: fichaRow?.nombre ?? '',
      audience: fichaRow?.publico ? [fichaRow.publico] : [],
      feel: [...m.brief.vibras, ...m.brief.estilos.map((e) => ESTILOS.find((x) => x.value === e)?.label ?? e)],
      style: { palette: [], inspiration: '' },
      direccion: m.direccion,
      identidad, logo: logoB, etiqueta, mockup,
    })
    return { data: zip, mimeType: 'application/zip', nombre: filename }
  }
  if (que === 'logo') {
    if (!logo?.imagenUrl) throw new BrandingError('Todavía no elegiste un logo. Elige uno de las opciones y vuelve a descargar.', 409)
    const { buffer, mimeType } = await fetchAsBuffer(logo.imagenUrl)
    return { data: buffer, mimeType, nombre: `${slug}-logo.png` }
  }
  const p = m[que]
  if (p.estado !== 'listo' || !p.imagenUrl)
    throw new BrandingError(`${que === 'etiqueta' ? 'La etiqueta todavía no está lista' : 'El mockup todavía no está listo'}. Espera a que termine de generarse.`, 409)
  const { buffer, mimeType } = await fetchAsBuffer(p.imagenUrl)
  return { data: buffer, mimeType, nombre: `${slug}-${que}.png` }
}

export async function borrarMarca(userId: string, id: string): Promise<void> {
  if (!(await borrarMarcaRow(id, userId))) {
    throw new BrandingError('No encontramos esa marca. Recarga el historial.', 404)
  }
}
