import { describe, expect, it, vi, beforeEach } from 'vitest'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ origin: 'https://hub.test' }),
}))
vi.mock('@/lib/cortesia-empire', () => ({
  crearInvitaciones: vi.fn(async (n: number) => Array.from({ length: n }, (_, i) => `codigo-${i}`)),
  revocarInvitacion: vi.fn().mockResolvedValue(true),
}))
vi.mock('@/lib/supabase/server', () => ({ getUser: vi.fn() }))
vi.mock('@/lib/roles', async (orig) => ({
  ...(await orig<typeof import('@/lib/roles')>()),
  currentStaff: vi.fn(),
  setRole: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/credits', () => ({
  setCreditBonus: vi.fn().mockResolvedValue(undefined),
  // lib/admin importa estos dos; sin ellos el mock rompe el import, no el test.
  creditStatus: vi.fn(),
  isCreditKind: vi.fn(),
}))
// Parcial: las escrituras se espían, pero `manualMembershipId` se prueba de verdad.
vi.mock('@/lib/admin', async (orig) => ({
  ...(await orig<typeof import('@/lib/admin')>()),
  otorgarCortesia: vi.fn().mockResolvedValue(undefined),
  // Devuelve si HABÍA cortesía: por defecto sí, que es el camino feliz.
  quitarCortesia: vi.fn().mockResolvedValue(true),
}))

import {
  cambiarRol, otorgarAcceso, revocarAcceso, ajustarCreditos, generarInvitaciones, anularInvitacion,
} from './actions'
import { crearInvitaciones, revocarInvitacion } from '@/lib/cortesia-empire'
import { currentStaff, setRole, isBootstrapAdmin, toRole } from '@/lib/roles'
import { setCreditBonus } from '@/lib/credits'
import { otorgarCortesia, quitarCortesia, manualMembershipId } from '@/lib/admin'

const fd = (campos: Record<string, string>) => {
  const f = new FormData()
  for (const [k, v] of Object.entries(campos)) f.append(k, v)
  return f
}

const escrituras = () => [
  setRole, setCreditBonus, otorgarCortesia, quitarCortesia, crearInvitaciones, revocarInvitacion,
]

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(currentStaff).mockResolvedValue({ id: 'admin-1', email: 'jefe@jrhub.pe', role: 'admin' })
})

/**
 * ⚠️ EL LÍMITE DE SEGURIDAD DE TODO EL PANEL. Un server action es un endpoint
 * público: si el gate de rol desaparece, cualquiera con una sesión puede otorgarse
 * el plan más caro y créditos infinitos. `/api/*` ni siquiera pasa por el middleware
 * (AGENTS.md), así que esto NO está cubierto por ninguna otra capa.
 */
describe('sin rol de admin no se escribe nada', () => {
  beforeEach(() => vi.mocked(currentStaff).mockResolvedValue(null))

  it.each([
    ['rol', () => cambiarRol({}, fd({ userId: 'v', role: 'admin' }))],
    ['acceso', () => otorgarAcceso({}, fd({ userId: 'v', tier: '3' }))],
    ['revocar', () => revocarAcceso({}, fd({ userId: 'v' }))],
    ['créditos', () => ajustarCreditos({}, fd({ userId: 'v', bonus: '999' }))],
    // Generar un link ES regalar Empire: sin rol, ni uno.
    ['invitaciones', () => generarInvitaciones({}, fd({ cantidad: '10' }))],
    ['revocar invitación', () => anularInvitacion({}, fd({ codigo: 'x' }))],
  ])('%s', async (_caso, correr) => {
    expect((await correr()).error).toMatch(/permiso/i)
    for (const escritura of escrituras()) expect(escritura).not.toHaveBeenCalled()
  })
})

it('sin usuario objetivo no se escribe nada', async () => {
  expect((await otorgarAcceso({}, fd({ tier: '3' }))).error).toMatch(/falta el usuario/i)
  expect(otorgarCortesia).not.toHaveBeenCalled()
})

