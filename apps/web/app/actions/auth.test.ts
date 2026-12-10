import { describe, expect, it, vi, beforeEach } from 'vitest'

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ origin: 'https://hub.test' }),
}))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))
vi.mock('@/lib/enlace-acceso', async (orig) => ({
  ...(await orig<typeof import('@/lib/enlace-acceso')>()),
  enviarEnlaceAcceso: vi.fn(),
  enviarRecuperacion: vi.fn(),
}))

import { sendLoginLink, requestPasswordReset, updatePassword } from './auth'
import { enviarEnlaceAcceso, enviarRecuperacion } from '@/lib/enlace-acceso'
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'

const fd = (campos: Record<string, string>) => {
  const f = new FormData()
  for (const [k, v] of Object.entries(campos)) f.append(k, v)
  return f
}

beforeEach(() => vi.clearAllMocks())

describe('sendLoginLink', () => {
  // ⚠️ El botón no puede servir para preguntar qué correos están registrados.
  it('responde LO MISMO haya cuenta o no', async () => {
    vi.mocked(enviarEnlaceAcceso).mockResolvedValueOnce({ ok: true })
    const conCuenta = await sendLoginLink({}, fd({ email: 'a@b.pe' }))
    vi.mocked(enviarEnlaceAcceso).mockResolvedValueOnce({ ok: false, motivo: 'sin-cuenta' })
    const sinCuenta = await sendLoginLink({}, fd({ email: 'a@b.pe' }))
    expect(sinCuenta).toEqual(conCuenta)
    expect(conCuenta.notice).toBeTruthy()
  })

  it('conserva el `next` interno y descarta uno externo', async () => {
    vi.mocked(enviarEnlaceAcceso).mockResolvedValue({ ok: true })
    await sendLoginLink({}, fd({ email: 'a@b.pe', next: '/registro/empire?codigo=X' }))
    expect(enviarEnlaceAcceso).toHaveBeenLastCalledWith('a@b.pe', 'https://hub.test', '/registro/empire?codigo=X')
    await sendLoginLink({}, fd({ email: 'a@b.pe', next: '//evil.com' }))
    expect(enviarEnlaceAcceso).toHaveBeenLastCalledWith('a@b.pe', 'https://hub.test', '/dashboard')
  })

  it('un email inválido no manda nada', async () => {
    expect((await sendLoginLink({}, fd({ email: 'x' }))).fieldErrors?.email).toBeTruthy()
    expect(enviarEnlaceAcceso).not.toHaveBeenCalled()
  })
})

describe('requestPasswordReset', () => {
  it('manda el correo con el origen del request y responde con un aviso neutro', async () => {
    vi.mocked(enviarRecuperacion).mockResolvedValueOnce({ ok: true })
    const r = await requestPasswordReset({}, fd({ email: '  Ana@B.pe ' }))
    expect(enviarRecuperacion).toHaveBeenCalledWith('ana@b.pe', 'https://hub.test')
    // "Si tiene una cuenta…": no revela si el correo está registrado.
    expect(r.notice).toMatch(/^Si ana@b\.pe tiene una cuenta/)
  })

  it('un email inválido no manda nada', async () => {
    expect((await requestPasswordReset({}, fd({ email: 'x' }))).fieldErrors?.email).toBeTruthy()
    expect(enviarRecuperacion).not.toHaveBeenCalled()
  })

  it('el límite de correos se explica', async () => {
    vi.mocked(enviarRecuperacion).mockResolvedValueOnce({ ok: false, motivo: 'limite' })
    expect((await requestPasswordReset({}, fd({ email: 'a@b.pe' }))).error).toMatch(/espera unos minutos/i)
  })
})

describe('updatePassword', () => {
  const updateUser = vi.fn()
  const getUser = vi.fn()
  beforeEach(() => {
    updateUser.mockResolvedValue({ error: null })
    getUser.mockResolvedValue({ data: { user: { id: 'u-1', email: 'a@b.pe' } } })
    vi.mocked(createClient).mockResolvedValue({ auth: { getUser, updateUser } } as never)
  })

  it('guarda la contraseña de la cuenta CON SESIÓN y manda al panel', async () => {
    await updatePassword({}, fd({ password: 'nueva-segura', confirm: 'nueva-segura' }))
    expect(updateUser).toHaveBeenCalledWith({ password: 'nueva-segura' })
    expect(redirect).toHaveBeenCalledWith('/dashboard')
  })

  it.each([
    ['corta', { password: 'corta', confirm: 'corta' }, 'password'],
    ['distintas', { password: 'nueva-segura', confirm: 'otra-segura' }, 'confirm'],
  ] as const)('rechaza contraseñas %s sin tocar la cuenta', async (_caso, campos, campo) => {
    expect((await updatePassword({}, fd(campos))).fieldErrors?.[campo]).toBeTruthy()
    expect(updateUser).not.toHaveBeenCalled()
  })

  // Sin sesión (enlace vencido o nunca abierto) no hay a quién cambiarle nada.
  it('sin sesión no cambia nada', async () => {
    getUser.mockResolvedValueOnce({ data: { user: null } })
    const r = await updatePassword({}, fd({ password: 'nueva-segura', confirm: 'nueva-segura' }))
    expect(r.error).toMatch(/venció/)
    expect(updateUser).not.toHaveBeenCalled()
  })

  it('traduce "misma contraseña" al español', async () => {
    updateUser.mockResolvedValueOnce({
      error: { message: 'New password should be different from the old password.' },
    })
    const r = await updatePassword({}, fd({ password: 'nueva-segura', confirm: 'nueva-segura' }))
    expect(r.error).toMatch(/distinta de la anterior/)
    expect(redirect).not.toHaveBeenCalled()
  })
})
