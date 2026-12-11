import { describe, it, expect, vi, beforeEach } from 'vitest'
import { z } from 'zod'

const structured = vi.fn()
const primario = { modelId: 'gemini-3.6-flash' }
const respaldo = { modelId: 'gpt-5.4-nano' }
vi.mock('@/lib/ai-sdk', () => ({ structured: (...a: unknown[]) => structured(...a), primario, respaldo }))

const { callVideoAds, forenseCrudo, aContenido, timeoutTexto, esTimeout } = await import('./llm')

const Out = z.object({ ok: z.boolean(), extra: z.string().nullable() })
const Dominio = z.object({ ok: z.boolean(), extra: z.string().optional() })
const opts = () => structured.mock.calls[0][0]

describe('callVideoAds', () => {
  beforeEach(() => {
    structured.mockReset().mockResolvedValue({ output: { ok: true, extra: null }, model: 'gemini-3.6-flash' })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  // La causa raíz de "El producto no está flotando." dentro de la coreografía: esta tool
  // corría bajo `gemini-system.md`, el motor de anuncios ESTÁTICOS, que ordena declarar
  // la posición física del producto terminando en esa frase. Branding y landing ya tenían
  // system prompt propio; el video se había quedado con el ajeno.
  it('manda el system prompt del VIDEO, no el de anuncios estáticos', async () => {
    await callVideoAds('x', Out, Dominio, [{ text: 'hola' }])
    const system = opts().system as string
    expect(system).toContain('video ad replication engine')
    expect(system).not.toContain('static ad replication engine')
    expect(system).not.toContain('No está flotando')
    expect(system).not.toContain('physicalPosition')
  })

  it('viaja el schema de SALIDA, con el par del hub, sin reintentos del SDK y con tope por modelo', async () => {
    await callVideoAds('x', Out, Dominio, [{ text: 'hola' }])
    expect(opts().schema).toBe(Out)
    expect(opts().models).toEqual([primario, respaldo])
    expect(opts().maxRetries).toBe(0)
    expect(opts().timeoutMs('gemini-3.6-flash')).toBe(90_000)
    expect(opts().timeoutMs('gpt-5.4-nano')).toBe(30_000)
  })

  it('vuelve el de DOMINIO: un null del de salida es un ausente', async () => {
    const r = await callVideoAds('x', Out, Dominio, [{ text: 'hola' }])
    expect(r).toEqual({ ok: true })
  })

  it('el validate pide corrección nombrando el campo que el dominio rechaza', async () => {
    await callVideoAds('x', Out, z.object({ ok: z.literal(false) }), [{ text: 'hola' }]).catch(() => {})
    const correccion = opts().validate({ ok: true, extra: null })
    expect(correccion).toContain('ok')
    expect(opts().validate({ ok: false, extra: null })).toBeNull()
  })
})

describe('aContenido', () => {
  it('un inlineData base64 viaja como file part binario, en el mismo orden', () => {
    const c = aContenido([{ inlineData: { mimeType: 'image/png', data: Buffer.from('abc').toString('base64') } }, { text: 'hola' }])
    expect(c[0]).toMatchObject({ type: 'file', mediaType: 'image/png' })
    expect(Buffer.from((c[0] as { data: Buffer }).data).toString()).toBe('abc')
    expect(c[1]).toEqual({ type: 'text', text: 'hola' })
  })
})

describe('forenseCrudo', () => {
  beforeEach(() => {
    structured.mockReset()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  it('Gemini SOLO (sin respaldo: no procesa video), con el video primero y el schema de salida', async () => {
    structured.mockRejectedValue(new Error('sin respuesta'))
    await forenseCrudo({ data: Buffer.from('v'), mediaType: 'video/mp4' }).catch(() => {})
    expect(opts().models).toEqual([primario])
    expect(opts().content[0]).toMatchObject({ type: 'file', mediaType: 'video/mp4' })
    expect(opts().schema.shape.cortes).toBeDefined()
  })

  it('un error transitorio se reintenta hasta 3 veces; un timeout se tira de una', async () => {
    structured.mockRejectedValue(new Error('500'))
    await expect(forenseCrudo({ data: Buffer.from('v'), mediaType: 'video/mp4' })).rejects.toThrow('500')
    expect(structured).toHaveBeenCalledTimes(3)

    structured.mockReset().mockRejectedValue(Object.assign(new Error('x'), { cause: { name: 'TimeoutError' } }))
    await expect(forenseCrudo({ data: Buffer.from('v'), mediaType: 'video/mp4' })).rejects.toThrow()
    expect(structured).toHaveBeenCalledTimes(1)
  })
})

describe('esTimeout / timeoutTexto', () => {
  it('reconoce el timeout aunque venga envuelto', () => {
    expect(esTimeout({ name: 'TimeoutError' })).toBe(true)
    expect(esTimeout({ name: 'APICallError', cause: { name: 'AbortError' } })).toBe(true)
    expect(esTimeout(new Error('500'))).toBe(false)
  })
  it('Gemini 90 s, OpenAI 30 s', () => {
    expect(timeoutTexto('gemini-3.6-flash')).toBe(90_000)
    expect(timeoutTexto('gpt-5.4-nano')).toBe(30_000)
  })
})

describe('callVideoAds con verificar', () => {
  beforeEach(() => structured.mockReset().mockResolvedValue({ output: { ok: true, extra: null }, model: 'gemini-3.6-flash' }))
  it('el verificador del caller corre DESPUÉS del dominio y su corrección viaja', async () => {
    await callVideoAds('x', Out, Dominio, [{ text: 'hola' }], (t) => (t.extra === undefined ? 'falta extra' : null))
    expect(opts().validate({ ok: true, extra: null })).toBe('falta extra')
    expect(opts().validate({ ok: true, extra: 'sí' })).toBeNull()
  })
})
