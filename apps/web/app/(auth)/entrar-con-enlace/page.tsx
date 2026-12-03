import { EnlaceAccesoForm, Tarjeta } from "@/components/auth/RecuperarForms";

/**
 * Entrar sin contraseña: el botón "Entrar sin contraseña" de /login trae acá, y acá se
 * pide el correo. Es el login de las cuentas Empire de cortesía, que nacen sin
 * contraseña.
 */
export default async function EntrarConEnlacePage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  return (
    <Tarjeta
      titulo="Entra con un enlace"
      subtitulo="Escribe el email de tu cuenta y te enviaremos un enlace para entrar, sin contraseña. Puedes abrirlo desde cualquier dispositivo."
    >
      <EnlaceAccesoForm next={next} />
    </Tarjeta>
  );
}
