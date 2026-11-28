'use server'

/**
 * Registro free a Legacy Empire de cortesía (ver lib/cortesia-empire.ts).
 *
 * ⚠️ SERVER ACTIONS Y NO UNA RUTA DE `/api/*`, por la misma regla que el panel admin:
 * `/api/*` no pasa por ningún gate, y un endpoint que otorga plan tiene que ser lo más
 * chico posible. Y ⚠️ EL CÓDIGO SE CANJEA ACÁ, no en la página: un action es un
 * endpoint público, se puede llamar sin haber pasado por la pantalla que lo pinta.
 *
 * ⚠️ ORDEN: reservar el código → crear/otorgar → confirmar quién lo usó. Si lo segundo
 * falla, o el correo ya tenía cuenta, la reserva se LIBERA para que el invitado pueda
 * reintentar con el mismo link. Una invitación personal se gasta una sola vez.
 */
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { getUser } from '@/lib/supabase/server'
import {
  crearCuentaEmpire, reservarCodigo, confirmarReserva, liberarReserva, TIER_EMPIRE,
} from '@/lib/cortesia-empire'
import { otorgarCortesia } from '@/lib/admin'
import { enviarEnlaceAcceso, origenDe } from '@/lib/enlace-acceso'
import { marcarRecienCreada } from './recien-creada'

export type RegistroState = {
  error?: string
  /** El correo ya tenía cuenta: la página ofrece iniciar sesión y volver a este link. */
  existe?: boolean
  /** Cuenta creada; dice a qué correo se mandó el enlace. */
  enviado?: string
  /** Cuenta creada, pero el correo con el enlace no salió. */
  sinCorreo?: string
}

const CODIGO_INVALIDO = 'Este enlace de invitación no es válido o ya no está vigente.'
const CODIGO_USADO = 'Esta invitación ya fue usada. Cada enlace sirve para una sola cuenta.'
const emailSchema = z.email({ error: 'Ingresa un email válido.' })

export async function registrarEmpire(_prev: RegistroState, fd: FormData): Promise<RegistroState> {
  const email = String(fd.get('email') ?? '').trim().toLowerCase()
  const check = emailSchema.safeParse(email)
  if (!check.success) return { error: check.error.issues[0].message }

  const r = await reservarCodigo(String(fd.get('codigo') ?? ''))
  if (!r.ok) return { error: r.motivo === 'usada' ? CODIGO_USADO : CODIGO_INVALIDO }

  const cuenta = await crearCuentaEmpire(email)
  if (!cuenta.ok) {
    await liberarReserva(r.reserva)
    if (cuenta.motivo === 'existe') return { existe: true }
    return { error: 'No pudimos crear tu cuenta. Inténtalo de nuevo en un momento.' }
  }
  await confirmarReserva(r.reserva, cuenta.userId)

  // La cuenta y el plan ya existen: si el correo falla, NO es un error de registro. El
  // usuario pide otro enlace desde /login y entra igual.
  const envio = await enviarEnlaceAcceso(email, origenDe(await headers()), '/dashboard')

  // ⚠️ Antes de devolver: la página se refresca sola al terminar este action y, con la
  // invitación ya gastada, pintaría "ya usada" a quien acaba de registrarse. Ver
  // recien-creada.ts.
  await marcarRecienCreada(String(fd.get('codigo') ?? ''), { email, correoEnviado: envio.ok })
  return envio.ok ? { enviado: email } : { sinCorreo: email }
}

/**
 * Activa Empire en la cuenta YA LOGUEADA. La identidad sale de la sesión, nunca del
 * formulario: si viniera del cliente, cualquiera con el código le regalaría el plan a
 * otra cuenta por id.
 */
export async function activarEmpire(_prev: RegistroState, fd: FormData): Promise<RegistroState> {
  const user = await getUser()
  if (!user) return { error: 'Tu sesión venció. Inicia sesión y vuelve a abrir el enlace.' }

  const r = await reservarCodigo(String(fd.get('codigo') ?? ''))
  if (!r.ok) return { error: r.motivo === 'usada' ? CODIGO_USADO : CODIGO_INVALIDO }

  try {
    await otorgarCortesia(user.id, TIER_EMPIRE, null)
  } catch (err) {
    console.error('[registro-empire] activando:', err instanceof Error ? err.message : String(err))
    await liberarReserva(r.reserva)
    return { error: 'No pudimos activar tu plan. Inténtalo de nuevo en un momento.' }
  }
  await confirmarReserva(r.reserva, user.id)
  redirect('/dashboard')
}
