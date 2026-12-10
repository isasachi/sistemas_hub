import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'

/**
 * Doble de Supabase: cada `from(...)` arma una consulta que registra sus llamadas y, al
 * awaitearla, devuelve el siguiente resultado de `respuestas`. Así se ve QUÉ condición
 * lleva el UPDATE de canje, que es donde está la garantía de un solo uso.
 */
type Llamada = [string, ...unknown[]]
const consultas: Llamada[][] = []
let respuestas: { data?: unknown; error?: { message: string } | null }[] = []

function consulta() {
  const llamadas: Llamada[] = []
  consultas.push(llamadas)
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'update', 'insert', 'eq', 'is', 'order', 'limit', 'maybeSingle']) {
    q[m] = (...args: unknown[]) => {
      llamadas.push([m, ...args])
      return q
    }
  }
  q.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) =>
    Promise.resolve(respuestas.shift() ?? { data: null, error: null }).then(ok, ko)
  return q
}

const createUser = vi.fn()
const deleteUser = vi.fn()
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ from: () => consulta(), auth: { admin: { createUser, deleteUser } } }),
}))
vi.mock('./admin', () => ({ otorgarCortesia: vi.fn().mockResolvedValue(undefined) }))

import {
  esCodigoDeEnv, estadoCodigo, reservarCodigo, liberarReserva, confirmarReserva,
  crearInvitaciones, revocarInvitacion, nuevoCodigo, crearCuentaEmpire,
} from './cortesia-empire'
import { otorgarCortesia } from './admin'

const ENV = process.env.EMPIRE_CORTESIA_CODIGOS
const INVITACION = 'AbCdEfGh12345678'

beforeEach(() => {
  vi.clearAllMocks()
  consultas.length = 0
  respuestas = []
  process.env.EMPIRE_CORTESIA_CODIGOS = 'LANZA2026, beta-xyz'
  deleteUser.mockResolvedValue({ error: null })
})
afterEach(() => {
  process.env.EMPIRE_CORTESIA_CODIGOS = ENV
})

describe('esCodigoDeEnv', () => {
  it('acepta cualquiera de los códigos de la env, recortando espacios', () => {
    expect(esCodigoDeEnv('LANZA2026')).toBe(true)
    expect(esCodigoDeEnv('  beta-xyz ')).toBe(true)
  })

  it('rechaza códigos parecidos, vacíos y nulos', () => {
    for (const c of ['lanza2026', 'LANZA202', 'LANZA20266', '', null, undefined]) {
      expect(esCodigoDeEnv(c)).toBe(false)
    }
  })

  // ⚠️ Fail-closed: sin env el código compartido está apagado, no abierto.
  it('sin la env ningún código sirve (tampoco el vacío)', () => {
    delete process.env.EMPIRE_CORTESIA_CODIGOS
    expect(esCodigoDeEnv('LANZA2026')).toBe(false)
    process.env.EMPIRE_CORTESIA_CODIGOS = ' , '
    expect(esCodigoDeEnv('')).toBe(false)
  })
})

describe('reservarCodigo — el canje de un solo uso', () => {
  it('un código de la env no toca la tabla (es reutilizable a propósito)', async () => {
    expect(await reservarCodigo('LANZA2026')).toEqual({ ok: true, reserva: { tipo: 'env' } })
    expect(consultas).toHaveLength(0)
  })

  it('basura en ?codigo= es inválida sin consultar la DB', async () => {
    for (const c of ['', 'corto', 'con espacios aquí', "x'; drop table--", 'a'.repeat(65)]) {
      expect(await reservarCodigo(c)).toEqual({ ok: false, motivo: 'invalida' })
    }
    expect(consultas).toHaveLength(0)
  })

  /**
   * ⚠️ LA GARANTÍA: el canje es UN update condicionado a `usado_at is null` y
   * `revocado_at is null`. Si alguien lo cambia por "leer y después escribir", dos
   * requests simultáneos con el mismo link entrarían los dos.
   */
  it('canjea con un UPDATE condicionado a que no esté usada ni revocada', async () => {
    respuestas = [{ data: [{ codigo: INVITACION }], error: null }]
    expect(await reservarCodigo(INVITACION)).toEqual({ ok: true, reserva: { tipo: 'invitacion', codigo: INVITACION } })
    const [update] = consultas
    expect(update[0][0]).toBe('update')
    expect(update).toContainEqual(['eq', 'codigo', INVITACION])
    expect(update).toContainEqual(['is', 'usado_at', null])
    expect(update).toContainEqual(['is', 'revocado_at', null])
  })

  it('si el UPDATE no tomó la fila y ya estaba usada: "usada"', async () => {
    respuestas = [
      { data: [], error: null },
      { data: { usado_at: '2026-11-28T10:00:00Z', revocado_at: null }, error: null },
    ]
    expect(await reservarCodigo(INVITACION)).toEqual({ ok: false, motivo: 'usada' })
  })

  it('si no existe o fue revocada: "invalida"', async () => {
    respuestas = [{ data: [], error: null }, { data: null, error: null }]
    expect(await reservarCodigo(INVITACION)).toEqual({ ok: false, motivo: 'invalida' })
    respuestas = [{ data: [], error: null }, { data: { usado_at: null, revocado_at: '2026-11-28' }, error: null }]
    expect(await reservarCodigo(INVITACION)).toEqual({ ok: false, motivo: 'invalida' })
  })

  it('un error de DB es inválida (fail-closed)', async () => {
    respuestas = [{ data: null, error: { message: 'caída' } }]
    expect(await reservarCodigo(INVITACION)).toEqual({ ok: false, motivo: 'invalida' })
  })
})

