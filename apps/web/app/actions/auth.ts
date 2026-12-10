'use server'

import { z } from 'zod'
import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { enviarEnlaceAcceso, enviarRecuperacion, origenDe } from '@/lib/enlace-acceso'

export type AuthState = {
  error?: string
  fieldErrors?: { email?: string; password?: string; confirm?: string }
  notice?: string
}

const emailSchema = z.email({ error: 'Ingresa un email válido.' })
const passwordSchema = z
  .string()
  .min(8, { error: 'La contraseña debe tener al menos 8 caracteres.' })

function parse(formData: FormData) {
  const email = String(formData.get('email') ?? '').trim()
  const password = String(formData.get('password') ?? '')
  const next = String(formData.get('next') ?? '/dashboard') || '/dashboard'

  const fieldErrors: AuthState['fieldErrors'] = {}
  const emailCheck = emailSchema.safeParse(email)
  if (!emailCheck.success) fieldErrors.email = emailCheck.error.issues[0].message
  const pwCheck = passwordSchema.safeParse(password)
  if (!pwCheck.success) fieldErrors.password = pwCheck.error.issues[0].message

  return { email, password, next, fieldErrors }
}

/**
 * Traduce el error de Supabase (siempre en inglés) al español del hub.
 * Sin `export`: en un módulo 'use server' solo pueden exportarse funciones async.
 */
function signUpError(message: string): string {
  const m = message.toLowerCase()
  if (m.includes('already registered') || m.includes('already exists'))
    return 'Ese email ya tiene una cuenta. Inicia sesión o usa otro.'
  if (m.includes('rate limit') || m.includes('too many'))
    return 'Demasiados intentos seguidos. Espera unos minutos y vuelve a probar.'
  if (m.includes('password'))
    return 'La contraseña no cumple los requisitos. Usa al menos 8 caracteres.'
  if (m.includes('email'))
    return 'Ese email no es válido. Revísalo e inténtalo de nuevo.'
  return 'No se pudo crear la cuenta. Inténtalo de nuevo en un momento.'
}

// `next` debe ser una ruta interna; evita open-redirect.
function safeNext(next: string) {
  return next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard'
}

export async function signIn(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const { email, password, next, fieldErrors } = parse(formData)
  if (fieldErrors.email || fieldErrors.password) return { fieldErrors }

  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) {
    return { error: 'Credenciales incorrectas. Revisa los datos o crea una cuenta.' }
  }

  redirect(safeNext(next))
}

export async function signUp(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const { email, password, next, fieldErrors } = parse(formData)
  if (fieldErrors.email || fieldErrors.password) return { fieldErrors }

  const supabase = await createClient()
  const { data, error } = await supabase.auth.signUp({ email, password })
  if (error) {
    // Supabase responde en inglés ("User already registered", "Email rate limit
    // exceeded"…) y ese texto se pintaba tal cual en el formulario. Se traducen
    // los casos que el usuario puede resolver y el resto cae a un genérico.
    return { error: signUpError(error.message) }
  }

  // Si la confirmación por email está activa, no hay sesión todavía.
  if (!data.session) {
    return {
      notice: 'Cuenta creada. Revisa tu email para confirmar la cuenta y luego inicia sesión.',
    }
  }

  redirect(safeNext(next))
}

/**
 * Entrar sin contraseña: manda un enlace al correo (lib/enlace-acceso.ts). Es el único
 * login de las cuentas Empire de cortesía, que nacen sin contraseña, y la salida de
 * quien olvidó la suya.
 *
 * ⚠️ "Sin cuenta" responde lo MISMO que el éxito: este botón no puede ser un oráculo
 * para preguntar qué correos están registrados.
 */
export async function sendLoginLink(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const email = String(formData.get('email') ?? '').trim().toLowerCase()
  const next = String(formData.get('next') ?? '/dashboard') || '/dashboard'
  const emailCheck = emailSchema.safeParse(email)
  if (!emailCheck.success) return { fieldErrors: { email: emailCheck.error.issues[0].message } }

  const envio = await enviarEnlaceAcceso(email, origenDe(await headers()), safeNext(next))
  if (envio.ok || envio.motivo === 'sin-cuenta') {
    return {
      notice: `Si ${email} tiene una cuenta, te llegará un enlace para entrar. Vence en 1 hora.`,
    }
  }
  if (envio.motivo === 'limite')
    return { error: 'Ya pediste varios enlaces seguidos. Espera unos minutos y vuelve a probar.' }
  return { error: 'No pudimos enviar el enlace. Inténtalo de nuevo en un momento.' }
}

/**
 * "Olvidé mi contraseña", paso 1: manda el correo de recuperación
 * (lib/enlace-acceso.ts → `enviarRecuperacion`).
 *
 * ⚠️ Responde lo MISMO haya cuenta o no (Supabase tampoco lo distingue): este formulario
 * no puede servir para preguntar qué correos están registrados.
 */
export async function requestPasswordReset(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const email = String(formData.get('email') ?? '').trim().toLowerCase()
  const emailCheck = emailSchema.safeParse(email)
  if (!emailCheck.success) return { fieldErrors: { email: emailCheck.error.issues[0].message } }

  const envio = await enviarRecuperacion(email, origenDe(await headers()))
  if (envio.ok) {
    return {
      notice: `Si ${email} tiene una cuenta, te llegará un correo para crear una contraseña nueva. Vence en 1 hora.`,
    }
  }
  if (envio.motivo === 'limite')
    return { error: 'Ya pediste varios correos seguidos. Espera unos minutos y vuelve a probar.' }
  return { error: 'No pudimos enviar el correo. Inténtalo de nuevo en un momento.' }
}

/** Traduce el error de `updateUser` (en inglés) al español del hub. */
function passwordError(message: string): string {
  const m = message.toLowerCase()
  if (m.includes('different from the old') || m.includes('same'))
    return 'La contraseña nueva tiene que ser distinta de la anterior.'
  if (m.includes('reauthentic') || m.includes('session') || m.includes('jwt'))
    return 'Tu enlace venció. Pide un correo nuevo para cambiar la contraseña.'
  if (m.includes('weak') || m.includes('characters') || m.includes('password'))
    return 'La contraseña no cumple los requisitos. Usa al menos 8 caracteres.'
  return 'No pudimos guardar la contraseña. Inténtalo de nuevo en un momento.'
}

/**
 * "Olvidé mi contraseña", paso 2: guarda la contraseña nueva de la cuenta CON SESIÓN.
 *
 * La sesión la da el propio enlace del correo (`/auth/confirm` con `type=recovery`), así
 * que abrirlo ES la prueba de que el correo es suyo. La cuenta sale de la sesión, nunca
 * del formulario: un action es un endpoint público.
 *
 * ⚠️ No pide la contraseña actual, a propósito: quien llega acá la olvidó, y las cuentas
 * Empire de cortesía nacieron sin una. Corre igual para cualquier sesión, así que también
 * sirve para que una cuenta sin contraseña se cree una.
 */
export async function updatePassword(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const password = String(formData.get('password') ?? '')
  const confirm = String(formData.get('confirm') ?? '')
  const pwCheck = passwordSchema.safeParse(password)
  if (!pwCheck.success) return { fieldErrors: { password: pwCheck.error.issues[0].message } }
  if (password !== confirm) return { fieldErrors: { confirm: 'Las contraseñas no coinciden.' } }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Tu enlace venció. Pide un correo nuevo para cambiar la contraseña.' }

  const { error } = await supabase.auth.updateUser({ password })
  if (error) return { error: passwordError(error.message) }

  redirect('/dashboard')
}

export async function signOut() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/login')
}
