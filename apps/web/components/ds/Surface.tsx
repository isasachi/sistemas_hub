import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Clock, Info, Check, XCircle, BadgeCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { Spinner } from "./Spinner";

// Superficies, textos y estados del sistema.

/** Card: superficie `raised` separada del fondo por hairline, no por tono. */
export function Card({
  className,
  leak,
  pad = "md",
  ...rest
}: ComponentPropsWithoutRef<"div"> & { leak?: boolean; pad?: "none" | "sm" | "md" | "lg" }) {
  return (
    <div
      className={cn(
        "rounded-card border border-line bg-raised",
        leak && "ds-leak",
        pad === "sm" && "p-4",
        pad === "md" && "p-5",
        pad === "lg" && "p-6 md:p-8",
        className,
      )}
      {...rest}
    />
  );
}

/** Panel grande (plan de render, dirección de marca). */
export function Panel({ className, ...rest }: ComponentPropsWithoutRef<"section">) {
  return <section className={cn("rounded-panel border border-line bg-raised p-6 md:p-8", className)} {...rest} />;
}

/** Eyebrow de prestigio: el único lugar donde aparece ✦. */
export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cn("text-label font-bold uppercase tracking-[0.14em] text-prestige", className)}>
      <span aria-hidden>✦ </span>
      {children}
    </p>
  );
}

/** Encabezado de sección dentro del área de resultados, con acción a la derecha. */
export function SectionHeader({
  title,
  action,
  as: Tag = "h2",
  className,
}: {
  title: ReactNode;
  action?: ReactNode;
  as?: "h2" | "h3";
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-3", className)}>
      <Tag className={cn("m-0", Tag === "h2" ? "text-h2" : "text-h3")}>{title}</Tag>
      {action}
    </div>
  );
}

export type Tone = "success" | "warning" | "danger" | "info" | "neutral" | "pending";

const TONE_TEXT: Record<Tone, string> = {
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
  info: "text-info",
  neutral: "text-ink-subtle",
  pending: "text-ink-subtle",
};

const TONE_ICON: Record<Tone, ReactNode> = {
  success: <Check className="h-4 w-4 shrink-0" aria-hidden />,
  warning: <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />,
  danger: <XCircle className="h-4 w-4 shrink-0" aria-hidden />,
  info: <Spinner className="h-4 w-4" />,
  neutral: <Clock className="h-4 w-4 shrink-0" aria-hidden />,
  pending: <Clock className="h-4 w-4 shrink-0" aria-hidden />,
};

/**
 * Línea de estado: icono + palabra, siempre juntos. Los estados no son colores
 * de marca y nunca van solos.
 */
export function StatusLine({
  tone,
  children,
  className,
  icon,
  size = "small",
}: {
  tone: Tone;
  children: ReactNode;
  className?: string;
  icon?: ReactNode;
  size?: "small" | "ui" | "caption";
}) {
  return (
    <p
      className={cn(
        "flex items-start gap-1.5 tnum",
        size === "small" && "text-small",
        size === "ui" && "text-ui",
        size === "caption" && "text-caption",
        TONE_TEXT[tone],
        className,
      )}
    >
      <span className="mt-[0.15em]">{icon ?? TONE_ICON[tone]}</span>
      <span>{children}</span>
    </p>
  );
}

/** Sello "Verificado". */
export function VerifiedBadge({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 text-small font-bold text-success", className)}>
      <BadgeCheck className="h-4 w-4" aria-hidden />
      Verificado
    </span>
  );
}

/** Aviso en caja: qué pasó y qué hacer. */
export function Notice({
  tone = "info",
  title,
  children,
  action,
  className,
}: {
  tone?: "info" | "warning" | "danger" | "success";
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const Icon = tone === "info" ? Info : tone === "success" ? CheckCircle2 : AlertTriangle;
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn(
        "flex flex-col gap-4 rounded-card border border-line bg-raised p-5 sm:flex-row sm:items-start",
        className,
      )}
    >
      <Icon className={cn("h-5 w-5 shrink-0", TONE_TEXT[tone])} aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className={cn("text-ui font-bold", tone === "info" ? "text-ink" : TONE_TEXT[tone])}>{title}</p>
        {children && <div className="text-ui text-ink-muted">{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** Barra fina de proporción (anuncios, peso en costos, límites). */
export function Meter({
  value,
  max = 1,
  tone = "neutral",
  marker,
  className,
  label,
}: {
  value: number;
  max?: number;
  tone?: "neutral" | "success" | "warning" | "danger";
  /** Posición de una marca vertical (el límite o la meta), en la misma escala. */
  marker?: number;
  className?: string;
  label?: string;
}) {
  const pct = Math.max(0, Math.min(100, (value / (max || 1)) * 100));
  const mk = marker !== undefined ? Math.max(0, Math.min(100, (marker / (max || 1)) * 100)) : null;
  return (
    <div
      role={label ? "meter" : undefined}
      aria-label={label}
      aria-valuenow={label ? value : undefined}
      aria-valuemin={label ? 0 : undefined}
      aria-valuemax={label ? max : undefined}
      className={cn("relative h-1.5 w-full rounded-full bg-overlay", className)}
    >
      <div
        className={cn(
          "h-full rounded-full",
          tone === "neutral" && "bg-ink-subtle",
          tone === "success" && "bg-success",
          tone === "warning" && "bg-warning",
          tone === "danger" && "bg-danger",
        )}
        style={{ width: `${pct}%` }}
      />
      {mk !== null && (
        <span aria-hidden className="absolute -top-1 h-3.5 w-0.5 rounded-full bg-ink" style={{ left: `calc(${mk}% - 1px)` }} />
      )}
    </div>
  );
}

/** Bloque de carga. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("ds-shimmer rounded-control", className)} />;
}

/** Estado vacío / bloqueado / error: título, explicación, acciones. */
export function EmptyState({
  eyebrow,
  title,
  children,
  actions,
  className,
  titleTone,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  className?: string;
  titleTone?: "danger";
}) {
  return (
    <div className={cn("flex min-h-[320px] flex-col justify-center gap-4 rounded-panel border border-line bg-raised p-8 md:p-10", className)}>
      {eyebrow}
      <h2 className={cn("m-0 max-w-[30ch] text-h2", titleTone === "danger" && "flex items-center gap-2 text-h3 font-[Lato] font-bold text-danger")}>
        {titleTone === "danger" && <AlertTriangle className="h-6 w-6" aria-hidden />}
        {title}
      </h2>
      {children && <div className="max-w-[60ch] text-body text-ink-muted">{children}</div>}
      {actions && <div className="flex flex-wrap gap-3 pt-1">{actions}</div>}
    </div>
  );
}

/** Lista de pares etiqueta → valor separados por hairline. */
export function StatList({ items, className }: { items: { label: ReactNode; value: ReactNode }[]; className?: string }) {
  return (
    <dl className={cn("flex flex-col", className)}>
      {items.map((it, i) => (
        <div key={i} className="flex items-baseline justify-between gap-4 border-b border-line py-3.5 last:border-b-0">
          <dt className="text-ui text-ink-subtle">{it.label}</dt>
          <dd className="m-0 text-body font-bold text-ink tnum">{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}
