import Link from "next/link";
import { Wordmark } from "@/components/ds";

// Login y registro: lienzo del sistema, el logotipo arriba y la card al centro.
// El carmesí queda para el botón de entrar, la única acción de la pantalla.
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-10 text-ink-muted sm:px-6">
      <Link href="/" className="mb-8 inline-block no-underline" aria-label="Legacy Brand — Ir a la página principal">
        <Wordmark size={32} />
      </Link>
      <div className="flex w-full justify-center">{children}</div>
    </div>
  );
}
