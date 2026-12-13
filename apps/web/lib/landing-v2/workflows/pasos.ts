// Los PASOS durables de landing (Workflow SDK, `"use step"`). Mismo criterio que anuncios y branding:
//
// ⚠️ NINGÚN PASO TIRA: marca el resultado y devuelve. Un paso que tira se REINTENTA, y reintentar un
// render es pagar otra imagen (y otra pasada del director, que lee un PDF de 25 MB). Los modelos ya
// traen su respaldo y su reintento adentro (`structured`, `generateImage`, `editWithPrompt`).
//
// ⚠️ El crédito se cobra AL TERMINAR BIEN (`recordGenQuota` tras `finSeccion`), con el kind de
// siempre (`landing-section:v2-<id>`): 1 crédito por imagen. Desde el 2026-12-13 "bien" incluye la
// PUERTA DE CALIDAD (`renderConPuerta`): un render que sigue con errores de texto tras su reintento
// se entrega marcado (`avisos`) y NO se cobra.
import { editWithPrompt, NANO_BANANA_PRO } from '@/lib/gemini'
import type { CreditOwner } from '@/lib/credits'
import { checkGenQuota, recordGenQuota } from '@/lib/gen-quota'
import { fetchAsBase64 } from '@/lib/storage'
import { analyzeProduct } from '../analyze'
import type { SectionId } from '../catalog'
import { finAnalisis, finSeccion, getLandingInterna } from '../landings-db'
import { sectionKind } from '../quota'
import { latestVersion, UserError } from '../schemas'
import { directSection, renderConPuerta, subirVersion } from '../section'

const FALLO_ANALISIS = 'No pudimos analizar tu producto. Vuelve a intentarlo en un momento.'
const FALLO_SECCION = 'No se pudo generar la imagen y no se cobró. Vuelve a intentarlo.'

/** El sistema visual y los testimonios. Entra solo si los datos no cambiaron mientras corría. */
export async function pasoAnalizar(landingId: string, firma: string): Promise<'listo' | 'descartado' | 'error'> {
  'use step'
  try {
    const row = await getLandingInterna(landingId)
    if (!row || row.en_curso.analisis?.firma !== firma) return 'descartado'
    const s = await analyzeProduct(row.session)
    await finAnalisis(landingId, firma, { visual: s.visualSystem!, testimonios: s.testimonials })
    return 'listo'
  } catch (e) {
    console.error(`[landing] análisis de ${landingId} falló`, e)
    await finAnalisis(landingId, firma, { error: e instanceof UserError ? e.message : FALLO_ANALISIS }).catch(() => {})
    return 'error'
  }
}

/** Una sección: diseño del director + render, o el cambio pedido sobre la imagen actual. */
export async function pasoSeccion(landingId: string, seccion: SectionId, pedido: string | null, owner: CreditOwner | null): Promise<'listo' | 'error'> {
  'use step'
  try {
    const row = await getLandingInterna(landingId)
    if (!row?.en_curso.secciones?.[seccion]) return 'error'
    const s = row.session
    const kind = sectionKind(seccion)
    const q = await checkGenQuota(kind, owner)
    if (q.blocked) {
      const body = (await q.blocked.json().catch(() => ({}))) as { error?: string }
      await finSeccion(landingId, seccion, { error: body.error ?? FALLO_SECCION })
      return 'error'
    }
    let b64: string
    let design = null
    let pasa = true
    let avisos: string[] | undefined
    const prev = pedido ? latestVersion(s, seccion) : null
    if (pedido && prev) {
      const img = await fetchAsBase64(prev.imageUrl)
      // El MISMO par que el render: un cambio que cae a otro respaldo cambia la estética de UNA sección.
      b64 = await editWithPrompt(img.data, img.mimeType, pedido, { aspectRatio: '9:16', respaldo: NANO_BANANA_PRO })
      if (!b64) throw new UserError('No se pudo aplicar el cambio y no se cobró. Vuelve a intentarlo.')
    } else {
      design = await directSection(s, seccion)
      ;({ b64, pasa, avisos } = await renderConPuerta(s, seccion, design))
    }
    const version = await subirVersion(s, seccion, b64, pedido, avisos)
    await finSeccion(landingId, seccion, { version, design })
    if (pasa) await recordGenQuota(landingId, kind, row.user_id)
    return 'listo'
  } catch (e) {
    console.error(`[landing] sección ${seccion} de ${landingId} falló`, e)
    await finSeccion(landingId, seccion, { error: e instanceof UserError ? e.message : FALLO_SECCION }).catch(() => {})
    return 'error'
  }
}
