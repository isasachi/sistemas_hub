'use server'

/**
 * Mutaciones del panel de administración.
 *
 * ⚠️ ACÁ EL `userId` DEL FORMULARIO SÍ SE USA — al revés que en app/cuenta/actions.ts,
 * y la diferencia importa. En "Mi cuenta" el usuario objetivo SIEMPRE es el de la
 * sesión, así que aceptarlo del cliente sería dejar que cualquiera le escriba a otro.
 * Acá el objetivo es otra persona por definición: lo que no puede venir del cliente es
 * el PERMISO. Por eso cada acción arranca con `currentStaff()`, que resuelve la sesión
 * por su cuenta y verifica el rol contra la DB.
 *
 * Admin y gestor pasan las mismas acciones, salvo `cambiarRol`, que además exige
 * `puedeCambiarRoles` — y lo exige ACÁ, no escondiendo el formulario: esconderlo no
 * cierra nada, el action se puede llamar igual.
 *
 * Server actions y no rutas de `/api/*` justamente por eso: esas rutas no pasan por el
 * middleware ni por ningún layout (AGENTS.md), así que un endpoint de API que otorgue
 * plan sería escalada de privilegios abierta a internet.
 */
import { revalidatePath } from 'next/cache'
import { isTier, toTier } from '@ph/shared'
import { currentStaff, puedeCambiarRoles, setRole, toRole, ROLE_LABEL, type PanelRole } from '@/lib/roles'
import { setCreditBonus } from '@/lib/credits'
import { otorgarCortesia, quitarCortesia } from '@/lib/admin'
import { headers } from 'next/headers'
import { crearInvitaciones, revocarInvitacion } from '@/lib/cortesia-empire'
import { origenDe } from '@/lib/enlace-acceso'
import { linkDeInvitacion, MAX_POR_LOTE } from '@/lib/invitacion-link'

export type FormState = { error?: string; ok?: string }

const texto = (fd: FormData, campo: string) => String(fd.get(campo) ?? '').trim()

const SIN_PERMISO = 'No tienes permiso para hacer esto.'

/** El objetivo de la acción, validado. Sin admin/gestor o sin id, no se toca nada. */
async function objetivo(
  fd: FormData,
): Promise<{ adminId: string; adminRole: PanelRole; userId: string } | FormState> {
  const staff = await currentStaff()
  if (!staff) return { error: SIN_PERMISO }
  const userId = texto(fd, 'userId')
  if (!userId) return { error: 'Falta el usuario.' }
  return { adminId: staff.id, adminRole: staff.role, userId }
}

/**
 * `YYYY-MM-DD` → el último segundo de ese día en Lima, en ISO. null si no es una
 * fecha real (`2026-02-30` no pasa).
 *
 * Fin del día y en Lima porque es lo que el admin quiere decir con "vence el 12": que
 * el 12 todavía entra. Medianoche UTC lo cortaría el 11 a las 7 p. m.
 */
function finDelDiaLima(dia: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dia)
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const real = new Date(Date.UTC(y, mo - 1, d))
  if (real.getUTCFullYear() !== y || real.getUTCMonth() !== mo - 1 || real.getUTCDate() !== d) return null
  return new Date(`${dia}T23:59:59-05:00`).toISOString()
}

const fallo = (r: unknown): r is FormState => typeof (r as FormState).error === 'string'

function refrescar(userId: string) {
  revalidatePath('/admin')
  revalidatePath(`/admin/${userId}`)
}

export async function cambiarRol(_prev: FormState, fd: FormData): Promise<FormState> {
  const q = await objetivo(fd)
  if (fallo(q)) return q
  // ⚠️ El gestor entra al panel pero NO toca roles: si pudiera, se nombraría admin.
  if (!puedeCambiarRoles(q.adminRole)) return { error: SIN_PERMISO }
  const role = toRole(texto(fd, 'role'))

  // ⚠️ Nadie se quita a sí mismo el rol. Con un solo admin real eso deja el panel sin
  // dueño, y recuperarlo exige tocar la env o la DB a mano. El costo de la guarda es
  // un `if`; el del incidente, un deploy.
  if (q.userId === q.adminId && role !== 'admin') {
    return { error: 'No puedes quitarte a ti mismo el rol de administrador.' }
  }

  try {
    await setRole(q.userId, role)
  } catch (err) {
    console.error('[admin] rol:', err instanceof Error ? err.message : String(err))
    return { error: 'No pudimos guardar el rol.' }
  }
  refrescar(q.userId)
  return { ok: `Rol actualizado a ${ROLE_LABEL[role]}.` }
}

