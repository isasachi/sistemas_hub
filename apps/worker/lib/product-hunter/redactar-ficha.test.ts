import { describe, expect, it, vi } from 'vitest'
import { limpiarNombre, nombreVerificado, redactarFicha, verificarRedaccion, type EntradaRedaccion } from './redactar-ficha'

const entrada = (nombre: string, texto = '', url = 'https://x.com/products/x'): EntradaRedaccion => ({
  tienda: { fuente: 'shopify', nombre, texto, imagenes: [] },
  url,
  nicho: 'dolor de espalda',
  anuncio: { nombre: null, titulo: null, cuerpo: null },
})

describe('nombre de la tienda limpio', () => {
  it('saca la tienda, emojis, símbolos y promociones', () => {
    expect(limpiarNombre('Olla Freidora Multiusos ChefPro™ | Royal Haus')).toBe('Olla Freidora Multiusos ChefPro')
    expect(limpiarNombre('✨ Combo masajeador muscular 🎁 ENVÍO GRATIS')).toBe('Combo masajeador muscular')
    expect(limpiarNombre('Cápsulas "Potencia Masculina"')).toBe('Cápsulas Potencia Masculina')
  })

  it('corta en una palabra si es muy largo', () => {
    const n = limpiarNombre('Plantilla talón alivia el dolor protege tus pies y camina con total comodidad todo el día')
    expect(n.length).toBeLessThanOrEqual(60)
    expect(n.endsWith(' ')).toBe(false)
  })
})

describe('el nombre del modelo se verifica contra lo leído', () => {
  it('acepta un nombre que sale de la tienda', () => {
    const e = entrada('VELOUR: El secreto para una piel suave. Reduce el vello', 'Sérum que reduce el vello corporal')
    expect(nombreVerificado('Sérum reductor de vello', e)).toBe('Sérum reductor de vello')
  })

  it('el slug de la URL cuenta como fuente', () => {
    const e = entrada('Restify', '', 'https://www.nitjus.com/products/almohada-cervical-restify')
    expect(nombreVerificado('Almohada cervical', e)).toBe('Almohada cervical')
  })

  it('un nombre inventado cae al de la tienda limpio', () => {
    const e = entrada('Mopa giratoria 360 | Aquien', 'Limpia pisos sin agacharte')
    expect(nombreVerificado('Aspiradora robot inteligente', e)).toBe('Mopa giratoria 360')
  })
})

it('los largos quedan dentro del schema de la ficha', () => {
  const e = entrada('Faja reductora', 'faja reductora cintura')
  const r = verificarRedaccion(
    { nombre: 'Faja reductora', problema: 'x'.repeat(500), beneficios: ['a', 'a', 'b', 'c', 'd', 'e', 'f'], publico: 'y'.repeat(400) },
    e,
  )
  expect(r.problema.length).toBe(400)
  expect(r.publico.length).toBe(300)
  expect(r.beneficios).toEqual(['a', 'b', 'c', 'd', 'e'])
})

describe('redactarFicha por OpenAI', () => {
  const e = entrada('Faja reductora', 'faja reductora cintura')

  it('pide gpt-5.6-luna con el schema estricto y devuelve lo que respondió', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test')
    const respuesta = { nombre: 'Faja reductora', problema: 'p', beneficios: ['b'], publico: 'x' }
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(respuesta) } }] }), { status: 200 }),
    )
    expect(await redactarFicha(e)).toEqual(respuesta)
    const body = JSON.parse(String(f.mock.calls[0][1]?.body))
    expect(body.model).toBe('gpt-5.6-luna')
    expect(body.response_format.json_schema.strict).toBe(true)
    expect(body.response_format.json_schema.schema.required).toEqual(['nombre', 'problema', 'beneficios', 'publico'])
    expect(f.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal)
    f.mockRestore()
    vi.unstubAllEnvs()
  })

  it('el error viene del cuerpo y lleva el status', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test')
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: 'insufficient_quota' } }), { status: 429 }),
    )
    await expect(redactarFicha(e)).rejects.toThrow('openai 429: insufficient_quota')
    f.mockRestore()
    vi.unstubAllEnvs()
  })
})
