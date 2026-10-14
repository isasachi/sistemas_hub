"use client";

import { ChevronLeft, ChevronRight, Lock } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Pestañas grandes con subtítulo (rangos del buscador). La activa lleva la
 * barra carmesí debajo — es uno de los dos usos legítimos de `action` pleno.
 */
export function BigTabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  className,
}: {
  tabs: readonly { value: T; title: ReactNode; sub?: ReactNode; locked?: boolean }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={cn("grid border-b border-line", className)} style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
      {tabs.map((t, i) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.value)}
            className={cn(
              "relative flex min-w-0 flex-col items-start gap-1 px-3 py-4 text-left transition-colors duration-200 ease-brand sm:px-6",
              i > 0 && "border-l border-line",
              active ? "text-ink" : "text-ink-muted hover:text-ink",
            )}
          >
            <span className="flex items-center gap-1.5 text-ui font-bold sm:text-body">
              {t.locked && <Lock className="h-4 w-4 sm:hidden" aria-hidden />}
              {t.title}
            </span>
            {t.sub && (
              <span className="hidden items-center gap-1.5 text-small text-ink-subtle sm:flex">
                {t.locked && <Lock className="h-3.5 w-3.5" aria-hidden />}
                {t.sub}
              </span>
            )}
            {active && <span aria-hidden className="absolute inset-x-0 -bottom-px h-0.5 bg-action" />}
          </button>
        );
      })}
    </div>
  );
}

/** Paginación numérica compacta. */
export function Pagination({
  page,
  pages,
  onChange,
  className,
}: {
  page: number;
  pages: number;
  onChange: (p: number) => void;
  className?: string;
}) {
  if (pages <= 1) return null;
  const btn =
    "inline-flex h-10 min-w-10 items-center justify-center rounded-chip border px-3 text-ui font-bold tnum transition-colors duration-200 ease-brand disabled:pointer-events-none disabled:opacity-35";
  return (
    <nav aria-label="Paginación" className={cn("flex items-center gap-2", className)}>
      <button
        type="button"
        aria-label="Página anterior"
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
        className={cn(btn, "border-line-strong text-ink-subtle hover:text-ink")}
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      {Array.from({ length: pages }, (_, i) => i + 1).map((p) => (
        <button
          key={p}
          type="button"
          aria-current={p === page ? "page" : undefined}
          onClick={() => onChange(p)}
          className={cn(
            btn,
            p === page ? "border-line-focus bg-overlay text-ink" : "border-line-strong text-ink-muted hover:text-ink",
          )}
        >
          {p}
        </button>
      ))}
      <button
        type="button"
        aria-label="Página siguiente"
        disabled={page >= pages}
        onClick={() => onChange(page + 1)}
        className={cn(btn, "border-line-strong text-ink-subtle hover:text-ink")}
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </nav>
  );
}
