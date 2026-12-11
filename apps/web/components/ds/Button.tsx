"use client";

import Link from "next/link";
import { forwardRef, type ComponentPropsWithoutRef, type ComponentPropsWithRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Spinner } from "./Spinner";

// Botón del sistema.
//
// · primary   — el carmesí. UN objeto por pantalla: en una herramienta, el botón
//               que genera. Si hay dos, ninguno manda.
// · prestige  — relleno crema: descargar, exportar. Granate sobre crema = 17:1.
// · secondary — superficie `raised` con hairline fuerte: siguiente paso, acciones
//               de una card.
// · ghost     — solo contorno: descartar, cambiar, editar.
// · link      — texto en action-text, sin caja.
//
// `cost` acompaña al verbo: "Generar 3 anuncios · 3 créditos". Todo botón que
// gasta créditos lo dice ANTES de gastarlos (principio 4 del sistema).

export type ButtonVariant = "primary" | "prestige" | "secondary" | "ghost" | "link";
export type ButtonSize = "sm" | "md" | "lg";

const VARIANT: Record<ButtonVariant, string> = {
  primary:
    "bg-action text-ink shadow-card hover:bg-action-hover hover:shadow-warm hover:-translate-y-px active:translate-y-0 ds-lift",
  prestige:
    "bg-prestige text-on-prestige shadow-card hover:brightness-105 hover:-translate-y-px active:translate-y-0 ds-lift",
  secondary:
    "bg-raised text-ink-head border border-line-strong hover:border-line-focus hover:bg-overlay",
  ghost:
    "bg-transparent text-ink-head border border-line-strong hover:border-line-focus hover:bg-veil",
  link: "bg-transparent text-action-text hover:text-ink underline-offset-4 hover:underline px-0! h-auto!",
};

const SIZE: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-small rounded-chip gap-1.5",
  md: "h-10 px-4 text-ui rounded-control gap-2",
  lg: "h-12 px-6 text-body rounded-control gap-2",
};

/**
 * Un botón de ancho completo vive en un panel angosto: con un label largo y su costo ("Generar etiqueta
 * y mockup otra vez · 2 créditos") se salía del botón. Puede bajar a dos líneas y crece en alto; el
 * alto fijo queda como mínimo.
 */
const BLOCK_SIZE: Record<ButtonSize, string> = {
  sm: "h-auto min-h-8 py-1",
  md: "h-auto min-h-10 py-2",
  lg: "h-auto min-h-12 py-2.5",
};

const BASE =
  "inline-flex items-center justify-center font-bold whitespace-nowrap no-underline select-none " +
  "transition-[background-color,border-color,color,box-shadow,transform,filter] duration-200 ease-brand " +
  "disabled:pointer-events-none disabled:bg-veil disabled:text-ink-faint disabled:border-line disabled:shadow-none";

export function buttonClass({
  variant = "secondary",
  size = "md",
  block,
  className,
}: { variant?: ButtonVariant; size?: ButtonSize; block?: boolean; className?: string } = {}) {
  return cn(BASE, VARIANT[variant], SIZE[size], block && cn("w-full whitespace-normal text-center leading-snug", BLOCK_SIZE[size]), className);
}

/** "1 crédito" / "3 créditos". */
export function creditos(n: number) {
  return `${n} ${n === 1 ? "crédito" : "créditos"}`;
}

type Common = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  /** Créditos que gasta. Se agrega al label: "Generar · 3 créditos". */
  cost?: number;
  icon?: ReactNode;
  trailingIcon?: ReactNode;
  loading?: boolean;
  children?: ReactNode;
};

type AsButton = Common & ComponentPropsWithoutRef<"button"> & { href?: undefined };
type AsLink = Common & Omit<ComponentPropsWithoutRef<typeof Link>, "children"> & { href: string };

export const Button = forwardRef<HTMLButtonElement | HTMLAnchorElement, AsButton | AsLink>(
  function Button(props, ref) {
    const { variant, size, block, cost, icon, trailingIcon, loading, children, className, ...rest } = props;
    const content = (
      <>
        {loading ? <Spinner className="h-4 w-4" /> : icon}
        {children !== undefined && (
          <span className="tnum">
            {children}
            {cost !== undefined && <> · {creditos(cost)}</>}
          </span>
        )}
        {trailingIcon}
      </>
    );
    const cls = buttonClass({ variant, size, block, className });

    if ("href" in rest && rest.href !== undefined) {
      return (
        <Link ref={ref as React.Ref<HTMLAnchorElement>} className={cls} {...(rest as AsLink)}>
          {content}
        </Link>
      );
    }
    const { type = "button", disabled, ...btn } = rest as AsButton;
    return (
      <button
        ref={ref as React.Ref<HTMLButtonElement>}
        type={type}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        className={cls}
        {...btn}
      >
        {content}
      </button>
    );
  },
);

/** Botón de solo icono: siempre con `label` (aria-label). */
export function IconButton({
  label,
  children,
  className,
  size = "md",
  ...rest
}: ComponentPropsWithRef<"button"> & { label: string; size?: "sm" | "md" }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-control border border-line-strong text-ink-subtle",
        "transition-colors duration-200 ease-brand hover:border-line-focus hover:text-ink hover:bg-veil",
        "disabled:pointer-events-none disabled:opacity-40",
        size === "sm" ? "h-8 w-8" : "h-10 w-10",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
