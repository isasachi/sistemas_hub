import { describe, expect, it, vi, beforeEach } from 'vitest'

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ origin: 'https://hub.test' }),
}))
vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => {
    throw new Error('NEXT_REDIRECT')
  }),
}))
vi.mock('@/lib/supabase/server', () => ({ getUser: vi.fn() }))
vi.mock('@/lib/admin', () => ({ otorgarCortesia: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/enlace-acceso', async (orig) => ({
  ...(await orig<typeof import('@/lib/enlace-acceso')>()),
  enviarEnlaceAcceso: vi.fn().mockResolvedValue({ ok: true }),
}))
const RESERVA = { tipo: 'invitacion', codigo: 'AbCdEfGh12345678' } as const
vi.mock('@/lib/cortesia-empire', async (orig) => ({
  ...(await orig<typeof import('@/lib/cortesia-empire')>()),
  crearCuentaEmpire: vi.fn(),
  reservarCodigo: vi.fn(),
  confirmarReserva: vi.fn().mockResolvedValue(undefined),
  liberarReserva: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('./recien-creada', () => ({ marcarRecienCreada: vi.fn().mockResolvedValue(undefined) }))

import { registrarEmpire, activarEmpire } from './actions'
import { marcarRecienCreada } from './recien-creada'
import { getUser } from '@/lib/supabase/server'
import { otorgarCortesia } from '@/lib/admin'
import { enviarEnlaceAcceso } from '@/lib/enlace-acceso'
import { crearCuentaEmpire, reservarCodigo, confirmarReserva, liberarReserva } from '@/lib/cortesia-empire'

const fd = (campos: Record<string, string>) => {
  const f = new FormData()
  for (const [k, v] of Object.entries(campos)) f.append(k, v)
  return f
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(reservarCodigo).mockResolvedValue({ ok: true, reserva: RESERVA })
  vi.mocked(crearCuentaEmpire).mockResolvedValue({ ok: true, userId: 'nuevo-1' })
  vi.mocked(getUser).mockResolvedValue({ id: 'sesion-1', email: 'a@b.pe' } as never)
})

/**
 * ⚠️ EL LÍMITE DE SEGURIDAD: un server action es un endpoint público. Si el código no se
 * puede canjear (inválido o ya usado) no se crea cuenta, no se otorga plan y no se manda
 * correo — aunque la llamada no haya pasado por la página.
 */
describe('sin canje no se escribe nada', () => {
  it.each([
    ['registrar', () => registrarEmpire({}, fd({ codigo: 'X', email: 'a@b.pe' }))],
    ['activar', () => activarEmpire({}, fd({ codigo: 'X' }))],
  ])('%s', async (_caso, correr) => {
    for (const motivo of ['invalida', 'usada'] as const) {
      vi.mocked(reservarCodigo).mockResolvedValueOnce({ ok: false, motivo })
      const r = await correr()
      expect(r.error).toMatch(motivo === 'usada' ? /ya fue usada/ : /no es válido/)
    }
    expect(crearCuentaEmpire).not.toHaveBeenCalled()
    expect(otorgarCortesia).not.toHaveBeenCalled()
    expect(enviarEnlaceAcceso).not.toHaveBeenCalled()
    // Sin canje tampoco hay marca: si no, ESTE navegador vería "revisa tu correo" sobre
    // un link que nunca usó.
    expect(marcarRecienCreada).not.toHaveBeenCalled()
  })
})

describe('registrarEmpire', () => {
  it('canjea, crea la cuenta, anota quién usó el link y manda el enlace', async () => {
    const r = await registrarEmpire({}, fd({ codigo: 'AbCdEfGh12345678', email: '  Ana@B.pe ' }))
    expect(r).toEqual({ enviado: 'ana@b.pe' })
    expect(crearCuentaEmpire).toHaveBeenCalledWith('ana@b.pe')
    expect(confirmarReserva).toHaveBeenCalledWith(RESERVA, 'nuevo-1')
    expect(liberarReserva).not.toHaveBeenCalled()
    expect(enviarEnlaceAcceso).toHaveBeenCalledWith('ana@b.pe', 'https://hub.test', '/dashboard')
    // La página se refresca sola al terminar: la marca evita que le pinte "ya usada".
    expect(marcarRecienCreada).toHaveBeenCalledWith('AbCdEfGh12345678', { email: 'ana@b.pe', correoEnviado: true })
  })

  it('un email inválido no gasta el link', async () => {
    expect((await registrarEmpire({}, fd({ codigo: 'X', email: 'no-es-email' }))).error).toBeTruthy()
    expect(reservarCodigo).not.toHaveBeenCalled()
  })

  // El invitado tiene que poder iniciar sesión y volver al MISMO link a activarlo.
  it('si el correo ya tiene cuenta, devuelve el link sin gastarlo', async () => {
    vi.mocked(crearCuentaEmpire).mockResolvedValueOnce({ ok: false, motivo: 'existe' })
    expect(await registrarEmpire({}, fd({ codigo: 'X', email: 'a@b.pe' }))).toEqual({ existe: true })
    expect(liberarReserva).toHaveBeenCalledWith(RESERVA)
    expect(confirmarReserva).not.toHaveBeenCalled()
    expect(enviarEnlaceAcceso).not.toHaveBeenCalled()
    expect(marcarRecienCreada).not.toHaveBeenCalled()
  })

  it('si la cuenta no se pudo crear, devuelve el link para reintentar', async () => {
    vi.mocked(crearCuentaEmpire).mockResolvedValueOnce({ ok: false, motivo: 'error' })
    expect((await registrarEmpire({}, fd({ codigo: 'X', email: 'a@b.pe' }))).error).toMatch(/no pudimos crear/i)
    expect(liberarReserva).toHaveBeenCalledWith(RESERVA)
  })

  // La cuenta y el plan ya existen: el usuario no tiene que volver a registrarse.
  it('si el correo falla, avisa que la cuenta SÍ quedó creada y el link queda gastado', async () => {
    vi.mocked(enviarEnlaceAcceso).mockResolvedValueOnce({ ok: false, motivo: 'limite' })
    const r = await registrarEmpire({}, fd({ codigo: 'X', email: 'a@b.pe' }))
    expect(r).toEqual({ sinCorreo: 'a@b.pe' })
    expect(confirmarReserva).toHaveBeenCalled()
    expect(liberarReserva).not.toHaveBeenCalled()
    expect(marcarRecienCreada).toHaveBeenCalledWith('X', { email: 'a@b.pe', correoEnviado: false })
  })
})

describe('activarEmpire', () => {
  // La identidad sale de la sesión: un userId en el formulario se ignora.
  it('otorga Empire a la cuenta de la SESIÓN, nunca a un id del formulario', async () => {
    await expect(activarEmpire({}, fd({ codigo: 'X', userId: 'victima' }))).rejects.toThrow('NEXT_REDIRECT')
    expect(otorgarCortesia).toHaveBeenCalledWith('sesion-1', 3, null)
    expect(otorgarCortesia).toHaveBeenCalledTimes(1)
    expect(confirmarReserva).toHaveBeenCalledWith(RESERVA, 'sesion-1')
  })

  // Sin sesión no se toca el link: no se puede gastar uno para nadie.
  it('sin sesión no canjea ni otorga nada', async () => {
    vi.mocked(getUser).mockResolvedValue(null)
    expect((await activarEmpire({}, fd({ codigo: 'X' }))).error).toMatch(/inicia sesión/i)
    expect(reservarCodigo).not.toHaveBeenCalled()
    expect(otorgarCortesia).not.toHaveBeenCalled()
  })

  it('si la cortesía falla, devuelve el link', async () => {
    vi.mocked(otorgarCortesia).mockRejectedValueOnce(new Error('db'))
    expect((await activarEmpire({}, fd({ codigo: 'X' }))).error).toMatch(/no pudimos activar/i)
    expect(liberarReserva).toHaveBeenCalledWith(RESERVA)
  })
})
