import Link from "next/link";
import { getUser } from "@/lib/supabase/server";
import { NuevaContrasenaForm, Tarjeta } from "@/components/auth/RecuperarForms";

/**
 * "Olvidé mi contraseña", paso 2: aterriza acá desde el enlace del correo, ya con sesión.
 *
 * ⚠️ `proxy.ts` NO la trata como página de auth (solo /login y /signup), y tiene que
 * seguir así: quien llega acá YA está logueado por el enlace, y si la redirigiera al
 * dashboard nunca podría elegir la contraseña.
 */
export const dynamic = "force-dynamic";

export default async function NuevaContrasenaPage() {
  const user = await getUser();

  if (!user) {
    return (
      <Tarjeta titulo="El enlace venció">
        <p className="font-[Lato] text-[13px] leading-[1.5] text-[#c9b4ae]">
          El enlace para cambiar la contraseña ya no es válido (vence en 1 hora y sirve una sola vez).
          Pide uno nuevo.
        </p>
        <Link href="/recuperar" className="jr-cta mt-5 block w-full rounded-xl py-3 text-center text-[14px] no-underline">
          Pedir otro enlace
        </Link>
      </Tarjeta>
    );
  }

  return (
    <Tarjeta titulo="Crea tu contraseña nueva" subtitulo={`Para la cuenta ${user.email ?? ""}.`}>
      <NuevaContrasenaForm />
    </Tarjeta>
  );
}
