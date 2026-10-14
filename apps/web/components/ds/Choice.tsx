"use client";

import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

// Controles de elección del sistema. El seleccionado se marca con un check y
// la superficie `overlay`: el color nunca es el único portador del estado.

/** Pastilla elegible (vibra, estilo, días, cantidad). */
export function Chip({
  selected,
  onClick,
  children,
  disabled,
  className,
  leading,
}: {
  selected?: boolean;
  onClick?: () => void;
  children: ReactNode;
  disabled?: boolean;
  className?: string;
  /** Algo antes del texto en lugar del check (un número de orden, un candado). */
  leading?: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex h-10 items-center justify-center gap-1.5 rounded-full border px-4 text-ui font-bold tnum",
        "transition-colors duration-200 ease-brand disabled:pointer-events-none disabled:opacity-40",
        selected
          ? "border-line-focus bg-overlay text-ink"
          : "border-line-strong text-ink-muted hover:border-line-focus hover:text-ink",
        className,
      )}
    >
      {leading ?? (selected && <Check className="h-3.5 w-3.5 text-action-text" aria-hidden />)}
      {children}
    </button>
  );
}

/** Fila de pastillas con selección única. */
export function ChipGroup<T extends string | number>({
  options,
  value,
  onChange,
  label,
  className,
  chipClassName,
}: {
  options: readonly { value: T; label: ReactNode; disabled?: boolean }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  className?: string;
  chipClassName?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn("flex flex-wrap gap-2", className)}>
      {options.map((o) => (
        <Chip
          key={String(o.value)}
          selected={o.value === value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className={chipClassName}
        >
          {o.label}
        </Chip>
      ))}
    </div>
  );
}

/** Fila de pastillas con selección múltiple. */
export function MultiChipGroup<T extends string>({
  options,
  value,
  onChange,
  label,
  max,
  className,
}: {
  options: readonly { value: T; label: ReactNode }[];
  value: readonly T[];
  onChange: (v: T[]) => void;
  label: string;
  max?: number;
  className?: string;
}) {
  const toggle = (v: T) => {
    if (value.includes(v)) onChange(value.filter((x) => x !== v));
    else if (!max || value.length < max) onChange([...value, v]);
  };
  return (
    <div role="group" aria-label={label} className={cn("flex flex-wrap gap-2", className)}>
      {options.map((o) => (
        <Chip key={o.value} selected={value.includes(o.value)} onClick={() => toggle(o.value)}>
          {o.label}
        </Chip>
      ))}
    </div>
  );
}

/**
 * Interruptor de 2–3 opciones en una caja (modo de la herramienta, filtros del
 * historial). La opción activa lleva superficie `overlay` y, en el modo `bar`,
 * la barra carmesí de "pestaña activa" debajo.
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  bar,
  size = "md",
  className,
}: {
  options: readonly { value: T; label: ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  /** Barra carmesí bajo la opción activa (el modo principal de una tool). */
  bar?: boolean;
  /** `sm`: tres opciones en un panel angosto. */
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn("flex gap-1 rounded-card border border-line bg-canvas p-1", className)}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "relative flex min-h-10 flex-1 items-center justify-center rounded-control py-2 text-center font-bold leading-tight tnum",
              size === "sm" ? "px-1.5 text-small" : "px-3 text-ui",
              "transition-colors duration-200 ease-brand",
              active ? "bg-overlay text-ink" : "text-ink-subtle hover:text-ink",
            )}
          >
            {o.label}
            {bar && active && (
              <span aria-hidden className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-action" />
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Tarjeta-radio con título y descripción (nivel de conciencia, ángulo). */
export function RadioCard({
  name,
  checked,
  onChange,
  title,
  description,
}: {
  name: string;
  checked: boolean;
  onChange: () => void;
  title: ReactNode;
  description?: ReactNode;
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer gap-3 rounded-control border p-4 transition-colors duration-200 ease-brand",
        "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-action-text",
        checked ? "border-line-focus bg-raised" : "border-line hover:border-line-strong",
      )}
    >
      <input type="radio" name={name} checked={checked} onChange={onChange} className="sr-only" />
      <span
        aria-hidden
        className={cn(
          "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2",
          checked ? "border-action-text" : "border-ink-faint",
        )}
      >
        {checked && <span className="h-2.5 w-2.5 rounded-full bg-action-text" />}
      </span>
      <span className="flex flex-col gap-0.5">
        <span className="text-ui font-bold text-ink">{title}</span>
        {description && <span className="text-small text-ink-muted">{description}</span>}
      </span>
    </label>
  );
}
