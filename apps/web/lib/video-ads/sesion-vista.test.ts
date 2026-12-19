import { describe, expect, it } from 'vitest'
import { aVideoSesion, clipsDelPlan, edicionesDe, estadoDe, VENCE_MS } from './sesion-vista'
import type { SesionRow } from './sesiones-db'
import type { Lote } from './lotes'

const AHORA = Date.parse('2026-10-19T12:00:00Z')
const hace = (ms: number) => new Date(AHORA - ms).toISOString()

const toma = (n: number, duracionSeg: number, tiempoOriginal = '00:00-00:10') => ({
  n, tiempoOriginal, duracionSeg, accionVisual: `acción ${n}`, personaje: 'Mujer 25', producto: 'Frasco', locucion: `línea ${n}`,
})

// Dos tomas de 10 s con la MISMA ventana: emparejar por tiempo las confundiría.
const ADAPTED = { guionFinal: 'línea 1 línea 2', caracteresAdaptado: 15, diferenciaCaracteres: 0, tomas: [toma(1, 10), toma(2, 10)], variablesPendientes: [] as string[] }

const fila = (o: Partial<SesionRow> = {}): SesionRow => ({
  id: 's1', created_at: hace(60_000), step: 0, user_id: 'u1', ficha_id: 'f1',
  reference_video_url: null, forensic_analysis: null, character_url: null, avatar_url: null,
  product_url: null, product_scan: null, product_name: 'Corrector', what_it_does: null, target_audience: null,
  angle: 'Alivio', problem: 'Dolor', character_desc: null, character_ethnicity: null, accent: null, voice: null,
  constraints: null, validation: null, template: null, adapted: null, character_prompt: null,
  consistency_block: null, voice_profile: null, lotes: null, video_url: null, duration: null, render_done: false,
  reference_name: null, reference_meta: null, analisis_estado: null, analisis_desde: null, analisis_error: null,
  avatar_para: null, avatar_estado: null, avatar_error: null, adaptacion_estado: null, adaptacion_desde: null,
  adaptacion_error: null, sondeo_hasta: null, actualizada_en: hace(0), ...o,
} as SesionRow)

const forense = { cortes: [{ tiempo: '00:00-00:10' }, { tiempo: '00:00-00:10' }], duracionTotalSeg: 20, guionOriginal: 'x' } as unknown as SesionRow['forensic_analysis']

const lote = (n: number, o: Partial<Lote> = {}): Lote => ({
  n, tomas: [{ ...toma(n, 10) }], duracionSeg: 10, prompt: 'p', taskId: 't' + n, status: 'waiting',
  videoUrl: null, failMsg: null, scriptHash: 'h', ...o,
})

describe('estadoDe', () => {
  it('un trabajo vivo manda; uno vencido no bloquea', () => {
    expect(estadoDe(fila({ analisis_estado: 'analizando', analisis_desde: hace(30_000) }), AHORA)).toBe('analizando')
    expect(estadoDe(fila({ analisis_estado: 'analizando', analisis_desde: hace(VENCE_MS + 1) }), AHORA)).toBe('lista_para_adaptar')
    expect(estadoDe(fila({ adapted: ADAPTED, forensic_analysis: forense }), AHORA)).toBe('esperando_aprobacion')
  })
  it('con tareas en KIE: renderizando, listo o parcial según los lotes', () => {
    expect(estadoDe(fila({ lotes: [lote(1), lote(2, { videoUrl: 'v' })] }), AHORA)).toBe('renderizando')
    expect(estadoDe(fila({ lotes: [lote(1, { videoUrl: 'a' }), lote(2, { videoUrl: 'b' })] }), AHORA)).toBe('listo')
    expect(estadoDe(fila({ lotes: [lote(1, { videoUrl: 'a' }), lote(2, { status: 'fail' })] }), AHORA)).toBe('parcial')
  })
})

describe('el plan y las ediciones', () => {
  it('cada toma del plan sabe de qué toma del guion sale, aunque compartan ventana', () => {
    const clips = clipsDelPlan(fila({ adapted: ADAPTED, forensic_analysis: forense }))
    expect(clips.flatMap((c) => c.tomas.map((t) => t.indice))).toEqual([0, 1])
  })
  it('solo lo que cambió vuelve como edición, a su toma', () => {
    const actuales = clipsDelPlan(fila({ adapted: ADAPTED, forensic_analysis: forense }))
    const editados = actuales.map((c) => ({ ...c, tomas: c.tomas.map((t) => (t.indice === 1 ? { ...t, dice: 'nueva línea' } : t)) }))
    expect(edicionesDe(actuales, editados)).toEqual({ 1: 'nueva línea' })
    expect(edicionesDe(actuales, actuales)).toEqual({})
  })
})

