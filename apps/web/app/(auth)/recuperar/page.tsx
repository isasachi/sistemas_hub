import { PedirCorreoForm, Tarjeta } from "@/components/auth/RecuperarForms";

/** "Olvidé mi contraseña", paso 1. El paso 2 es /nueva-contrasena. */
export default function RecuperarPage() {
  return (
    <Tarjeta
      titulo="¿Olvidaste tu contraseña?"
      subtitulo="Escribe el email de tu cuenta y te enviaremos un enlace para crear una contraseña nueva."
    >
      <PedirCorreoForm />
    </Tarjeta>
  );
}
