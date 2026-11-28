/**
 * Piezas PURAS de las invitaciones Empire, separadas de lib/cortesia-empire.ts porque
 * las usa también el cliente (/admin/invitaciones copia links y limita la cantidad):
 * aquel archivo arrastra `node:crypto` y el cliente de Supabase con service role, y
 * importarlo desde un componente cliente metería eso en el bundle del navegador.
 */

/** Tope de links por clic en /admin. */
export const MAX_POR_LOTE = 50

export function linkDeInvitacion(origen: string, codigo: string): string {
  return `${origen}/registro/empire?codigo=${encodeURIComponent(codigo)}`
}
