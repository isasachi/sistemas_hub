import { describe, expect, it, vi, beforeEach } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

/**
 * ⚠️ EL BUG QUE ESTO FIJA (2026-11-28): al terminar el registro la página se refresca
 * sola desde el servidor, y con la invitación ya gastada le pintaba "Invitación ya
 * usada" al propio invitado, encima del "Te enviamos un correo". "Ya usada" es solo para
 * quien llega DESPUÉS con el mismo link.
 */
vi.mock('@/lib/supabase/server', () => ({ getUser: vi.fn() }))
vi.mock('@/lib/whop', () => ({ getAccess: vi.fn() }))
vi.mock('@/lib/cortesia-empire', () => ({ estadoCodigo: vi.fn() }))
vi.mock('./recien-creada', () => ({ leerRecienCreada: vi.fn() }))
vi.mock('./actions', () => ({ registrarEmpire: vi.fn(), activarEmpire: vi.fn() }))

import RegistroEmpirePage from './page'
import { getUser } from '@/lib/supabase/server'
import { getAccess } from '@/lib/whop'
import { estadoCodigo } from '@/lib/cortesia-empire'
import { leerRecienCreada } from './recien-creada'

const render = async (codigo = 'AbCdEfGh12345678') =>
  renderToStaticMarkup(await RegistroEmpirePage({ searchParams: Promise.resolve({ codigo }) }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getUser).mockResolvedValue(null)
  vi.mocked(getAccess).mockResolvedValue(null)
  vi.mocked(leerRecienCreada).mockResolvedValue(null)
})

describe('/registro/empire', () => {
  it('link sin usar: el formulario de registro', async () => {
    vi.mocked(estadoCodigo).mockResolvedValue('valida')
    expect(await render()).toContain('Crear mi cuenta')
  })

  it('quien ACABA de usar el link ve "te enviamos un correo", no "ya usada"', async () => {
    vi.mocked(estadoCodigo).mockResolvedValue('usada')
    vi.mocked(leerRecienCreada).mockResolvedValue({ email: 'ana@b.pe', correoEnviado: true })
    const html = await render()
    expect(html).toContain('Te enviamos un enlace a')
    expect(html).toContain('ana@b.pe')
    expect(html).not.toContain('ya usada')
  })

  it('si el correo no salió, se lo dice sin llamarlo "ya usada"', async () => {
    vi.mocked(estadoCodigo).mockResolvedValue('usada')
    vi.mocked(leerRecienCreada).mockResolvedValue({ email: 'ana@b.pe', correoEnviado: false })
    const html = await render()
    expect(html).toContain('no pudimos enviarte el correo')
    expect(html).not.toContain('ya usada')
  })

  it('cualquier otro que llegue con el link usado ve "ya usada"', async () => {
    vi.mocked(estadoCodigo).mockResolvedValue('usada')
    const html = await render()
    expect(html).toContain('Invitación ya usada')
    expect(html).not.toContain('Te enviamos')
  })

  it('un link inválido nunca muestra la confirmación, aunque haya marca', async () => {
    vi.mocked(estadoCodigo).mockResolvedValue('invalida')
    vi.mocked(leerRecienCreada).mockResolvedValue({ email: 'ana@b.pe', correoEnviado: true })
    expect(await render()).toContain('Invitación no válida')
  })
})
