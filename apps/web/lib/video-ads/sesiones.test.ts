import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SesionRow } from './sesiones-db'
import type { ForensicReport } from './forensic'

const mocks = vi.hoisted(() => ({
  getSesionRow: vi.fn(),
  actualizarSesion: vi.fn(),
  crearSesionRow: vi.fn(),
  borrarSesion: vi.fn(),
  listarSesionRows: vi.fn(),
  getFichaRow: vi.fn(),
  toFicha: vi.fn(),
  fetchAsBuffer: vi.fn(),
  createSignedUpload: vi.fn(),
  storagePublicUrl: vi.fn((path: string) => `https://storage.test/${path}`),
  getKieKey: vi.fn(),
}))

vi.mock('./sesiones-db', () => ({
  getSesionRow: mocks.getSesionRow,
  actualizarSesion: mocks.actualizarSesion,
  crearSesionRow: mocks.crearSesionRow,
  borrarSesion: mocks.borrarSesion,
  listarSesionRows: mocks.listarSesionRows,
}))

vi.mock('@/lib/fichas/db', () => ({
  getFichaRow: mocks.getFichaRow,
  toFicha: mocks.toFicha,
}))

vi.mock('@/lib/storage', () => ({
  fetchAsBuffer: mocks.fetchAsBuffer,
  createSignedUpload: mocks.createSignedUpload,
  storagePublicUrl: mocks.storagePublicUrl,
}))

vi.mock('@/lib/user-settings', () => ({
  getKieKey: mocks.getKieKey,
}))

vi.mock('./motor', () => ({
  generarLotes: vi.fn(),
  rehacerLote: vi.fn(),
  mensajeDe: vi.fn(),
}))

import { adaptar, usarPlantilla, VideoError, type Ctx } from './sesiones'
import { PLANTILLAS_VIDEO_VERSION } from './plantillas'

const FORENSE_VALIDO: ForensicReport = {
  duracionTotalSeg: 18,
  caracteresGuion: 24,
  guionOriginal: 'Probé este sérum 7 días.',
  manoQueGraba: 'ninguna',
  sujeto: 'Mujer joven',
  vestuario: 'Polo crema',
  producto: 'Frasco gotero',
  fondo: 'Baño luminoso',
  elementosGraficos: 'Ninguno',
  cortes: [
    {
      n: 1,
      tiempo: '00:00 - 00:18',
      duracionSeg: 18,
      accion: 'Sostiene el frasco y habla a cámara',
      hechos: [{ desde: 0, hasta: 18, texto: 'Sostiene el frasco y habla a cámara' }],
      camara: 'cámara apoyada o en trípode, fija, plano medio, frontal',
      soporteCamara: 'apoyada_o_tripode',
      movimientoCamara: 'fija',
      encuadreCamara: 'plano medio',
      anguloCamara: 'frontal',
      manoQueGraba: 'ninguna',
      evidenciaCamara: '',
      dialogo: 'Probé este sérum 7 días.',
      textoOverlay: 'No aparece',
      transicion: 'corte directo',
    },
  ],
  tomas: [
    {
      n: 1,
      encuadre: 'plano medio',
      posicion: 'centro',
      accionFisica: 'habla a cámara',
      objeto: 'frasco',
      dialogo: 'Probé este sérum 7 días.',
      duracionSeg: 18,
    },
  ],
  edicion: {
    sincronizacion: 'directa',
    textoOverlay: 'ninguno',
    escalaZoom: 'sin zoom',
    cortes: '1 corte',
    ritmo: 'medio',
    corteFinal: 'seco',
  },
  resumenParaUsuario: 'Video UGC corto de un corte.',
}

const ENTRADA = {
  angulo: 'Resultados en 7 días',
  problema: 'Piel opaca',
  restricciones: 'Sin promesas médicas',
}

const FICHA = {
  id: 'f1',
  nombre: 'Sérum C',
  problema: 'Piel opaca',
  beneficios: ['Más brillo'],
  publico: 'Mujeres 25-40',
  fotos: [{ url: 'https://storage.test/prod.png', origen: 'usuario' }],
}