describe('rol', () => {
  // Con un solo admin real, quitarse el rol deja el panel sin dueño y recuperarlo
  // exige tocar la env o la DB a mano.
  it('nadie se quita a sí mismo el rol de admin', async () => {
    const r = await cambiarRol({}, fd({ userId: 'admin-1', role: 'operador' }))
    expect(r.error).toMatch(/ti mismo/i)
    expect(setRole).not.toHaveBeenCalled()
  })

  it('sí puede degradar a otro', async () => {
    expect((await cambiarRol({}, fd({ userId: 'otro', role: 'operador' }))).ok).toBeTruthy()
    expect(setRole).toHaveBeenCalledWith('otro', 'operador')
  })

  it('un rol desconocido cae a operador y nunca a admin', async () => {
    await cambiarRol({}, fd({ userId: 'otro', role: 'superadmin' }))
    expect(setRole).toHaveBeenCalledWith('otro', 'operador')
  })

  it('el admin puede nombrar gestor a otro', async () => {
    expect((await cambiarRol({}, fd({ userId: 'otro', role: 'gestor' }))).ok).toBeTruthy()
    expect(setRole).toHaveBeenCalledWith('otro', 'gestor')
  })

  // Pasar a gestor TAMBIÉN es quitarse el admin: lo bloquea la misma guarda.
  it('el admin no se baja a sí mismo a gestor', async () => {
    expect((await cambiarRol({}, fd({ userId: 'admin-1', role: 'gestor' }))).error).toMatch(/ti mismo/i)
    expect(setRole).not.toHaveBeenCalled()
  })

  it('toRole reconoce los tres roles y nada más', () => {
    expect(toRole('admin')).toBe('admin')
    expect(toRole('gestor')).toBe('gestor')
    expect(toRole('operador')).toBe('operador')
    expect(toRole('Admin')).toBe('operador')
    expect(toRole(null)).toBe('operador')
  })
})

/**
 * ⚠️ El gestor está debajo del admin: entra al panel y hace TODO lo demás, pero no
 * toca roles. Si pudiera, se nombraría admin a sí mismo y la diferencia no existiría.
 * El formulario de rol ni se le pinta, pero el action es un endpoint público: el
 * bloqueo que cuenta es el de acá.
 */
describe('gestor', () => {
  beforeEach(() =>
    vi.mocked(currentStaff).mockResolvedValue({ id: 'gestor-1', email: 'g@jrhub.pe', role: 'gestor' }))

  it.each([
    ['ascenderse a admin', 'gestor-1', 'admin'],
    ['ascender a otro', 'otro', 'admin'],
    ['degradar a un admin', 'admin-1', 'operador'],
    ['nombrar otro gestor', 'otro', 'gestor'],
  ])('no puede %s', async (_caso, userId, role) => {
    expect((await cambiarRol({}, fd({ userId, role }))).error).toMatch(/permiso/i)
    expect(setRole).not.toHaveBeenCalled()
  })

  it('otorga acceso de cortesía', async () => {
    expect((await otorgarAcceso({}, fd({ userId: 'v', tier: '3' }))).ok).toBeTruthy()
    expect(otorgarCortesia).toHaveBeenCalledWith('v', 3, null)
  })

  it('revoca cortesía', async () => {
    expect((await revocarAcceso({}, fd({ userId: 'v' }))).ok).toBeTruthy()
    expect(quitarCortesia).toHaveBeenCalledWith('v')
  })

  it('ajusta créditos', async () => {
    expect((await ajustarCreditos({}, fd({ userId: 'v', bonus: '20' }))).ok).toBeTruthy()
    expect(setCreditBonus).toHaveBeenCalledWith('v', 20)
  })
})

describe('acceso de cortesía', () => {
  // ⚠️ `toTier` normaliza cualquier basura al plan 1. Acá eso sería regalar el plan
  // equivocado en silencio, así que la acción rechaza en vez de normalizar.
  it.each(['0', '4', 'tres', ''])('rechaza el plan %s sin escribir', async (tier) => {
    expect((await otorgarAcceso({}, fd({ userId: 'v', tier }))).error).toMatch(/plan inválido/i)
    expect(otorgarCortesia).not.toHaveBeenCalled()
  })

  it('otorga el plan pedido', async () => {
    expect((await otorgarAcceso({}, fd({ userId: 'v', tier: '3' }))).ok).toBeTruthy()
    expect(otorgarCortesia).toHaveBeenCalledWith('v', 3, null)
  })

  // "Vence el 12" = el 12 todavía entra: fin del día en Lima (UTC-5), no medianoche UTC.
  it('con fecha, vence al terminar ese día en Lima', async () => {
    const r = await otorgarAcceso({}, fd({ userId: 'v', tier: '3', vence: '2099-12-12' }))
    expect(r.ok).toMatch(/hasta el 2099-12-12/)
    expect(otorgarCortesia).toHaveBeenCalledWith('v', 3, '2099-12-13T04:59:59.000Z')
  })

  it.each(['2020-01-01', '2099-02-30', '12/12/2099', '2099-13-01'])(
    'rechaza el vencimiento %s sin escribir', async (vence) => {
      expect((await otorgarAcceso({}, fd({ userId: 'v', tier: '3', vence }))).error).toBeTruthy()
      expect(otorgarCortesia).not.toHaveBeenCalled()
    })

  it('revoca', async () => {
    expect((await revocarAcceso({}, fd({ userId: 'v' }))).ok).toBeTruthy()
    expect(quitarCortesia).toHaveBeenCalledWith('v')
  })

  // Antes esto reportaba "Cortesía retirada" igual: borrar cero filas no es error en
  // PostgREST. El admin creía haber revocado a un grandfathered (o a alguien con
  // membership real de Whop) y el usuario seguía entrando.
  it('no dice que retiró nada cuando no había cortesía', async () => {
    vi.mocked(quitarCortesia).mockResolvedValueOnce(false)
    const r = await revocarAcceso({}, fd({ userId: 'v' }))
    expect(r.ok).toBeFalsy()
    expect(r.error).toMatch(/sigue vigente/)
  })
})

