import { afterEach, describe, expect, it, vi } from 'vitest'
import { httpCredits } from './credits'

afterEach(() => vi.unstubAllGlobals())
const responde = (body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })))

describe('httpCredits', () => {
  it('devuelve el saldo y el tope que calcula el servidor (plan + bono)', async () => {
    responde({ restantes: 87, limite: 110 })
    expect(await httpCredits.get()).toEqual({ restantes: 87, limite: 110 })
  })

  it('sin sesión la ruta responde {}: se lanza, no se inventa un cero', async () => {
    responde({})
    await expect(httpCredits.get()).rejects.toThrow()
  })
})
