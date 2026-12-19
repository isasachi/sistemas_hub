import { beforeEach, describe, expect, it, vi } from 'vitest'

const analizarStoryboard = vi.fn()
const escribirPromptsToma = vi.fn()
const recordGenQuota = vi.fn()
vi.mock('./storyboard', async (orig) => ({ ...(await orig<typeof import('./storyboard')>()), analizarStoryboard }))
vi.mock('./prompts-toma', async (orig) => ({ ...(await orig<typeof import('./prompts-toma')>()), escribirPromptsToma }))
vi.mock('@/lib/gen-quota', () => ({ recordGenQuota: (...a: unknown[]) => recordGenQuota(...a) }))
vi.mock('@/lib/storage', () => ({
  headStorageFile: vi.fn(),
  fetchAsBase64: vi.fn(async (url: string) => ({ data: Buffer.from(url).toString('base64'), mimeType: 'image/png' })),
  uploadToStorage: vi.fn(),
}))
vi.mock('@/lib/ai-sdk', () => ({ imagen: vi.fn() }))

const { prepararVisuales, huellaVisual, visualesVigentes, anclasListas, tomasVisualesDe } = await import('./visuales')

const CORTES = [
  { n: 1, tiempo: '00:00 - 00:03', dialogo: 'hola' },
  { n: 2, tiempo: '00:03 - 00:05', dialogo: '' },
]
const sesion = (over: Record<string, unknown> = {}) => ({
  id: 's1',
  reference_video_url: 'https://b/ref.mp4',
  forensic_analysis: { cortes: CORTES },
  adapted: { tomas: CORTES.map((c) => ({ n: c.n, tiempoOriginal: c.tiempo, duracionSeg: 3, locucion: c.dialogo })) },
  product_scan: { productDescription: 'Un tubo morado.' },
  product_name: 'Crema',
  avatar_url: 'https://b/avatar.png',
  product_url: 'https://b/producto.png',
  consistency_block: 'Mujer de 27',
  tomas_visuales: null,
  ...over,
}) as never

const storyboard = {
  estilo: 'foto' as const,
  cortes: [
    { n: 1, vozEnOff: false, espacio: 1, persona: 'rostro', producto: false, primerCuadro: 'joven', movimiento: 'habla' },
    { n: 2, vozEnOff: true, espacio: 2, persona: 'sin_rostro', producto: true, primerCuadro: 'tubo', movimiento: 'gira' },
  ],
}
const deps = () => ({
  generar: vi.fn(async (texto: string, _refs: { data: Buffer; mediaType: string }[]) => ({ data: Buffer.from(texto), mediaType: 'image/png', model: 'gemini-3.1-flash-image' })),
  subir: vi.fn(async (_i: unknown, nombre: string) => `https://b/${nombre}.png`),
  bajar: vi.fn(async (url: string) => ({ data: Buffer.from(url), mediaType: 'image/png' })),
})

beforeEach(() => {
  analizarStoryboard.mockReset().mockResolvedValue(storyboard)
  escribirPromptsToma.mockReset().mockResolvedValue({
    tomas: [{ n: 1, promptImagen: 'una joven', promptMovimiento: 'sonríe' }, { n: 2, promptImagen: 'un tubo', promptMovimiento: 'gira' }],
  })
  recordGenQuota.mockReset()
})

