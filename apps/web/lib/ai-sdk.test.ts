import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

const generateText = vi.fn()
const generateImage = vi.fn()
vi.mock('ai', async (orig) => ({ ...(await orig<typeof import('ai')>()), generateText, generateImage }))

const { structured, imagen, primario, respaldo } = await import('./ai-sdk')

const schema = z.object({ a: z.string() })
const base = { name: 'prueba', schema, system: 's', content: [{ type: 'text' as const, text: 'hola' }] }

beforeEach(() => {
  generateText.mockReset()
  generateImage.mockReset()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('structured', () => {
  it('sin maxRetries no lo manda (conserva el default del SDK para los callers de antes)', async () => {
    generateText.mockResolvedValueOnce({ output: { a: 'x' } })
    await structured(base)
    expect(generateText.mock.calls[0][0]).not.toHaveProperty('maxRetries')
  })

  it('maxRetries: 0 viaja al SDK', async () => {
    generateText.mockResolvedValueOnce({ output: { a: 'x' } })
    await structured({ ...base, maxRetries: 0 })
    expect(generateText.mock.calls[0][0].maxRetries).toBe(0)
  })

  it('timeout por modelo: cada intento lleva el tope de SU modelo', async () => {
    const spy = vi.spyOn(AbortSignal, 'timeout')
    generateText.mockRejectedValueOnce(new Error('caído')).mockResolvedValueOnce({ output: { a: 'x' } })
    const r = await structured({ ...base, timeoutMs: (id) => (id === primario.modelId ? 90_000 : 30_000) })
    expect(spy.mock.calls.map((c) => c[0])).toEqual([90_000, 30_000])
    expect(r.model).toBe(respaldo.modelId)
    spy.mockRestore()
  })

  it('un modelo solo: si falla, tira el error y no busca respaldo', async () => {
    generateText.mockRejectedValueOnce(new Error('caído'))
    await expect(structured({ ...base, models: [primario] })).rejects.toThrow('caído')
    expect(generateText).toHaveBeenCalledTimes(1)
  })
})

describe('imagen', () => {
  const img = { name: 'p', imagenes: [], texto: 't', aspectRatio: '9:16' as const, respaldo: 'gemini-3-pro-image' as const }

  it('el default de reintentos sigue en 2 y no pide imageSize', async () => {
    generateImage.mockResolvedValueOnce({ image: { uint8Array: new Uint8Array([1]), mediaType: 'image/png' } })
    await imagen(img)
    expect(generateImage.mock.calls[0][0].maxRetries).toBe(2)
    expect(generateImage.mock.calls[0][0]).not.toHaveProperty('providerOptions')
  })

  it('al respaldo de Google le pide 2K con su propio tope, y maxRetries 0 viaja a los dos', async () => {
    const spy = vi.spyOn(AbortSignal, 'timeout')
    generateImage
      .mockRejectedValueOnce(new Error('moderation_blocked'))
      .mockResolvedValueOnce({ image: { uint8Array: new Uint8Array([1]), mediaType: 'image/png' } })
    const r = await imagen({ ...img, maxRetries: 0, imageSizeGoogle: '2K', timeoutGoogleMs: 60_000 })
    const [openai, google] = generateImage.mock.calls.map((c) => c[0])
    expect(openai.maxRetries).toBe(0)
    expect(openai).not.toHaveProperty('providerOptions')
    expect(google.maxRetries).toBe(0)
    expect(google.providerOptions).toEqual({ google: { imageConfig: { imageSize: '2K' } } })
    expect(spy.mock.calls.map((c) => c[0])).toEqual([90_000, 60_000])
    expect(r.model).toBe('gemini-3-pro-image')
    spy.mockRestore()
  })

  it('primarioGoogle: los dos intentos van a Google, en orden', async () => {
    generateImage
      .mockRejectedValueOnce(new Error('caído'))
      .mockResolvedValueOnce({ image: { uint8Array: new Uint8Array([1]), mediaType: 'image/png' } })
    const r = await imagen({ ...img, primarioGoogle: 'gemini-3.1-flash-image' })
    const [a, b] = generateImage.mock.calls.map((c) => c[0])
    expect(a.model.modelId).toBe('gemini-3.1-flash-image')
    expect(a).toHaveProperty('aspectRatio', '9:16')
    expect(a).not.toHaveProperty('size')
    expect(b.model.modelId).toBe('gemini-3-pro-image')
    expect(r.model).toBe('gemini-3-pro-image')
  })

  it('una imagen VACÍA del primario cae al respaldo', async () => {
    generateImage
      .mockResolvedValueOnce({ image: { uint8Array: new Uint8Array([]), mediaType: 'image/png' } })
      .mockResolvedValueOnce({ image: { uint8Array: new Uint8Array([1]), mediaType: 'image/png' } })
    expect((await imagen(img)).model).toBe('gemini-3-pro-image')
  })
})
