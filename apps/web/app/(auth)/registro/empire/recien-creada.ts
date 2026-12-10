/**
 * "Este navegador acaba de crear su cuenta con ESTE link."
 *
 * ⚠️ EXISTE PORQUE LA PÁGINA SE VUELVE A PINTAR APENAS TERMINA EL REGISTRO. El enlace de
 * Supabase escribe una cookie (el `code_verifier` del PKCE), y una server action que
 * escribe cookies hace que Next refresque la página desde el servidor. Para entonces la
 * invitación ya está gastada, así que la página pintaba "Invitación ya usada" encima del
 * "Te enviamos un correo" — al mismo usuario, un segundo después de registrarse. Con los
 * códigos de la env no pasaba porque nunca se gastan.
 *
 * La marca es por navegador y dura una hora (lo que dura el enlace del correo): quien
 * acaba de registrarse y recarga sigue viendo "revisa tu correo"; cualquier otro
 * navegador con el mismo link ve "ya usada".
 *
 * ⚠️ SOLO DECIDE QUÉ SE PINTA, NUNCA AUTORIZA NADA. Una cookie la escribe quien quiera:
 * falsificarla solo muestra el correo que uno mismo puso. El canje sigue siendo el UPDATE
 * condicional de lib/cortesia-empire.ts.
 */
import { cookies } from 'next/headers'

const COOKIE = 'empire_registro'
const UNA_HORA = 60 * 60

export interface RecienCreada {
  email: string
  /** false = la cuenta quedó creada pero el correo con el enlace no salió. */
  correoEnviado: boolean
}

interface Marca extends RecienCreada {
  codigo: string
}

export async function marcarRecienCreada(codigo: string, datos: RecienCreada): Promise<void> {
  const marca: Marca = { codigo: codigo.trim(), ...datos }
  ;(await cookies()).set(COOKIE, encodeURIComponent(JSON.stringify(marca)), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/registro',
    maxAge: UNA_HORA,
  })
}

/** La marca si es de ESTE link; null si no hay, es de otro link o está rota. */
export function leerMarca(valor: string | undefined, codigo: string): RecienCreada | null {
  if (!valor) return null
  try {
    const m = JSON.parse(decodeURIComponent(valor)) as Partial<Marca>
    if (m.codigo !== codigo.trim() || typeof m.email !== 'string' || !m.email) return null
    return { email: m.email, correoEnviado: m.correoEnviado !== false }
  } catch {
    return null
  }
}

export async function leerRecienCreada(codigo: string): Promise<RecienCreada | null> {
  return leerMarca((await cookies()).get(COOKIE)?.value, codigo)
}
