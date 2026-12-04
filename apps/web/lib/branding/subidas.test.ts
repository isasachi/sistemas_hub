import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { esSubidaDe, esTipoSubida } from './subidas'

describe('esSubidaDe', () => {
  const previo = process.env.SUPABASE_URL
  beforeEach(() => {
    process.env.SUPABASE_URL = 'https://proyecto.supabase.co'
  })
  afterEach(() => {
    process.env.SUPABASE_URL = previo
  })

  const de = (carpeta: string) => `https://proyecto.supabase.co/storage/v1/object/public/ad-uploads/${carpeta}/abc.png?v=1`

  it('solo acepta imágenes subidas por ESE usuario a su carpeta de Branding', () => {
    expect(esSubidaDe(de('branding-subidas/u1'), 'u1')).toBe(true)
    // El de otro usuario, una foto de la ficha o una URL externa: el servidor no la baja.
    expect(esSubidaDe(de('branding-subidas/u2'), 'u1')).toBe(false)
    expect(esSubidaDe(de('fichas/u1'), 'u1')).toBe(false)
    expect(esSubidaDe('https://otro.com/storage/v1/object/public/ad-uploads/branding-subidas/u1/a.png', 'u1')).toBe(false)
    expect(esSubidaDe('http://proyecto.supabase.co/storage/v1/object/public/ad-uploads/branding-subidas/u1/a.png', 'u1')).toBe(false)
    expect(esSubidaDe('no es una url', 'u1')).toBe(false)
  })

  it('JPG, PNG o WebP', () => {
    expect(esTipoSubida('image/png')).toBe(true)
    expect(esTipoSubida('image/gif')).toBe(false)
  })
})