export async function otorgarAcceso(_prev: FormState, fd: FormData): Promise<FormState> {
  const q = await objetivo(fd)
  if (fallo(q)) return q

  const crudo = Number(texto(fd, 'tier'))
  // `toTier` cae al plan 1 ante cualquier basura, y acá eso sería regalar el plan
  // equivocado en silencio. Se rechaza en vez de normalizar.
  if (!isTier(crudo)) return { error: 'Plan inválido.' }

  // Vencimiento opcional. Vacío = sin plazo.
  const dia = texto(fd, 'vence')
  let vence: string | null = null
  if (dia) {
    vence = finDelDiaLima(dia)
    if (!vence) return { error: 'Fecha de vencimiento inválida.' }
    if (Date.parse(vence) <= Date.now()) return { error: 'La fecha de vencimiento ya pasó.' }
  }

  try {
    await otorgarCortesia(q.userId, toTier(crudo), vence)
  } catch (err) {
    console.error('[admin] cortesía:', err instanceof Error ? err.message : String(err))
    return { error: 'No pudimos otorgar el acceso.' }
  }
  refrescar(q.userId)
  return {
    ok: `Acceso de cortesía al plan ${crudo} otorgado${vence ? ` hasta el ${dia}` : ', sin vencimiento'}.`,
  }
}

export async function revocarAcceso(_prev: FormState, fd: FormData): Promise<FormState> {
  const q = await objetivo(fd)
  if (fallo(q)) return q

  let habia: boolean
  try {
    habia = await quitarCortesia(q.userId)
  } catch (err) {
    console.error('[admin] revocar:', err instanceof Error ? err.message : String(err))
    return { error: 'No pudimos quitar el acceso.' }
  }
  refrescar(q.userId)
  // Decir la verdad importa acá: si el acceso venía de una membership real o de la
  // lista de grandfathered, no se quitó nada y el usuario SIGUE entrando. Reportar
  // "retirada" mandaba al admin a suponer lo contrario.
  if (!habia)
    return {
      error:
        'Este usuario no tenía cortesía, así que no se quitó nada — su acceso viene ' +
        'de una suscripción de Whop o de la lista de accesos permanentes, y sigue vigente.',
    }
  return { ok: 'Cortesía retirada. Una suscripción real de Whop no se toca desde acá.' }
}

export async function ajustarCreditos(_prev: FormState, fd: FormData): Promise<FormState> {
  const q = await objetivo(fd)
  if (fallo(q)) return q

  const bonus = Number(texto(fd, 'bonus'))
  if (!Number.isFinite(bonus) || bonus < 0) return { error: 'Pon un número de 0 en adelante.' }
  if (bonus > 5000) return { error: 'Máximo 5000 créditos de cortesía.' }

  try {
    await setCreditBonus(q.userId, bonus)
  } catch (err) {
    console.error('[admin] créditos:', err instanceof Error ? err.message : String(err))
    return { error: 'No pudimos guardar los créditos.' }
  }
  refrescar(q.userId)
  return { ok: bonus > 0 ? `${bonus} créditos de cortesía activos.` : 'Cortesía de créditos quitada.' }
}

// ─── Invitaciones Empire de un solo uso (/admin/invitaciones) ─────────────────

export type InvitacionesState = FormState & { links?: string[] }

/**
 * Genera N links personales a Legacy Empire de cortesía. Cada uno sirve para UNA cuenta
 * (lib/cortesia-empire.ts). Admin y gestor: generar un link es otorgar una cortesía, y
 * el gestor ya otorga cortesías.
 *
 * Los links se arman con el origen del request para que un link generado en local o en
 * un preview no apunte a producción (ni al revés).
 */
export async function generarInvitaciones(_prev: InvitacionesState, fd: FormData): Promise<InvitacionesState> {
  const staff = await currentStaff()
  if (!staff) return { error: SIN_PERMISO }

  const n = Number(texto(fd, 'cantidad'))
  if (!Number.isInteger(n) || n < 1 || n > MAX_POR_LOTE)
    return { error: `Pon una cantidad entre 1 y ${MAX_POR_LOTE}.` }

  let codigos: string[]
  try {
    codigos = await crearInvitaciones(n, staff.id)
  } catch (err) {
    console.error('[admin] invitaciones:', err instanceof Error ? err.message : String(err))
    return { error: 'No pudimos generar los links.' }
  }
  const origen = origenDe(await headers())
  revalidatePath('/admin/invitaciones')
  return {
    ok: n === 1 ? 'Link generado.' : `${n} links generados.`,
    links: codigos.map((c) => linkDeInvitacion(origen, c)),
  }
}

/** Anula una invitación que todavía no se usó (p. ej. se filtró antes de llegar). */
export async function anularInvitacion(_prev: FormState, fd: FormData): Promise<FormState> {
  const staff = await currentStaff()
  if (!staff) return { error: SIN_PERMISO }
  const codigo = texto(fd, 'codigo')
  if (!codigo) return { error: 'Falta la invitación.' }

  let habia: boolean
  try {
    habia = await revocarInvitacion(codigo)
  } catch (err) {
    console.error('[admin] revocar invitación:', err instanceof Error ? err.message : String(err))
    return { error: 'No pudimos revocar el link.' }
  }
  revalidatePath('/admin/invitaciones')
  // Una ya usada no se revoca: su cuenta conserva Empire hasta quitarlo desde la ficha.
  if (!habia) return { error: 'Ese link ya se usó o ya estaba revocado: no se cambió nada.' }
  return { ok: 'Link revocado. Ya no sirve para registrarse.' }
}
