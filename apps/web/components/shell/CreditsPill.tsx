import Link from "next/link";
import { Coins } from "lucide-react";
import { creditosBajos } from "@ph/shared";
import { cn } from "@/lib/utils";

export type CreditsTone = "ok" | "low" | "empty";

/** El mismo umbral que la página de cuenta (`creditosBajos`), para que no se contradigan. */
export function creditsTone(restantes: number, limite: number): CreditsTone {
  if (restantes <= 0) return "empty";
  return creditosBajos(restantes, limite) ? "low" : "ok";
}

/**
 * Contador de créditos de la barra: muestra lo que QUEDA. Es el número que
 * decide si alcanza para terminar lo que el usuario está haciendo, por eso vive
 * a la vista y no escondido en el menú de cuenta.
 */
export function CreditsPill({
  restantes,
  limite,
  compact,
}: {
  restantes: number;
  limite: number;
  /** Móvil: "64 créditos". */
  compact?: boolean;
}) {
  const tone = creditsTone(restantes, limite);
  return (
    <Link
      href="/cuenta"
      data-tone={tone}
      title={`Te quedan ${restantes} de ${limite} créditos en este período`}
      aria-label={`Créditos: quedan ${restantes} de ${limite}`}
      className={cn(
        "inline-flex h-10 items-center gap-2 rounded-full border px-4 text-ui font-bold no-underline tnum transition-colors duration-200 ease-brand",
        tone === "ok" && "border-line-strong text-ink hover:border-line-focus",
        tone === "low" && "border-warning/40 text-warning",
        tone === "empty" && "border-danger/40 text-danger",
      )}
    >
      <Coins className="h-4 w-4 shrink-0" aria-hidden />
      {compact ? (
        <span>{restantes} créditos</span>
      ) : (
        <span>
          {restantes} de {limite} créditos
        </span>
      )}
    </Link>
  );
}