const fila = (o: Partial<SesionRow> = {}): SesionRow => ({
  id: 's1',
  created_at: '2026-12-15T10:00:00Z',
  step: 0,
  user_id: 'u1',
  ficha_id: 'f1',
  reference_video_url: 'https://storage.test/old-ref.mp4',
  forensic_analysis: FORENSE_VALIDO,
  character_url: null,
  avatar_url: null,
  product_url: null,
  product_scan: null,
  product_name: 'Sérum C',
  what_it_does: 'Piel opaca',
  target_audience: 'Mujeres 25-40',
  angle: 'Anterior',
  problem: 'Anterior',
  character_desc: null,
  character_ethnicity: null,
  accent: null,
  voice: null,
  constraints: null,
  validation: null,
  template: null,
  adapted: null,
  character_prompt: null,
  consistency_block: null,
  voice_profile: null,
  tomas_visuales: { version: 1, tomas: [] },
  lotes: null,
  video_url: null,
  duration: null,
  render_done: false,
  reference_name: 'Ref vieja',
  reference_meta: { duracionSeg: 10, ancho: 720, alto: 1280 },
  analisis_estado: 'lista',
  analisis_desde: '2026-12-15T10:00:00Z',
  analisis_error: null,
  avatar_para: null,
  avatar_estado: null,
  avatar_error: null,
  adaptacion_estado: null,
  adaptacion_desde: null,
  adaptacion_error: null,
  sondeo_hasta: null,
  anclas_estado: 'listas',
  anclas_desde: '2026-12-15T10:01:00Z',
  anclas_error: null,
  montaje: [{ clip: 1, desde: 0, hasta: 5 }],
  actualizada_en: '2026-12-15T10:02:00Z',
  ...o,
})

const loteRenderizado = () => [
  {
    n: 1,
    tomas: [],
    duracionSeg: 8,
    prompt: 'p',
    taskId: 'task-1',
    status: 'success' as const,
    videoUrl: 'https://cdn.test/clip-1.mp4',
    failMsg: null,
    scriptHash: 'h1',
  },
]

const ctxDe = () => {
  const lanzar = vi.fn(async () => 'wf-1')
  const ctx: Ctx = { userId: 'u1', lanzar }
  return { ctx, lanzar }
}

const URL_VIDEO_UGC = `https://storage.test/video-plantillas/ugc.mp4?v=${PLANTILLAS_VIDEO_VERSION}`