describe('liberar y confirmar', () => {
  // Liberar nunca puede "des-usar" una invitación que ya creó una cuenta.
  it('liberar solo toca una reserva SIN usado_por', async () => {
    await liberarReserva({ tipo: 'invitacion', codigo: INVITACION })
    expect(consultas[0]).toContainEqual(['update', { usado_at: null }])
    expect(consultas[0]).toContainEqual(['is', 'usado_por', null])
  })

  it('confirmar anota quién la usó', async () => {
    await confirmarReserva({ tipo: 'invitacion', codigo: INVITACION }, 'u-9')
    expect(consultas[0]).toContainEqual(['update', { usado_por: 'u-9' }])
  })

  it('con un código de la env no hay nada que liberar ni confirmar', async () => {
    await liberarReserva({ tipo: 'env' })
    await confirmarReserva({ tipo: 'env' }, 'u-9')
    expect(consultas).toHaveLength(0)
  })
})

describe('estadoCodigo', () => {
  it('distingue sin usar, usada e inválida', async () => {
    respuestas = [{ data: { usado_at: null, revocado_at: null }, error: null }]
    expect(await estadoCodigo(INVITACION)).toBe('valida')
    respuestas = [{ data: { usado_at: '2026-11-28', revocado_at: null }, error: null }]
    expect(await estadoCodigo(INVITACION)).toBe('usada')
    respuestas = [{ data: null, error: null }]
    expect(await estadoCodigo(INVITACION)).toBe('invalida')
  })
})

describe('generar y revocar', () => {
  it('nuevoCodigo: 16 caracteres seguros para una URL, distintos cada vez', () => {
    const lote = new Set(Array.from({ length: 200 }, nuevoCodigo))
    expect(lote.size).toBe(200)
    for (const c of lote) expect(c).toMatch(/^[A-Za-z0-9_-]{16}$/)
  })

  it('crearInvitaciones inserta N filas con quién las creó', async () => {
    const codigos = await crearInvitaciones(3, 'admin-1')
    expect(codigos).toHaveLength(3)
    expect(consultas[0]).toContainEqual(['insert', codigos.map((codigo) => ({ codigo, creado_por: 'admin-1' }))])
  })

  it('revocar solo anula una invitación sin usar', async () => {
    respuestas = [{ data: [{ codigo: INVITACION }], error: null }]
    expect(await revocarInvitacion(INVITACION)).toBe(true)
    expect(consultas[0]).toContainEqual(['is', 'usado_at', null])
    respuestas = [{ data: [], error: null }]
    expect(await revocarInvitacion(INVITACION)).toBe(false)
  })
})

describe('crearCuentaEmpire', () => {
  it('crea la cuenta sin contraseña y le otorga Empire sin vencimiento', async () => {
    createUser.mockResolvedValue({ data: { user: { id: 'u-1' } }, error: null })
    expect(await crearCuentaEmpire('a@b.pe')).toEqual({ ok: true, userId: 'u-1' })
    expect(createUser).toHaveBeenCalledWith({ email: 'a@b.pe', email_confirm: true })
    expect(createUser.mock.calls[0][0]).not.toHaveProperty('password')
    expect(otorgarCortesia).toHaveBeenCalledWith('u-1', 3, null)
  })

  // Quien llena el formulario no probó que el correo sea suyo.
  it('a una cuenta que ya existe NO le otorga nada', async () => {
    createUser.mockResolvedValue({
      data: { user: null },
      error: { message: 'A user with this email address has already been registered' },
    })
    expect(await crearCuentaEmpire('a@b.pe')).toEqual({ ok: false, motivo: 'existe' })
    expect(otorgarCortesia).not.toHaveBeenCalled()
  })

  it('si la cortesía falla, borra la cuenta para que el reintento no choque con "ya existe"', async () => {
    createUser.mockResolvedValue({ data: { user: { id: 'u-2' } }, error: null })
    vi.mocked(otorgarCortesia).mockRejectedValueOnce(new Error('db caída'))
    expect(await crearCuentaEmpire('a@b.pe')).toEqual({ ok: false, motivo: 'error' })
    expect(deleteUser).toHaveBeenCalledWith('u-2')
  })
})
