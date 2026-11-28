import Link from "next/link";
import { MailCheck } from "lucide-react";

/**
 * La pantalla de "ya tienes tu cuenta". Sin estado ni hooks: la pintan el formulario
 * (justo después del registro) y la página del servidor (cuando se refresca, ver
 * recien-creada.ts). Una sola pieza para que las dos no puedan decir cosas distintas.
 */
export function CuentaCreada({ email, correoEnviado }: { email: string; correoEnviado: boolean }) {
  return (
    <div role="status" className="flex flex-col items-center gap-3 text-center">
      <MailCheck className="h-8 w-8 text-[#f6f2eb]" aria-hidden />
      {correoEnviado ? (
        <>
          <p className="font-[Lato] text-[14px] leading-[1.5] text-[#e8dcd6]">
            Listo, tu cuenta con Legacy Empire está creada. Te enviamos un enlace a{" "}
            <span className="text-[#f6f2eb]">{email}</span> para entrar.
          </p>
          <p className="font-[Lato] text-[12px] leading-[1.5] text-[#a98c88]">
            Puedes abrirlo desde cualquier dispositivo; vence en 1 hora. Cuando quieras volver a
            entrar, usa “Enviarme un enlace” en la pantalla de inicio de sesión — no necesitas
            contraseña.
          </p>
        </>
      ) : (
        <>
          <p className="font-[Lato] text-[14px] leading-[1.5] text-[#e8dcd6]">
            Tu cuenta con Legacy Empire (<span className="text-[#f6f2eb]">{email}</span>) está
            creada, pero no pudimos enviarte el correo para entrar.
          </p>
          <p className="font-[Lato] text-[12px] leading-[1.5] text-[#a98c88]">
            Espera unos minutos y pide un enlace desde la pantalla de inicio de sesión con
            “Enviarme un enlace”.
          </p>
          <Link href="/login" className="mt-1 text-[13px] font-semibold text-[#e8467a] no-underline hover:underline">
            Ir a iniciar sesión
          </Link>
        </>
      )}
    </div>
  );
}