describe('usarPlantilla', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getFichaRow.mockResolvedValue({ id: 'f1' })
    mocks.toFicha.mockReturnValue(FICHA)
    mocks.fetchAsBuffer.mockResolvedValue({ buffer: Buffer.from(JSON.stringify(FORENSE_VALIDO)) })
    mocks.actualizarSesion.mockResolvedValue(undefined)
  })

  it('reusa base sin character_url limpiando visuales, montaje y avatar en un único actualizarSesion', async () => {
    const base = fila({
      id: 's-base',
      character_url: null,
      avatar_url: 'https://storage.test/avatar-sin-foto.png',
      avatar_para: 'AVATAR_SIN_FOTO',
      avatar_estado: 'listo',
      avatar_error: 'err previo',
      consistency_block: 'bloque previo',
      voice_profile: { timbre: 'agudo' } as unknown as SesionRow['voice_profile'],
      character_prompt: 'prompt previo',
    })
    const actualizada = fila({
      ...base,
      reference_video_url: URL_VIDEO_UGC,
      reference_name: 'Plantilla · UGC',
      tomas_visuales: null,
      anclas_estado: null,
      anclas_desde: null,
      anclas_error: null,
      montaje: null,
      avatar_url: null,
      avatar_para: null,
      avatar_estado: null,
      avatar_error: null,
      consistency_block: null,
      voice_profile: null,
      character_prompt: null,
    })
    mocks.getSesionRow.mockResolvedValueOnce(base).mockResolvedValueOnce(actualizada).mockResolvedValueOnce(actualizada)

    const { ctx, lanzar } = ctxDe()
    await usarPlantilla(ctx, { fichaId: 'f1', base: 's-base', plantillaId: 'ugc', entrada: ENTRADA })

    expect(mocks.actualizarSesion).toHaveBeenCalledTimes(1)
    expect(mocks.crearSesionRow).not.toHaveBeenCalled()
    expect(lanzar).not.toHaveBeenCalled()

    const [id, patch] = mocks.actualizarSesion.mock.calls[0]
    expect(id).toBe('s-base')
    expect(patch).toMatchObject({
      reference_video_url: URL_VIDEO_UGC,
      forensic_analysis: FORENSE_VALIDO,
      analisis_estado: 'lista',
      analisis_error: null,
      tomas_visuales: null,
      anclas_estado: null,
      anclas_desde: null,
      anclas_error: null,
      montaje: null,
      avatar_url: null,
      avatar_para: null,
      avatar_estado: null,
      avatar_error: null,
      consistency_block: null,
      voice_profile: null,
      character_prompt: null,
    })
    expect(typeof patch.analisis_desde).toBe('string')
  })

  it('reusa base con character_url conservando el personaje y lanzando avatar', async () => {
    const base = fila({
      id: 's-con-foto',
      character_url: 'https://storage.test/persona.jpg',
      avatar_url: 'https://storage.test/avatar.png',
      avatar_para: 'https://storage.test/persona.jpg',
      avatar_estado: 'listo',
      avatar_error: null,
      consistency_block: 'bloque real',
      voice_profile: { timbre: 'calido' } as unknown as SesionRow['voice_profile'],
      character_prompt: 'prompt real',
    })
    const actualizada = fila({
      ...base,
      reference_video_url: URL_VIDEO_UGC,
      tomas_visuales: null,
      anclas_estado: null,
      anclas_desde: null,
      anclas_error: null,
      montaje: null,
    })
    mocks.getSesionRow.mockResolvedValueOnce(base).mockResolvedValueOnce(actualizada).mockResolvedValueOnce(actualizada)

    const { ctx, lanzar } = ctxDe()
    await usarPlantilla(ctx, { fichaId: 'f1', base: 's-con-foto', plantillaId: 'ugc', entrada: ENTRADA })

    expect(mocks.actualizarSesion).toHaveBeenCalledTimes(1)
    const [, patch] = mocks.actualizarSesion.mock.calls[0]
    expect(patch).toMatchObject({
      reference_video_url: URL_VIDEO_UGC,
      forensic_analysis: FORENSE_VALIDO,
      analisis_estado: 'lista',
      analisis_error: null,
      tomas_visuales: null,
      anclas_estado: null,
      anclas_desde: null,
      anclas_error: null,
      montaje: null,
    })
    expect(patch).not.toHaveProperty('character_url')
    expect(patch).not.toHaveProperty('avatar_url')
    expect(patch).not.toHaveProperty('avatar_para')
    expect(patch).not.toHaveProperty('avatar_estado')
    expect(patch).not.toHaveProperty('avatar_error')
    expect(patch).not.toHaveProperty('consistency_block')
    expect(patch).not.toHaveProperty('voice_profile')
    expect(patch).not.toHaveProperty('character_prompt')
    expect(lanzar).toHaveBeenCalledWith({ tipo: 'avatar', id: 's-con-foto' })
  })

  it('crea nueva sesión tras base renderizada heredando personaje solo si base.character_url existe', async () => {
    const baseConFoto = fila({
      id: 's-render-foto',
      lotes: loteRenderizado(),
      character_url: 'https://storage.test/persona.jpg',
      avatar_url: 'https://storage.test/avatar.png',
      avatar_para: 'https://storage.test/persona.jpg',
      avatar_estado: 'listo',
      consistency_block: 'bloque real',
      voice_profile: { timbre: 'calido' } as unknown as SesionRow['voice_profile'],
      character_prompt: 'prompt real',
    })
    const nuevaConFoto = fila({
      id: 's-nueva-1',
      reference_video_url: URL_VIDEO_UGC,
      character_url: baseConFoto.character_url,
      avatar_url: baseConFoto.avatar_url,
      avatar_para: baseConFoto.avatar_para,
      avatar_estado: baseConFoto.avatar_estado,
      consistency_block: baseConFoto.consistency_block,
      voice_profile: baseConFoto.voice_profile,
      character_prompt: baseConFoto.character_prompt,
    })
    mocks.getSesionRow.mockResolvedValueOnce(baseConFoto).mockResolvedValueOnce(nuevaConFoto)
    mocks.crearSesionRow.mockResolvedValueOnce(nuevaConFoto)

    const { ctx: ctx1, lanzar: lanzar1 } = ctxDe()
    await usarPlantilla(ctx1, { fichaId: 'f1', base: 's-render-foto', plantillaId: 'ugc', entrada: ENTRADA })

    expect(mocks.crearSesionRow).toHaveBeenCalledTimes(1)
    expect(mocks.actualizarSesion).not.toHaveBeenCalled()
    expect(mocks.crearSesionRow.mock.calls[0][0]).toMatchObject({
      reference_video_url: URL_VIDEO_UGC,
      forensic_analysis: FORENSE_VALIDO,
      analisis_estado: 'lista',
      analisis_error: null,
      character_url: 'https://storage.test/persona.jpg',
      avatar_url: 'https://storage.test/avatar.png',
      avatar_para: 'https://storage.test/persona.jpg',
      avatar_estado: 'listo',
      consistency_block: 'bloque real',
      voice_profile: { timbre: 'calido' },
      character_prompt: 'prompt real',
      user_id: 'u1',
      ficha_id: 'f1',
    })
    expect(lanzar1).toHaveBeenCalledWith({ tipo: 'avatar', id: 's-nueva-1' })

    vi.clearAllMocks()
    mocks.getFichaRow.mockResolvedValue({ id: 'f1' })
    mocks.toFicha.mockReturnValue(FICHA)
    mocks.fetchAsBuffer.mockResolvedValue({ buffer: Buffer.from(JSON.stringify(FORENSE_VALIDO)) })

    const baseSinFoto = fila({
      id: 's-render-sin-foto',
      lotes: loteRenderizado(),
      character_url: null,
      avatar_url: 'https://storage.test/avatar-sin-foto.png',
      avatar_para: 'AVATAR_SIN_FOTO',
      avatar_estado: 'listo',
      consistency_block: 'bloque previo',
      voice_profile: { timbre: 'VOZ_SIN_PERSONA' } as unknown as SesionRow['voice_profile'],
      character_prompt: 'prompt previo',
    })
    const nuevaSinFoto = fila({
      id: 's-nueva-2',
      reference_video_url: URL_VIDEO_UGC,
      character_url: null,
      avatar_url: null,
      avatar_para: null,
      avatar_estado: null,
      consistency_block: null,
      voice_profile: null,
      character_prompt: null,
    })
    mocks.getSesionRow.mockResolvedValueOnce(baseSinFoto).mockResolvedValueOnce(nuevaSinFoto)
    mocks.crearSesionRow.mockResolvedValueOnce(nuevaSinFoto)

    const { ctx: ctx2, lanzar: lanzar2 } = ctxDe()
    await usarPlantilla(ctx2, { fichaId: 'f1', base: 's-render-sin-foto', plantillaId: 'ugc', entrada: ENTRADA })

    expect(mocks.crearSesionRow).toHaveBeenCalledTimes(1)
    expect(mocks.actualizarSesion).not.toHaveBeenCalled()
    const payload = mocks.crearSesionRow.mock.calls[0][0]
    expect(payload).toMatchObject({
      reference_video_url: URL_VIDEO_UGC,
      forensic_analysis: FORENSE_VALIDO,
      analisis_estado: 'lista',
      analisis_error: null,
      user_id: 'u1',
      ficha_id: 'f1',
    })
    expect(payload).not.toHaveProperty('character_url')
    expect(payload).not.toHaveProperty('avatar_url')
    expect(payload).not.toHaveProperty('avatar_para')
    expect(payload).not.toHaveProperty('avatar_estado')
    expect(payload).not.toHaveProperty('consistency_block')
    expect(payload).not.toHaveProperty('voice_profile')
    expect(payload).not.toHaveProperty('character_prompt')
    expect(lanzar2).not.toHaveBeenCalled()
  })

  it('lanza VideoError 503 sin tocar la DB si forense.json no pasa ForensicReportSchema', async () => {
    mocks.fetchAsBuffer.mockResolvedValueOnce({ buffer: Buffer.from(JSON.stringify({ duracionTotalSeg: 10 })) })
    const { ctx, lanzar } = ctxDe()

    await expect(
      usarPlantilla(ctx, { fichaId: 'f1', base: 's-base', plantillaId: 'ugc', entrada: ENTRADA }),
    ).rejects.toSatisfy((err: unknown) => err instanceof VideoError && err.status === 503)

    expect(mocks.getFichaRow).not.toHaveBeenCalled()
    expect(mocks.getSesionRow).not.toHaveBeenCalled()
    expect(mocks.actualizarSesion).not.toHaveBeenCalled()
    expect(mocks.crearSesionRow).not.toHaveBeenCalled()
    expect(lanzar).not.toHaveBeenCalled()
  })

  it('persiste duracionObjetivo en reference_meta y preferencia de voz en voice al usarPlantilla', async () => {
    mocks.getFichaRow.mockResolvedValueOnce({ id: 'f1' })
    mocks.toFicha.mockReturnValueOnce(FICHA)
    mocks.fetchAsBuffer.mockResolvedValueOnce({ buffer: Buffer.from(JSON.stringify(FORENSE_VALIDO)) })
    const nueva = fila({
      id: 's-opciones',
      reference_video_url: URL_VIDEO_UGC,
      reference_meta: { duracionSeg: 18, ancho: 720, alto: 1280, duracionObjetivo: 'largo' },
      voice: 'varon',
    })
    mocks.crearSesionRow.mockResolvedValueOnce(nueva)
    mocks.getSesionRow.mockResolvedValueOnce(nueva)

    const { ctx } = ctxDe()
    const res = await usarPlantilla(ctx, {
      fichaId: 'f1',
      base: null,
      plantillaId: 'ugc',
      entrada: { ...ENTRADA, duracion: 'largo', voz: 'varon' },
    })

    expect(mocks.crearSesionRow).toHaveBeenCalledWith(expect.objectContaining({
      reference_meta: { duracionSeg: 18, ancho: 720, alto: 1280, duracionObjetivo: 'largo' },
      voice: 'varon',
    }))
    expect(res.entrada.duracion).toBe('largo')
    expect(res.entrada.voz).toBe('varon')
  })
})

