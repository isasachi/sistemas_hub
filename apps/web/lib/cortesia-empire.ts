/**
 * Registro free directo a Legacy Empire de cortesía, por link con código.
 *
 * Dos clases de código, con el MISMO link (`/registro/empire?codigo=X`):
 *
 * - **Invitación personal (`empire_invitaciones`)** — se genera desde /admin y es de UN
 *   SOLO USO: se gasta al crear la cuenta o al activarla una cuenta logueada. Reenviado
 *   después de usado, ya no sirve. Es la forma recomendada.
 * - **Código compartido (`EMPIRE_CORTESIA_CODIGOS`, env)** — reutilizable: quien tenga el
 *   link tiene Empire. ⚠️ Es la fuga que las invitaciones vinieron a cerrar; se deja
 *   para no romper los links ya repartidos, y se apaga vaciando la env.
 *
 * ⚠️ FAIL-CLOSED en todo: sin env y sin fila válida no hay registro, y un error de DB al
 * leer o canjear una invitación cuenta como inválida. Esto regala plan, no es un
 * control de costo.
 *
 * La cortesía es la misma fila `manual:<userId>` que otorga el panel (lib/admin.ts), sin
 * vencimiento: el panel la ve, la puede revocar o ponerle fecha, y `pickAccess` la
 * resuelve igual que cualquier otra. No hay un tipo de usuario nuevo.
 *
 * ⚠️ LA CUENTA SE CREA SIN CONTRASEÑA y eso es a propósito: se entra con un enlace al
 * correo (magic link) o con Google si el correo es de Gmail. El enlace es también la
 * prueba de que el correo es suyo — sin él nadie entra a esa cuenta, así que otorgar la
 * cortesía antes del primer clic no le da nada a quien escribió un correo ajeno.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { otorgarCortesia } from './admin'

/** Tier de Legacy Empire. Literal y no `toTier(3)`: este módulo regala exactamente este. */
export const TIER_EMPIRE = 3 as const

export { MAX_POR_LOTE } from './invitacion-link'

const TABLA = 'empire_invitaciones'

let _db: SupabaseClient | null = null
function getDb(): SupabaseClient {
  if (!_db) {
    _db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false } },
    )
  }
  return _db
}

const ahora = () => new Date().toISOString()

// ─── Códigos compartidos (env) ────────────────────────────────────────────────

function codigosDeEnv(): string[] {
  return (process.env.EMPIRE_CORTESIA_CODIGOS ?? '')
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean)
}

/**
 * ¿Es uno de los códigos compartidos de la env? Comparación en tiempo constante: el
 * código es un secreto y un `===` deja adivinarlo carácter por carácter midiendo la
 * respuesta.
 */
export function esCodigoDeEnv(codigo: string | null | undefined): boolean {
  const pedido = Buffer.from(String(codigo ?? '').trim())
  if (pedido.length === 0) return false
  let ok = false
  for (const c of codigosDeEnv()) {
    const vigente = Buffer.from(c)
    // timingSafeEqual exige el mismo largo; el largo distinto ya es un "no".
    if (vigente.length === pedido.length && timingSafeEqual(vigente, pedido)) ok = true
  }
  return ok
}

// ─── Invitaciones personales (tabla) ──────────────────────────────────────────

/**
 * Lo que `nuevoCodigo` produce (base64url). Filtra antes de tocar la DB: cualquier otra
 * cosa en `?codigo=` es inválida sin consultar nada.
 */
const FORMATO = /^[A-Za-z0-9_-]{8,64}$/

/** 16 caracteres aleatorios (96 bits): no se adivina ni con un millón de intentos. */
export function nuevoCodigo(): string {
  return randomBytes(12).toString('base64url')
}

export type EstadoCodigo = 'valida' | 'usada' | 'invalida'