describe('aVideoSesion', () => {
  it('el avatar está listo solo si es de la foto ACTUAL', () => {
    const base = { character_url: 'foto2', avatar_url: 'a', consistency_block: 'c', voice_profile: {} as SesionRow['voice_profile'], avatar_estado: 'listo' as const }
    expect(aVideoSesion(fila({ ...base, avatar_para: 'foto2' }), { tieneFoto: true }, AHORA).personaje?.avatar.estado).toBe('listo')
    expect(aVideoSesion(fila({ ...base, avatar_para: 'foto1' }), { tieneFoto: true }, AHORA).personaje?.avatar.estado).toBe('construyendo')
  })
  it('sin avatar ni foto del producto, el plan no deja aprobar', () => {
    const s = aVideoSesion(fila({ adapted: ADAPTED, forensic_analysis: forense }), { tieneFoto: false }, AHORA)
    const bloquean = s.plan!.checks.filter((c) => !c.ok && c.bloquea).map((c) => c.id)
    expect(bloquean).toEqual(['foto', 'personaje'])
    expect(s.clips).toEqual([{ estado: 'sin_iniciar' }, { estado: 'sin_iniciar' }])
  })
  it('una marca [PENDIENTE] en el guion bloquea el render', () => {
    const conMarca = { ...ADAPTED, guionFinal: 'línea [PENDIENTE: precio]', variablesPendientes: ['precio'] }
    const s = aVideoSesion(fila({ adapted: conMarca, forensic_analysis: forense }), { tieneFoto: true }, AHORA)
    expect(s.plan!.checks.find((c) => c.id === 'guion')?.ok).toBe(false)
  })
  it('los clips en KIE se leen de los lotes, con su progreso', () => {
    const s = aVideoSesion(fila({ adapted: ADAPTED, forensic_analysis: forense, lotes: [lote(1, { status: 'generating', progreso: 0.4 }), lote(2, { status: 'fail', failMsg: 'moderación' })] }), { tieneFoto: true }, AHORA)
    expect(s.clips).toEqual([{ estado: 'renderizando', progreso: 0.4 }, { estado: 'error', mensaje: 'moderación' }])
  })
})

describe('las sesiones de un clip por toma (con escenas)', () => {
  const tv = (anclas: (string | null)[], huella = 'h') => ({
    version: 1, huella, storyboard: { cortes: [{ n: 1, primerCuadro: 'a', movimiento: 'b' }] },
    tomas: anclas.map((ancla, i) => ({
      n: i + 1, espacio: 1, persona: 'rostro', producto: false, vozEnOff: false, promptImagen: 'x', promptMovimiento: 'y', ancla, anclaModelo: 'm',
    })),
  })

  it('el plan es un clip por toma y cada uno trae la escena de la que arranca', () => {
    const clips = clipsDelPlan(fila({ adapted: ADAPTED, forensic_analysis: forense, tomas_visuales: tv(['https://b/a1.png', null]) }))
    expect(clips.map((c) => c.tomas.map((t) => t.n))).toEqual([[1], [2]])
    expect(clips.map((c) => c.anclaUrl)).toEqual(['https://b/a1.png', null])
  })

  it('sin escenas, el plan de siempre y sin miniatura', () => {
    const clips = clipsDelPlan(fila({ adapted: ADAPTED, forensic_analysis: forense }))
    expect(clips.every((c) => c.anclaUrl === null)).toBe(true)
  })

  it('el check "escenas" aparece solo en esas sesiones y bloquea si faltan', () => {
    const base = { adapted: ADAPTED, forensic_analysis: forense, product_name: 'C' }
    const sin = aVideoSesion(fila(base), { tieneFoto: true }, AHORA)
    expect(sin.plan?.checks.some((c) => c.id === 'escenas')).toBe(false)

    const faltan = aVideoSesion(fila({ ...base, tomas_visuales: tv(['a', null]), anclas_error: 'No salió la toma 2.' }), { tieneFoto: true }, AHORA)
    expect(faltan.plan?.checks.find((c) => c.id === 'escenas')).toMatchObject({ ok: false, bloquea: true, ayuda: 'No salió la toma 2.' })
  })
})

