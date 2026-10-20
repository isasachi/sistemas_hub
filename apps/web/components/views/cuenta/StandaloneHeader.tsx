import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Wordmark } from "@/components/ds";

/**
 * Barra de las páginas que viven FUERA del armazón `(app)` (Mi cuenta,
 * Suscripción, Admin): el logotipo y la salida de vuelta.
 *
 * ⚠️ `href` lo decide la página. Sin plan activo "Volver al hub" rebota al
 * paywall (el layout de `(app)` lo manda ahí), así que esas páginas pasan
 * `/suscripcion` y no `/dashboard`. El logotipo apunta al mismo destino.
 */
export function StandaloneHeader({ href, label }: { href: string; label: string }) {
  return (
    <div className="border-b border-line bg-panel">
      <div className="mx-auto flex min-h-16 w-full max-w-[1080px] flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
        <Link href={href} className="inline-block no-underline" aria-label={`Legacy Brand — ${label}`}>
          <Wordmark size={20} />
        </Link>
        <Link
          href={href}
          className="inline-flex min-h-11 items-center gap-2 text-ui font-bold text-ink-muted no-underline transition-colors duration-200 ease-brand hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          {label}
        </Link>
      </div>
    </div>
  );
}

/** Insignia de estado de una suscripción: palabra + icono, nunca solo color. */
export function EstadoBadge({ tono, children }: { tono: "ok" | "aviso" | "malo"; children: React.ReactNode }) {
  const color = tono === "ok" ? "text-success" : tono === "aviso" ? "text-warning" : "text-danger";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-panel px-2.5 py-1 text-caption font-bold ${color}`}>
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

/** Sección de una página de cuenta: título, ayuda y contenido sobre `raised`. */
export function Seccion({
  title,
  description,
  children,
  className = "",
  aside,
}: {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  /** A la derecha del título: un estado ("Conectada"). */
  aside?: React.ReactNode;
}) {
  return (
    <section className={`flex flex-col gap-5 rounded-card border border-line bg-raised p-5 sm:p-6 ${className}`}>
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="m-0 text-h3">{title}</h2>
          {aside}
        </div>
        {description && <p className="max-w-[68ch] text-small text-ink-subtle">{description}</p>}
      </div>
      <div>{children}</div>
    </section>
  );
}
