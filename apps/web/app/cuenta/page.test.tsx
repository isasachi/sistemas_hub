import { describe, expect, it, vi, beforeEach } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const redirigidoA: string[] = []

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    redirigidoA.push(url)
    throw new Error(`REDIRECT:${url}`)
  },
}))
vi.mock('@/lib/supabase/server', () => ({ getUser: vi.fn() }))
vi.mock('@/lib/whop', () => ({ getAccess: vi.fn() }))
vi.mock('@/lib/credits', () => ({ creditStatus: vi.fn() }))
vi.mock('@/lib/user-settings', () => ({
  getProfile: vi.fn(),
  getKieKey: vi.fn().mockResolvedValue(null),
  maskKey: (k: string | null) => (k ? '••••1234' : null),
}))
// Los formularios son client components con `useActionState`: se stubean para que
// el test mida la lógica de la PÁGINA (qué bloques salen y con qué datos), que es
// lo que decide si un usuario puede o no llegar a sus datos.
vi.mock('@/lib/roles', () => ({ panelRole: vi.fn().mockResolvedValue(null) }))
// El armazón del hub es un client component con su propio contexto (menú, ficha, trabajos): se
// stubea dejando una marca, porque lo que se mide acá es CUÁNDO la página lo usa.
vi.mock('@/components/shell/AppShell', () => ({
  AppShell: ({ children, plan }: { children: React.ReactNode; plan: { nombre: string } }) => (
    <div data-t="armazon" data-plan={plan.nombre}>{children}</div>
  ),
}))
vi.mock('./Formularios', () => ({
  PerfilForm: () => <div data-t="perfil" />,
  AvatarForm: () => <div data-t="avatar" />,
  KieKeyForm: () => <div data-t="kie" />,
  CancelarForm: ({ plan }: { plan: string }) => <div data-t="cancelar">{plan}</div>,
}))

import CuentaPage from './page'
import { getUser } from '@/lib/supabase/server'
import { getAccess } from '@/lib/whop'
import { creditStatus } from '@/lib/credits'
import { getProfile } from '@/lib/user-settings'

const PERFIL_VACIO = { fullName: null, phone: null, avatarUrl: null }

async function render(): Promise<string> {
  try {
    return renderToStaticMarkup(await CuentaPage())
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (msg.startsWith('REDIRECT:')) return msg
    throw e
  }
}

beforeEach(() => {
  redirigidoA.length = 0
  vi.clearAllMocks()
  vi.mocked(getUser).mockResolvedValue({ id: 'u1', email: 'u@jrhub.pe' } as never)
  vi.mocked(getProfile).mockResolvedValue(PERFIL_VACIO)
  vi.mocked(getAccess).mockResolvedValue({
    tier: 2, status: 'active', renewalPeriodEnd: '2026-09-20T15:00:00Z', grandfathered: false, bajaA: null, cancelable: true,
  })
  vi.mocked(creditStatus).mockResolvedValue({
    tier: 2, limite: 100, usados: 40, restantes: 60, desde: '2026-08-20',
  })
})

