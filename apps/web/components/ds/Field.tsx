"use client";

import { ChevronDown } from "lucide-react";
import {
  forwardRef,
  useId,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";

// Campos del sistema. Un campo se identifica por su label y su foco, no por el
// borde (`line` es decorativo, 1.2:1).

const FIELD =
  "w-full rounded-control border border-line-strong bg-canvas text-ui text-ink placeholder:text-ink-faint " +
  "transition-[border-color,box-shadow] duration-200 ease-brand hover:border-line-focus " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action-text focus-visible:border-line-focus " +
  "disabled:opacity-50";

/** Label de sección: mayúsculas por estilo, escrito en minúscula en el código. */
export function SectionLabel({
  children,
  className,
  as: Tag = "p",
  htmlFor,
  id,
}: {
  children: ReactNode;
  className?: string;
  as?: "p" | "label" | "h2" | "h3" | "span" | "legend";
  htmlFor?: string;
  id?: string;
}) {
  return (
    <Tag
      id={id}
      {...(Tag === "label" ? { htmlFor } : {})}
      className={cn("text-label font-bold uppercase tracking-[0.14em] text-ink-subtle", className)}
    >
      {children}
    </Tag>
  );
}

/** Bloque label + control + ayuda. */
export function Field({
  label,
  hint,
  optional,
  children,
  className,
  htmlFor,
}: {
  label: ReactNode;
  hint?: ReactNode;
  optional?: boolean;
  children: ReactNode;
  className?: string;
  htmlFor?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <SectionLabel as="label" htmlFor={htmlFor}>
        {label}
        {optional && <span className="ml-1.5 normal-case tracking-normal font-normal text-ink-faint">(opcional)</span>}
      </SectionLabel>
      {children}
      {hint && <p className="text-small text-ink-subtle">{hint}</p>}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, ComponentPropsWithoutRef<"input">>(function Input(
  { className, ...rest },
  ref,
) {
  return <input ref={ref} className={cn(FIELD, "h-12 px-4", className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, ComponentPropsWithoutRef<"textarea">>(
  function Textarea({ className, rows = 3, ...rest }, ref) {
    return <textarea ref={ref} rows={rows} className={cn(FIELD, "resize-y px-4 py-3 leading-relaxed", className)} {...rest} />;
  },
);

/** `<select>` nativo con la piel del sistema: accesible y sin dependencia. */
export function Select<T extends string | number>({
  value,
  onChange,
  options,
  className,
  id,
  "aria-label": ariaLabel,
  disabled,
}: {
  value: T;
  onChange: (v: T) => void;
  options: readonly { value: T; label: string }[];
  className?: string;
  id?: string;
  "aria-label"?: string;
  disabled?: boolean;
}) {
  return (
    <div className={cn("relative", className)}>
      <select
        id={id}
        aria-label={ariaLabel}
        disabled={disabled}
        value={String(value)}
        onChange={(e) => {
          const hit = options.find((o) => String(o.value) === e.target.value);
          if (hit) onChange(hit.value);
        }}
        className={cn(FIELD, "h-12 appearance-none pl-4 pr-10")}
      >
        {options.map((o) => (
          <option key={String(o.value)} value={String(o.value)} className="bg-panel text-ink">
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle" />
    </div>
  );
}

/**
 * Casilla numérica alineada a la derecha, con prefijo (S/) o sufijo (%).
 * Es la celda de la calculadora: guarda el número y deja escribir libre.
 */
export function NumberCell({
  value,
  onChange,
  prefix,
  suffix,
  decimals = 2,
  label,
  className,
}: {
  value: number;
  onChange: (v: number) => void;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  /** aria-label: la celda no tiene label visible propio en la grilla. */
  label: string;
  className?: string;
}) {
  const id = useId();
  // Borrador mientras se escribe: si el input mostrara siempre el número, "1."
  // se volvería "1" al teclear y no habría forma de escribir decimales.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div
      className={cn(
        "flex h-10 items-center justify-end gap-1 rounded-chip border border-line-strong bg-canvas px-3 text-ui text-ink tnum",
        "transition-colors duration-200 ease-brand hover:border-line-focus",
        "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-action-text",
        className,
      )}
    >
      {prefix && <span aria-hidden>{prefix}</span>}
      <input
        id={id}
        aria-label={label}
        inputMode="decimal"
        className="w-full min-w-0 bg-transparent text-right outline-none"
        value={draft ?? formatInput(value, decimals)}
        onFocus={(e) => setDraft(e.target.value)}
        onBlur={() => setDraft(null)}
        onChange={(e) => {
          setDraft(e.target.value);
          const n = parseNumber(e.target.value);
          if (n !== null) onChange(n);
        }}
      />
      {suffix && <span aria-hidden>{suffix}</span>}
    </div>
  );
}

function formatInput(v: number, decimals: number) {
  if (!Number.isFinite(v)) return "";
  return Number.isInteger(v) && decimals === 0 ? String(v) : String(Number(v.toFixed(decimals)));
}

function parseNumber(s: string): number | null {
  const clean = s.replace(/[^\d.,-]/g, "").replace(",", ".");
  if (clean === "" || clean === "-") return 0;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}