describe('adaptar', () => {
  const FICHA_CON_FOTO = { ...FICHA, fotos: [{ url: 'https://storage.test/prod.png', origen: 'subida' as const }] }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getFichaRow.mockResolvedValue({ id: 'f1' })
    mocks.toFicha.mockReturnValue(FICHA_CON_FOTO)
  })

  it('actualiza duracionObjetivo y voice y limpia el avatar autogenerado si cambia la voz sin foto propia', async () => {
    const previa = fila({
      id: 's-sin-foto',
      forensic_analysis: FORENSE_VALIDO,
      reference_video_url: URL_VIDEO_UGC,
      reference_meta: { duracionSeg: 18, ancho: 720, alto: 1280, duracionObjetivo: 'corto' },
      voice: 'mujer',
      character_url: null,
      avatar_url: 'https://storage.test/av.png',
      avatar_para: 'sin-foto',
      avatar_estado: 'listo',
      consistency_block: 'cb',
      voice_profile: { timbre: 'claro' } as unknown as SesionRow['voice_profile'],
      character_prompt: 'cp',
    })
    const actualizada = fila({
      ...previa,
      reference_meta: { duracionSeg: 18, ancho: 720, alto: 1280, duracionObjetivo: 'estandar' },
      voice: 'varon',
      avatar_url: null,
      avatar_para: null,
      avatar_estado: null,
      voice_profile: null,
    })
    mocks.getSesionRow.mockResolvedValueOnce(previa).mockResolvedValueOnce(actualizada)

    const { ctx, lanzar } = ctxDe()
    await adaptar(ctx, 's-sin-foto', { ...ENTRADA, duracion: 'estandar', voz: 'varon' })

    expect(mocks.actualizarSesion).toHaveBeenCalledWith('s-sin-foto', expect.objectContaining({
      reference_meta: { duracionSeg: 18, ancho: 720, alto: 1280, duracionObjetivo: 'estandar' },
      voice: 'varon',
      avatar_url: null,
      avatar_para: null,
      avatar_estado: null,
      avatar_error: null,
      consistency_block: null,
      voice_profile: null,
      character_prompt: null,
    }))
    expect(lanzar).toHaveBeenCalledWith({ tipo: 'adaptar', id: 's-sin-foto' })
  })

  it('conserva el avatar cuando el usuario subió su propia foto aunque cambie la voz en el payload', async () => {
    const previa = fila({
      id: 's-con-foto',
      forensic_analysis: FORENSE_VALIDO,
      reference_video_url: URL_VIDEO_UGC,
      reference_meta: { duracionSeg: 18, ancho: 720, alto: 1280 },
      voice: 'mujer',
      character_url: 'https://storage.test/foto.jpg',
      avatar_url: 'https://storage.test/av.png',
      avatar_para: 'https://storage.test/foto.jpg',
      avatar_estado: 'listo',
    })
    mocks.getSesionRow.mockResolvedValue(previa)

    const { ctx } = ctxDe()
    await adaptar(ctx, 's-con-foto', { ...ENTRADA, duracion: 'auto', voz: 'varon' })

    const patch = mocks.actualizarSesion.mock.calls[0][1]
    expect(patch).toMatchObject({
      reference_meta: { duracionSeg: 18, ancho: 720, alto: 1280 },
      voice: 'varon',
    })
    expect(patch).not.toHaveProperty('avatar_url')
    expect(patch).not.toHaveProperty('avatar_para')
    expect(patch).not.toHaveProperty('avatar_estado')
  })
})
