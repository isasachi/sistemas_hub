// Traducción PURA entre la sesión del núcleo v2 (`LandingSession`, en inglés y pensada para el
// motor) y lo que ve la vista nueva (`LandingSesion` de `lib/client/ports/landing.ts`). Sin I/O:
// se prueba sola.
import { createHash } from 'crypto'
import type {
  LandingBloqueo, LandingDatos, LandingSeccion, LandingSesion,
} from '@/lib/client/ports/landing'
import { inSkeletonOrder, type SectionId } from './catalog'
import { sectionSupport } from './flow'
import type { LandingSession } from './schemas'
import type { EnCurso, LandingRow } from './landings-db'

/** Un análisis colgado más que esto se da por muerto (mismo plazo que `landing_v2_reclamar_analisis`). */
export const VENCE_ANALISIS_MS = 10 * 60_000
/** Un render colgado más que esto se da por muerto (mismo plazo que `landing_v2_reclamar_seccion`). */
export const VENCE_SECCION_MS = 12 * 60_000
/** 1 generación + 3 cambios por sección. ⚠️ Desde 2026-11-23 `gen-quota` ya no lo impone (los créditos son el único límite): hoy es un tope SOLO de la vista. */
export const INTENTOS_POR_SECCION = 4

const vivo = (desde: string | undefined, vence: number, ahora: number) => !!desde && ahora - Date.parse(desde) < vence

/** Los datos de la vista → los inputs del núcleo. La foto del producto no la toca la vista. */
export function aInputs(d: LandingDatos, foto: string | null): LandingSession['inputs'] {
  return {
    productName: d.nombreEnvase.trim(),
    marketResearch: d.investigacion,
    researchFile: d.investigacionArchivo,
    pricing: {
      packs: d.packs
        .filter((p) => p.nombre.trim() && p.precio > 0)
        .map((p) => ({ name: p.nombre.trim(), quantity: p.cantidad, price: p.precio, compareAt: p.antes && p.antes > 0 ? p.antes : null, label: p.etiqueta?.trim() || null })),
      notes: d.condiciones,
    },
    niche: d.nicho,
    nicheOther: d.nicho === 'other' ? d.nichoOtro?.trim() || null : null,
    ...(foto ? { productImageUrl: foto } : {}),
    proofImageUrls: d.fotosPrueba,
  }
}

export function aDatos(s: LandingSession): LandingDatos {
  const i = s.inputs
  return {
    nombreEnvase: i.productName ?? '',
    nicho: i.niche ?? 'other',
    nichoOtro: i.nicheOther ?? null,
    investigacion: i.marketResearch ?? '',
    investigacionArchivo: i.researchFile ?? null,
    packs: (i.pricing?.packs ?? []).map((p) => ({ nombre: p.name, cantidad: p.quantity, precio: p.price, antes: p.compareAt, etiqueta: p.label })),
    condiciones: i.pricing?.notes ?? '',
    fotosPrueba: i.proofImageUrls ?? [],
    secciones: inSkeletonOrder(s.selected),
  }
}

/** Huella de lo que mira el análisis (mismos campos que `changesAnalysis`). */
export function firmaAnalisis(i: LandingSession['inputs']): string {
  const base = (['productName', 'marketResearch', 'niche', 'nicheOther', 'productImageUrl'] as const).map((k) => i[k] ?? null)
  return createHash('sha1').update(JSON.stringify(base)).digest('hex').slice(0, 16)
}

/** Secciones elegidas que no se pueden generar sin inventar. Testimonios se sabe recién tras analizar. */
export function bloqueosDe(s: LandingSession): LandingBloqueo[] {
  const out: LandingBloqueo[] = []
  for (const id of inSkeletonOrder(s.selected)) {
    if (id === 'testimonials' && !s.visualSystem) continue
    const sup = sectionSupport(s, id)
    if (!sup.ok) out.push({ seccion: id, motivo: sup.reason!, sugerida: sup.suggest })
  }
  return out
}

function seccionDe(s: LandingSession, id: SectionId, enCurso: EnCurso, errores: Record<string, string>, ahora: number): LandingSeccion {
  const st = s.sections[id]
  const versiones = (st?.versions ?? []).map((v) => ({ imagen: v.imageUrl, pedido: v.feedback, creadaEn: v.createdAt }))
  const curso = vivo(enCurso.secciones?.[id]?.desde, VENCE_SECCION_MS, ahora)
  const error = errores[id]
  const estado: LandingSeccion['estado'] = curso
    ? 'generando'
    : error && !versiones.length
      ? 'error'
      : !versiones.length
        ? 'sin_generar'
        : st?.approved
          ? 'aprobada'
          : 'en_revision'
  return {
    id,
    estado,
    versiones,
    textos: s.designs[id]?.texts.map((t) => ({ rol: t.role, texto: t.text })) ?? null,
    cambiosRestantes: Math.max(0, INTENTOS_POR_SECCION - versiones.length),
    ...(error && !curso ? { error } : {}),
  }
}

export function aLandingSesion(row: Pick<LandingRow, 'id' | 'ficha_id' | 'created_at' | 'updated_at' | 'session' | 'en_curso' | 'errores'>, creditos: number, ahora = Date.now()): LandingSesion {
  const s = row.session
  const bloqueos = bloqueosDe(s)
  const bloqueadas = new Set(bloqueos.map((b) => b.seccion))
  const secciones = inSkeletonOrder(s.selected).map((id) => seccionDe(s, id, row.en_curso, row.errores, ahora))
  const visibles = secciones.filter((x) => !bloqueadas.has(x.id))
  const enJuego = visibles.find((x) => x.estado === 'generando' || x.estado === 'en_revision' || x.estado === 'error')
  const actual = enJuego?.id ?? visibles.find((x) => x.estado !== 'aprobada')?.id ?? null
  const vs = s.visualSystem
  const analisis: LandingSesion['analisis'] = vivo(row.en_curso.analisis?.desde, VENCE_ANALISIS_MS, ahora)
    ? { estado: 'analizando' }
    : vs
      ? {
          estado: 'listo',
          sistema: {
            paleta: vs.palette.map((c) => ({ hex: c.hex, rol: c.role })),
            tipografia: vs.typography,
            fotografia: vs.photography,
            direccion: vs.artDirection,
            personas: vs.usesPeople ? vs.peopleDirection : null,
          },
          testimonios: s.testimonials.map((t) => ({ texto: t.text, nombre: t.name, ciudad: t.city })),
        }
      : row.errores.analisis
        ? { estado: 'error', mensaje: row.errores.analisis }
        : { estado: 'sin_analizar' }
  return {
    id: row.id,
    fichaId: row.ficha_id ?? '',
    titulo: `Landing de ${s.inputs.productName?.trim() || 'tu producto'}`,
    creadaEn: row.created_at,
    actualizadaEn: row.updated_at,
    datos: aDatos(s),
    fotoProducto: s.inputs.productImageUrl ?? null,
    analisis,
    secciones,
    bloqueos,
    actual,
    creditos,
  }
}