describe('créditos de cortesía', () => {
  it.each(['-1', 'muchos', '99999'])('rechaza %s sin escribir', async (bonus) => {
    expect((await ajustarCreditos({}, fd({ userId: 'v', bonus }))).error).toBeTruthy()
    expect(setCreditBonus).not.toHaveBeenCalled()
  })

  it('0 quita la cortesía en vez de fallar', async () => {
    expect((await ajustarCreditos({}, fd({ userId: 'v', bonus: '0' }))).ok).toMatch(/quitada/i)
    expect(setCreditBonus).toHaveBeenCalledWith('v', 0)
  })
})

/**
 * El id de la cortesía es la PK de `user_entitlements`. Que sea determinista por
 * usuario es lo que hace idempotente el otorgar (upsert) y posible el revocar: con un
 * uuid nuevo cada vez, dos cortesías del mismo usuario quedarían como dos filas vivas.
 */
it('el id de cortesía es determinista y no choca con uno de Whop', () => {
  expect(manualMembershipId('u1')).toBe(manualMembershipId('u1'))
  expect(manualMembershipId('u1')).not.toBe(manualMembershipId('u2'))
  expect(manualMembershipId('u1').startsWith('manual:')).toBe(true)
})

describe('admin de arranque por env', () => {
  // Sin esto nadie puede nombrarse el primer admin: el rol vive en una columna que
  // solo un admin puede escribir.
  it('lee ADMIN_EMAILS sin distinguir mayúsculas ni espacios', () => {
    vi.stubEnv('ADMIN_EMAILS', ' Jefe@JRHub.pe , otro@x.pe ')
    expect(isBootstrapAdmin('jefe@jrhub.pe')).toBe(true)
    expect(isBootstrapAdmin('ajeno@x.pe')).toBe(false)
    expect(isBootstrapAdmin(null)).toBe(false)
    vi.unstubAllEnvs()
  })

  it('sin la env nadie es admin de arranque', () => {
    vi.stubEnv('ADMIN_EMAILS', '')
    expect(isBootstrapAdmin('jefe@jrhub.pe')).toBe(false)
    vi.unstubAllEnvs()
  })
})

describe('invitaciones Empire', () => {
  it('genera N links con el origen del request y anota quién los creó', async () => {
    const r = await generarInvitaciones({}, fd({ cantidad: '3' }))
    expect(crearInvitaciones).toHaveBeenCalledWith(3, 'admin-1')
    expect(r.links).toEqual([
      'https://hub.test/registro/empire?codigo=codigo-0',
      'https://hub.test/registro/empire?codigo=codigo-1',
      'https://hub.test/registro/empire?codigo=codigo-2',
    ])
  })

  it.each(['0', '51', '2.5', 'diez', ''])('rechaza la cantidad %s sin generar', async (cantidad) => {
    expect((await generarInvitaciones({}, fd({ cantidad }))).error).toBeTruthy()
    expect(crearInvitaciones).not.toHaveBeenCalled()
  })

  it('el gestor también genera (ya otorga cortesías)', async () => {
    vi.mocked(currentStaff).mockResolvedValue({ id: 'gestor-1', email: 'g@jrhub.pe', role: 'gestor' })
    expect((await generarInvitaciones({}, fd({ cantidad: '1' }))).links).toHaveLength(1)
  })

  it('no dice que revocó cuando el link ya estaba usado', async () => {
    vi.mocked(revocarInvitacion).mockResolvedValueOnce(false)
    expect((await anularInvitacion({}, fd({ codigo: 'x' }))).error).toMatch(/ya se usó/)
  })
})