/** Para pintar la página. El canje real es `reservarCodigo`, que no confía en esto. */
export async function estadoCodigo(codigo: string | null | undefined): Promise<EstadoCodigo> {
  if (esCodigoDeEnv(codigo)) return 'valida'
  const c = String(codigo ?? '').trim()
  if (!FORMATO.test(c)) return 'invalida'

  const { data, error } = await getDb()
    .from(TABLA)
    .select('usado_at,revocado_at')
    .eq('codigo', c)
    .maybeSingle()
  if (error) {
    console.error('[registro-empire] leyendo invitación:', error.message)
    return 'invalida'
  }
  if (!data || data.revocado_at) return 'invalida'
  return data.usado_at ? 'usada' : 'valida'
}

export type Reserva = { tipo: 'env' } | { tipo: 'invitacion'; codigo: string }
export type ResultadoReserva =
  | { ok: true; reserva: Reserva }
  | { ok: false; motivo: 'usada' | 'invalida' }

/**
 * Toma el código ANTES de crear la cuenta.
 *
 * ⚠️ EL CANJE ES UN UPDATE CONDICIONAL, no un "leer y después escribir": `set usado_at
 * where usado_at is null and revocado_at is null`. Postgres serializa la fila, así que
 * de dos requests simultáneos con el mismo link solo uno recibe la fila de vuelta. Leer
 * primero dejaría pasar a los dos.
 *
 * Reservar antes y no después: si se creara la cuenta primero, el segundo de dos
 * requests simultáneos quedaría con una cuenta Empire que el link ya no cubre.
 */
export async function reservarCodigo(codigo: string | null | undefined): Promise<ResultadoReserva> {
  if (esCodigoDeEnv(codigo)) return { ok: true, reserva: { tipo: 'env' } }
  const c = String(codigo ?? '').trim()
  if (!FORMATO.test(c)) return { ok: false, motivo: 'invalida' }

  const { data, error } = await getDb()
    .from(TABLA)
    .update({ usado_at: ahora() })
    .eq('codigo', c)
    .is('usado_at', null)
    .is('revocado_at', null)
    .select('codigo')
  if (error) {
    console.error('[registro-empire] canjeando invitación:', error.message)
    return { ok: false, motivo: 'invalida' }
  }
  if (data && data.length === 1) return { ok: true, reserva: { tipo: 'invitacion', codigo: c } }

  // No se pudo tomar: ¿ya la usó alguien, o nunca existió / se revocó?
  const estado = await estadoCodigo(c)
  return { ok: false, motivo: estado === 'usada' ? 'usada' : 'invalida' }
}

/**
 * Anota quién la usó. Best-effort: si falla, la invitación igual queda gastada
 * (`usado_at` ya está puesto) y la cuenta igual tiene Empire — solo falta el nombre
 * en el panel. Fallar acá no puede deshacer un registro que ya salió bien.
 */
export async function confirmarReserva(reserva: Reserva, userId: string): Promise<void> {
  if (reserva.tipo !== 'invitacion') return
  const { error } = await getDb().from(TABLA).update({ usado_por: userId }).eq('codigo', reserva.codigo)
  if (error) console.error('[registro-empire] anotando quién usó la invitación:', error.message)
}

/**
 * Devuelve la invitación si la cuenta no se pudo crear (o el correo ya tenía cuenta):
 * el invitado tiene que poder reintentar con el mismo link. Solo libera una reserva SIN
 * `usado_por`, o sea nunca una invitación que ya se canjeó de verdad.
 */
export async function liberarReserva(reserva: Reserva): Promise<void> {
  if (reserva.tipo !== 'invitacion') return
  const { error } = await getDb()
    .from(TABLA)
    .update({ usado_at: null })
    .eq('codigo', reserva.codigo)
    .is('usado_por', null)
  if (error) console.error('[registro-empire] liberando invitación:', error.message)
}

// ─── Administración (/admin/invitaciones) ─────────────────────────────────────

/** Genera `n` invitaciones nuevas y devuelve sus códigos. Lanza si la DB falla. */
export async function crearInvitaciones(n: number, creadoPor: string): Promise<string[]> {
  const codigos = Array.from({ length: n }, nuevoCodigo)
  const { error } = await getDb()
    .from(TABLA)
    .insert(codigos.map((codigo) => ({ codigo, creado_por: creadoPor })))
  if (error) throw new Error(error.message)
  return codigos
}