describe('prepararVisuales', () => {
  it('storyboard → prompts → anclas, con la huella y lo que se ve por toma', async () => {
    const r = await prepararVisuales(sesion(), 'u1', deps())
    expect(r.fallidas).toEqual([])
    expect(r.generadas).toBe(2)
    expect(r.visuales.huella).toBe(huellaVisual(sesion() as never))
    expect(r.visuales.tomas[1]).toMatchObject({ n: 2, espacio: 2, persona: 'sin_rostro', producto: true, vozEnOff: true, ancla: 'https://b/ancla-2.png' })
    expect(anclasListas(r.visuales)).toBe(true)
    // el costo queda registrado: storyboard, prompts y una fila por ancla
    expect(recordGenQuota.mock.calls.map((c) => c[1])).toEqual(['video-storyboard', 'video-prompts-toma', 'video-ancla', 'video-ancla'])
  })

  it('con la misma huella reusa storyboard y prompts y genera SOLO las anclas que faltan', async () => {
    const primera = await prepararVisuales(sesion(), 'u1', deps())
    const guardado = { ...primera.visuales, tomas: primera.visuales.tomas.map((t) => (t.n === 2 ? { ...t, ancla: null } : t)) }
    const d = deps()
    analizarStoryboard.mockClear(); escribirPromptsToma.mockClear()
    const r = await prepararVisuales(sesion({ tomas_visuales: guardado }), 'u1', d)
    expect(analizarStoryboard).not.toHaveBeenCalled()
    expect(escribirPromptsToma).not.toHaveBeenCalled()
    expect(d.generar).toHaveBeenCalledTimes(1)
    expect(r.visuales.tomas.every((t) => t.ancla)).toBe(true)
  })

  it('otro avatar cambia la huella: se rehace todo', async () => {
    const primera = await prepararVisuales(sesion(), 'u1', deps())
    expect(visualesVigentes(sesion({ tomas_visuales: primera.visuales, avatar_url: 'https://b/otro.png' }))).toBeNull()
  })

  it('sin avatar o sin producto no arranca (no se paga un storyboard que no se va a poder usar)', async () => {
    await expect(prepararVisuales(sesion({ avatar_url: null }), 'u1', deps())).rejects.toThrow(/avatar/)
    expect(analizarStoryboard).not.toHaveBeenCalled()
  })

  it('sin avatar pero con storyboard 3D sin rostro: propaga estilo, guarda hablante y no descarga avatar', async () => {
    const sb3d = {
      estilo: 'animacion_3d' as const,
      cortes: [
        { n: 1, quienHabla: 'personaje_animado' as const, evidenciaVoz: 'boca', vozEnOff: false, espacio: 1, persona: 'ninguna' as const, producto: true, primerCuadro: 'gomita', movimiento: 'salta' },
        { n: 2, quienHabla: 'voz_en_off' as const, evidenciaVoz: 'no', vozEnOff: true, espacio: 2, persona: 'sin_rostro' as const, producto: true, primerCuadro: 'mano', movimiento: 'sirve' },
      ],
    }
    escribirPromptsToma.mockResolvedValue({
      tomas: [
        { n: 1, encaja: true, adaptacion: '', cambiaLugar: false, muestraProducto: true, promptImagen: 'gomita 3d', promptMovimiento: 'salta', hablante: 'la gomita naranja' },
        { n: 2, encaja: true, adaptacion: '', cambiaLugar: false, muestraProducto: true, promptImagen: 'mano 3d', promptMovimiento: 'sirve', hablante: '' },
      ],
    })
    const d = deps()
    const r = await prepararVisuales(sesion({ avatar_url: null }), 'u1', d, sb3d)
    expect(analizarStoryboard).not.toHaveBeenCalled()
    expect(escribirPromptsToma).toHaveBeenCalledWith(expect.objectContaining({ estilo: 'animacion_3d' }))
    expect(r.visuales.tomas[0].hablante).toBe('la gomita naranja')
    expect(r.visuales.tomas[1].hablante).toBe('')
    expect(vi.mocked(d.generar).mock.calls[0][0]).toContain('animación 3D estilo película animada')
    // La toma 2 es `sin_rostro` pero no hay avatar: solo se envía la foto del producto.
    expect(vi.mocked(d.generar).mock.calls[1][1].map((x) => x.data.toString())).toEqual(['https://b/producto.png'])
  })

  it('sin avatar y con storyboard que SÍ tiene rostro: falla exigiendo avatar', async () => {
    await expect(prepararVisuales(sesion({ avatar_url: null }), 'u1', deps(), storyboard as never)).rejects.toThrow(/avatar/)
  })
})

describe('la adaptación visual en las tomas visuales', () => {
  it('el producto en cuadro lo decide la escena NUEVA, y se guarda qué se adaptó', () => {
    const tomas = tomasVisualesDe(sesion(), storyboard as never, {
      tomas: [
        { n: 1, encaja: false, adaptacion: 'gimnasio en vez de baño', cambiaLugar: false, muestraProducto: true, promptImagen: 'a', promptMovimiento: 'b', hablante: '' },
        { n: 2, encaja: true, adaptacion: 'ignorado', cambiaLugar: false, muestraProducto: null, promptImagen: 'c', promptMovimiento: 'd', hablante: '' },
      ],
    })
    // toma 1: el original no mostraba el producto, la escena nueva sí → va la foto del producto
    expect(tomas[0]).toMatchObject({ producto: true, adaptacion: 'gimnasio en vez de baño' })
    // toma 2: encaja → sin adaptación; sin decisión del modelo, manda el storyboard
    expect(tomas[1]).toMatchObject({ producto: true, adaptacion: '' })
  })

  it('otro guion (se volvió a adaptar): reusa el storyboard pero rehace prompts y anclas', async () => {
    const primera = await prepararVisuales(sesion(), 'u1', deps())
    analizarStoryboard.mockClear(); escribirPromptsToma.mockClear()
    const otroGuion = { tomas: CORTES.map((c) => ({ n: c.n, tiempoOriginal: c.tiempo, duracionSeg: 3, locucion: `nueva ${c.n}` })) }
    const d = deps()
    const r = await prepararVisuales(sesion({ tomas_visuales: primera.visuales, adapted: otroGuion }), 'u1', d)
    expect(analizarStoryboard).not.toHaveBeenCalled()
    expect(escribirPromptsToma).toHaveBeenCalledTimes(1)
    expect(d.generar).toHaveBeenCalledTimes(2)
    expect(r.visuales.huellaGuion).not.toBe(primera.visuales.huellaGuion)
  })
})