describe('personaje sin foto', () => {
  const listo = { avatar_url: 'avatar.png', consistency_block: 'c', voice_profile: {} as SesionRow['voice_profile'], avatar_estado: 'listo' as const }
  it('antes de adaptar no hay personaje; el check dice cómo se crea', () => {
    const s = aVideoSesion(fila({ adapted: ADAPTED, forensic_analysis: forense }), { tieneFoto: true }, AHORA)
    expect(s.personaje).toBeNull()
    expect(s.plan?.checks.find((c) => c.id === 'personaje')?.ayuda).toMatch(/desde la referencia/)
  })
  it('el avatar de la descripción cuenta como listo y se muestra en lugar de la foto', () => {
    const s = aVideoSesion(fila({ ...listo, avatar_para: 'sin-foto' }), { tieneFoto: true }, AHORA)
    expect(s.personaje).toMatchObject({ desdeReferencia: true, fotoUrl: 'avatar.png', avatar: { estado: 'listo' } })
  })
  it('una foto que llega después invalida el avatar de la descripción', () => {
    const s = aVideoSesion(fila({ ...listo, avatar_para: 'sin-foto', character_url: 'foto1' }), { tieneFoto: true }, AHORA)
    expect(s.personaje?.avatar.estado).toBe('construyendo')
  })
})

describe('referencia de una plantilla del catálogo', () => {
  it('trae su póster al lado del video y expone plantillaId; una subida propia no', () => {
    const url = 'https://x.supabase.co/storage/v1/object/public/ad-uploads/video-plantillas/ugc.mp4?v=2026-12-15'
    const s = aVideoSesion(fila({ reference_video_url: url, reference_name: 'Plantilla · UGC', forensic_analysis: forense, analisis_estado: 'lista' }), { tieneFoto: true }, AHORA)
    expect(s.referencia?.posterUrl).toBe('https://x.supabase.co/storage/v1/object/public/ad-uploads/video-plantillas/ugc.jpg?v=2026-12-15')
    expect(s.plantillaId).toBe('ugc')
    const propia = aVideoSesion(fila({ reference_video_url: 'https://x.supabase.co/storage/v1/object/public/ad-uploads/s1/reference-video.mp4', reference_name: 'mio.mp4', forensic_analysis: forense, analisis_estado: 'lista' }), { tieneFoto: true }, AHORA)
    expect(propia.referencia?.posterUrl).toBeNull()
    expect(propia.plantillaId).toBeNull()
  })

  it('hidrata entrada.duracion y entrada.voz desde reference_meta y voice con fallback auto', () => {
    const s = aVideoSesion(
      fila({
        reference_meta: { duracionSeg: 20, ancho: 720, alto: 1280, duracionObjetivo: 'corto' },
        voice: 'mujer',
      }),
      { tieneFoto: true },
      AHORA,
    )
    expect(s.entrada.duracion).toBe('corto')
    expect(s.entrada.voz).toBe('mujer')

    const legacy = aVideoSesion(
      fila({
        reference_meta: { duracionSeg: 20, ancho: 720, alto: 1280 },
        voice: 'tono cercano y amable',
      }),
      { tieneFoto: true },
      AHORA,
    )
    expect(legacy.entrada.duracion).toBe('auto')
    expect(legacy.entrada.voz).toBe('auto')
  })
})

describe('video sin rostro ni foto de personaje', () => {
  it('con tomas_visuales vigentes sin rostro y voice_profile listo, no bloquea por personaje', async () => {
    const { huellaVisual } = await import('./visuales')
    const row = fila({
      adapted: ADAPTED,
      forensic_analysis: forense,
      product_url: 'https://b/prod.png',
      avatar_url: null,
      character_url: null,
      voice_profile: {} as SesionRow['voice_profile'],
    })
    const huella = huellaVisual(row)
    const s = aVideoSesion(
      {
        ...row,
        tomas_visuales: {
          version: 1,
          huella,
          storyboard: { estilo: 'animacion_3d', cortes: [{ n: 1, primerCuadro: 'a', movimiento: 'b' }] },
          tomas: [
            { n: 1, espacio: 1, persona: 'ninguna', producto: true, vozEnOff: false, hablante: 'gomita', promptImagen: 'x', promptMovimiento: 'y', ancla: 'https://b/a1.png', anclaModelo: 'm' },
            { n: 2, espacio: 1, persona: 'sin_rostro', producto: true, vozEnOff: true, hablante: '', promptImagen: 'x', promptMovimiento: 'y', ancla: 'https://b/a2.png', anclaModelo: 'm' },
          ],
        },
      },
      { tieneFoto: true },
      AHORA,
    )
    expect(s.plan?.checks.find((c) => c.id === 'personaje')).toEqual({
      id: 'personaje',
      ok: true,
      bloquea: false,
      label: 'Sin personaje en cámara',
    })
    expect(s.plan?.checks.filter((c) => !c.ok && c.bloquea)).toEqual([])
  })
})
