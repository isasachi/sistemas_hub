import { describe, expect, it, vi } from 'vitest'

vi.mock('next/headers', () => ({ cookies: vi.fn() }))

import { leerMarca } from './recien-creada'

const marca = (m: Record<string, unknown>) => encodeURIComponent(JSON.stringify(m))

describe('leerMarca', () => {
  it('devuelve la marca solo si es de ESTE link', () => {
    const v = marca({ codigo: 'AAA', email: 'a@b.pe', correoEnviado: true })
    expect(leerMarca(v, 'AAA')).toEqual({ email: 'a@b.pe', correoEnviado: true })
    expect(leerMarca(v, ' AAA ')).toEqual({ email: 'a@b.pe', correoEnviado: true })
    // Haber usado OTRO link no convierte a éste en "recién creado".
    expect(leerMarca(v, 'BBB')).toBeNull()
  })

  it('conserva que el correo no salió', () => {
    expect(leerMarca(marca({ codigo: 'AAA', email: 'a@b.pe', correoEnviado: false }), 'AAA')).toEqual({
      email: 'a@b.pe',
      correoEnviado: false,
    })
  })

  it('una cookie ausente o rota no rompe la página', () => {
    expect(leerMarca(undefined, 'AAA')).toBeNull()
    expect(leerMarca('%E0%A4%A', 'AAA')).toBeNull()
    expect(leerMarca('no-es-json', 'AAA')).toBeNull()
    expect(leerMarca(marca({ codigo: 'AAA' }), 'AAA')).toBeNull()
  })
})