export type EstadoInvitacion = 'disponible' | 'usada' | 'revocada'

export interface Invitacion {
  codigo: string
  creadoAt: string
  usadoPor: string | null
  usadoAt: string | null
  estado: EstadoInvitacion
}

/** Las más recientes primero. ponytail: un tope fijo; si se queda corto, se pagina. */
export async function listarInvitaciones(limite = 200): Promise<Invitacion[]> {
  const { data, error } = await getDb()
    .from(TABLA)
    .select('codigo,creado_at,usado_por,usado_at,revocado_at')
    .order('creado_at', { ascending: false })
    .limit(limite)
  if (error) throw new Error(error.message)
  return (data ?? []).map((f) => ({
    codigo: String(f.codigo),
    creadoAt: String(f.creado_at),
    usadoPor: f.usado_por ? String(f.usado_por) : null,
    usadoAt: f.usado_at ? String(f.usado_at) : null,
    // Revocada gana: una revocada nunca se pudo usar (el canje exige revocado_at null).
    estado: f.revocado_at ? 'revocada' : f.usado_at ? 'usada' : 'disponible',
  }))
}

/**
 * Anula una invitación que todavía NO se usó (la que se filtró antes de llegarle al
 * invitado). Devuelve si había algo que revocar. A una ya usada no la toca: la cuenta
 * que creó conserva Empire, y eso se quita desde la ficha del usuario.
 */
export async function revocarInvitacion(codigo: string): Promise<boolean> {
  const { data, error } = await getDb()
    .from(TABLA)
    .update({ revocado_at: ahora() })
    .eq('codigo', codigo)
    .is('usado_at', null)
    .is('revocado_at', null)
    .select('codigo')
  if (error) throw new Error(error.message)
  return (data?.length ?? 0) === 1
}

// ─── Crear la cuenta ──────────────────────────────────────────────────────────

export type ResultadoCuenta =
  | { ok: true; userId: string }
  | { ok: false; motivo: 'existe' | 'error' }

const yaExiste = (m: string) => {
  const s = m.toLowerCase()
  return s.includes('already') || s.includes('exists') || s.includes('registered')
}

/**
 * Crea la cuenta (sin contraseña) y le otorga Empire de cortesía.
 *
 * ⚠️ NO otorga a una cuenta que YA EXISTE (`motivo: 'existe'`): quien llena el formulario
 * no probó que el correo sea suyo. El dueño de esa cuenta inicia sesión y abre el link
 * logueado (`activarEmpire`), y ahí la sesión ES la prueba.
 *
 * `email_confirm: true` porque el correo se confirma con el propio enlace de entrada: un
 * usuario no confirmado recibiría el correo de "confirma tu registro" en vez del enlace
 * para entrar, y eso exige una segunda vuelta.
 *
 * Si la cortesía no se puede escribir, la cuenta se BORRA: una cuenta sin plan haría que
 * el reintento choque con "ya existe" y mandaría al usuario a un login que no sabe usar.
 */
export async function crearCuentaEmpire(email: string): Promise<ResultadoCuenta> {
  const db = getDb()
  const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true })
  if (error || !data.user) {
    if (error && yaExiste(error.message)) return { ok: false, motivo: 'existe' }
    console.error('[registro-empire] creando usuario:', error?.message ?? 'sin usuario')
    return { ok: false, motivo: 'error' }
  }

  const userId = data.user.id
  try {
    await otorgarCortesia(userId, TIER_EMPIRE, null)
  } catch (err) {
    console.error('[registro-empire] cortesía:', err instanceof Error ? err.message : String(err))
    const { error: borrar } = await db.auth.admin.deleteUser(userId)
    if (borrar) console.error('[registro-empire] no se pudo deshacer la cuenta:', borrar.message)
    return { ok: false, motivo: 'error' }
  }
  return { ok: true, userId }
}