describe('/cuenta', () => {
  it('sin sesión manda a login', async () => {
    vi.mocked(getUser).mockResolvedValue(null as never)
    expect(await render()).toBe('REDIRECT:/login')
  })

  it('muestra plan, estado, renovación y créditos', async () => {
    const html = await render()
    expect(html).toContain('Legacy Scale')
    expect(html).toContain('Activa')
    expect(html).toContain('20 de setiembre de 2026')  // es-PE dice "setiembre"
    expect(html).toContain('60')       // créditos restantes
    expect(html).toContain('de 100')
    // El período arranca en un día de calendario: no puede correrse al 19.
    expect(html).toContain('20 de agosto de 2026')
  })

  it('trae los formularios de perfil, avatar y key', async () => {
    const html = await render()
    for (const t of ['perfil', 'avatar', 'kie']) expect(html).toContain(`data-t="${t}"`)
  })

  // Los pagos los hace Whop como merchant-of-record: el hub no pide datos fiscales.
  it('no pide datos de facturación', async () => {
    const html = await render()
    expect(html).not.toMatch(/facturaci[óo]n/i)
    expect(html).not.toMatch(/RUC/)
  })

  // El cambio de plan tiene que poder hacerse ACÁ, no solo desde el paywall.
  it('ofrece cambiar a los otros dos planes, con su checkout', async () => {
    const html = await render()   // el usuario está en el plan 2
    expect(html).toContain('/api/whop/checkout?plan=1')
    expect(html).toContain('/api/whop/checkout?plan=3')
    expect(html).not.toContain('/api/whop/checkout?plan=2')
    expect(html).toContain('Subir')
    expect(html).toContain('Bajar')
  })

  // Ya no se le pide al usuario que cancele nada: lo hace el webhook.
  it('no le pide al usuario que cancele el plan anterior', async () => {
    expect(await render()).not.toMatch(/cancelar\s+la anterior/i)
  })

  // ⚠️ Con una baja en curso conviven dos memberships y `getAccess` devuelve el tier
  // MÁS ALTO — correcto para servir, pero sin esta línea el usuario ve el plan viejo
  // y parece que su compra no se aplicó.
  it('con una baja en curso dice a qué plan pasa y hasta cuándo conserva el actual', async () => {
    vi.mocked(getAccess).mockResolvedValue({
      tier: 3, status: 'active', renewalPeriodEnd: '2026-09-20T15:00:00Z',
      grandfathered: false, bajaA: 1, cancelable: false,
    })
    const html = await render()
    expect(html).toContain('Legacy Start')          // a dónde va
    expect(html).toContain('Legacy Empire')         // qué conserva mientras tanto
    expect(html).toContain('20 de setiembre de 2026')
    expect(html).toMatch(/no tienes que cancelar nada/i)
  })

  it('sin baja en curso no inventa ningún aviso de cambio', async () => {
    expect(await render()).not.toMatch(/Cambiaste a/i)
  })

  // ⚠️ LA RAZÓN POR LA QUE ESTA PÁGINA VIVE FUERA DEL GRUPO `(app)`. Ese layout
  // rebota a /suscripcion a quien no tenga suscripción activa, y `past_due` (una
  // tarjeta rechazada) pasa todos los meses. Si /cuenta estuviera adentro, el
  // usuario no podría entrar a corregir justamente sus datos de facturación.
  it('sin plan activo NO redirige: muestra los datos y ofrece ver planes', async () => {
    vi.mocked(getAccess).mockResolvedValue(null)
    const html = await render()

    expect(redirigidoA).toHaveLength(0)
    expect(html).toContain('No tienes un plan activo')
    expect(html).toContain('/suscripcion')
    // Lo suyo sigue accesible: es el motivo de entrar.
    expect(html).toContain('data-t="perfil"')
    expect(html).toContain('data-t="kie"')
    // Y sin plan no hay checkout de cambio: primero tiene que tener uno.
    expect(html).not.toContain('/api/whop/checkout')
  })

  // "Volver al panel" rebotaría al paywall: el layout de `(app)` lo manda ahí.
  it('sin plan, el enlace de salida apunta a los planes y no al panel', async () => {
    vi.mocked(getAccess).mockResolvedValue(null)
    const html = await render()
    expect(html).toContain('Ver planes')
    expect(html).not.toContain('href="/dashboard"')
  })

  it('con plan, se ve dentro del armazón del hub y sin la barra de salida', async () => {
    const html = await render()
    expect(html).toContain('data-t="armazon"')
    expect(html).toContain('data-plan="Legacy Scale"')
    expect(html).not.toContain('Ver planes')
  })

  it('sin plan, NO usa el armazón (su layout lo mandaría al paywall)', async () => {
    vi.mocked(getAccess).mockResolvedValue(null)
    expect(await render()).not.toContain('data-t="armazon"')
  })

  it('dice en qué herramienta se usaron los créditos', async () => {
    vi.mocked(creditStatus).mockResolvedValue({
      tier: 2, limite: 100, usados: 40, restantes: 60, desde: '2026-08-20', porHerramienta: { anuncios: 24, branding: 11, landing: 5 },
    })
    const html = await render()
    expect(html).toContain('En qué los usaste')
    for (const n of ['>24<', '>11<', '>5<']) expect(html).toContain(n)
  })

  it('sin plan activo no inventa un contador de créditos', async () => {
    vi.mocked(getAccess).mockResolvedValue(null)
    const html = await render()
    expect(vi.mocked(creditStatus)).not.toHaveBeenCalled()
    expect(html).not.toContain('Te quedan')
  })

  it('a un grandfathered no le ofrece cambiar de plan ni le habla de cobros', async () => {
    vi.mocked(getAccess).mockResolvedValue({
      tier: 3, status: null, renewalPeriodEnd: null, grandfathered: true, bajaA: null, cancelable: false,
    })
    const html = await render()
    expect(html).toContain('Acceso de por vida')
    expect(html).not.toContain('Cambiar de plan')
    expect(html).not.toContain('/api/whop/checkout')
  })

  it('con la suscripción cancelada dice cuándo TERMINA, no cuándo se renueva', async () => {
    vi.mocked(getAccess).mockResolvedValue({
      tier: 1, status: 'canceling', renewalPeriodEnd: '2026-09-20T00:00:00Z', grandfathered: false, bajaA: null, cancelable: false,
    })
    const html = await render()
    expect(html).toContain('Termina el')
    expect(html).not.toContain('Se renueva el')
  })

  // Un estado que Whop agregue mañana no puede pintar el string crudo en la cara
  // del usuario.
  it('un estado desconocido no se imprime crudo', async () => {
    vi.mocked(getAccess).mockResolvedValue({
      tier: 1, status: 'estado_nuevo_de_whop', renewalPeriodEnd: null, grandfathered: false, bajaA: null, cancelable: false,
    })
    const html = await render()
    expect(html).not.toContain('estado_nuevo_de_whop')
    expect(html).toContain('Sin información')
  })

  describe('cancelar suscripción', () => {
    it('se ofrece con una suscripción activa', async () => {
      expect(await render()).toContain('data-t="cancelar"')
    })

    it('no se ofrece si no queda nada que Whop cobre (cancelándose o solo cortesía)', async () => {
      vi.mocked(getAccess).mockResolvedValue({
        tier: 2, status: 'canceling', renewalPeriodEnd: '2026-09-20T00:00:00Z', grandfathered: false, bajaA: null, cancelable: false,
      })
      expect(await render()).not.toContain('data-t="cancelar"')
    })

    // En una bajada la fila que manda (el plan alto) queda `canceling`, pero la del
    // plan nuevo se va a renovar: todavía hay algo que cancelar, y es ESE plan.
    it('en plena bajada se ofrece, y nombra el plan nuevo', async () => {
      vi.mocked(getAccess).mockResolvedValue({
        tier: 3, status: 'canceling', renewalPeriodEnd: '2026-09-20T00:00:00Z', grandfathered: false, bajaA: 1, cancelable: true,
      })
      expect(await render()).toMatch(/data-t="cancelar">Legacy Start</)
    })

    // La fila que manda ya está `canceling`: "Termina el…" debajo de "después pasas
    // al plan nuevo" se leía como que se le terminaba todo.
    it('en plena bajada no dice "Termina el"', async () => {
      vi.mocked(getAccess).mockResolvedValue({
        tier: 3, status: 'canceling', renewalPeriodEnd: '2026-09-20T00:00:00Z', grandfathered: false, bajaA: 1, cancelable: true,
      })
      const html = await render()
      expect(html).toMatch(/pasas al plan nuevo/)
      expect(html).not.toMatch(/Termina el/)
    })

    it('no se ofrece a un grandfathered ni sin plan', async () => {
      vi.mocked(getAccess).mockResolvedValue({
        tier: 3, status: null, renewalPeriodEnd: null, grandfathered: true, bajaA: null, cancelable: false,
      })
      expect(await render()).not.toContain('data-t="cancelar"')
      vi.mocked(getAccess).mockResolvedValue(null)
      expect(await render()).not.toContain('data-t="cancelar"')
    })
  })
})
