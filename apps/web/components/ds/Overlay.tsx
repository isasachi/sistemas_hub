"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { X, MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import { IconButton } from "./Button";

// Capas del sistema: panel lateral (historial, guardados), menú contextual y
// diálogo. Sin dependencia: Esc cierra, el foco entra al abrir y vuelve al
// disparador al cerrar.

function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
}

function useReturnFocus(open: boolean) {
  const prev = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (open) {
      prev.current = document.activeElement as HTMLElement | null;
      return () => prev.current?.focus?.();
    }
  }, [open]);
}

/**
 * Panel lateral derecho, bajo la barra superior. Cubre el borde del área de
 * resultados sin oscurecerla en escritorio (la vista sigue legible detrás); en
 * móvil ocupa toda la pantalla.
 */
export function Drawer({
  open,
  onClose,
  title,
  toolbar,
  footer,
  children,
  width = 460,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  /** Debajo del título: filtros del panel (Segmented). */
  toolbar?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  width?: number;
}) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  useEscape(open, onClose);
  useReturnFocus(open);
  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open]);

  if (!open) return null;
  return (
    <>
      <div aria-hidden className="ds-fade-in fixed inset-0 z-40 bg-scrim lg:hidden" onClick={onClose} />
      <aside
        role="dialog"
        aria-labelledby={titleId}
        className={cn(
          "ds-slide-in fixed bottom-0 right-0 z-50 flex w-full flex-col border-l border-line bg-panel shadow-lift",
          "top-0 lg:top-16",
        )}
        style={{ maxWidth: width }}
      >
        <div className="flex items-center justify-between gap-4 px-6 pt-6">
          <h2 id={titleId} className="m-0 text-h3">
            {title}
          </h2>
          <IconButton ref={closeRef} label="Cerrar panel" onClick={onClose}>
            <X className="h-4 w-4" />
          </IconButton>
        </div>
        {toolbar && <div className="px-6 pt-5">{toolbar}</div>}
        <div className="mt-5 min-h-0 flex-1 overflow-y-auto border-t border-line px-3 py-4">{children}</div>
        {footer && <div className="border-t border-line px-6 py-5 text-small text-ink-subtle">{footer}</div>}
      </aside>
    </>
  );
}

/** Grupo con título de fecha dentro de un Drawer (HOY, AYER…). */
export function DrawerGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1 pb-4">
      <h3 className="m-0 px-3 py-2 font-[Lato] text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">{label}</h3>
      {children}
    </section>
  );
}

export type MenuItem = {
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
};

/** Menú contextual "…" con lista de acciones. */
export function Menu({
  items,
  label = "Más acciones",
  trigger,
  align = "end",
}: {
  items: MenuItem[];
  label?: string;
  trigger?: ReactNode;
  align?: "start" | "end";
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useEscape(open, close);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    listRef.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const nodes = Array.from(listRef.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? []);
    const i = nodes.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "ArrowDown" ? (i + 1) % nodes.length : (i - 1 + nodes.length) % nodes.length;
    nodes[next]?.focus();
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "inline-flex h-10 w-10 items-center justify-center rounded-control text-ink-subtle transition-colors duration-200 ease-brand hover:bg-veil hover:text-ink",
          open && "border border-line-strong bg-overlay text-ink",
        )}
      >
        {trigger ?? <MoreHorizontal className="h-5 w-5" />}
      </button>
      {open && (
        <div
          ref={listRef}
          role="menu"
          onKeyDown={onKeyDown}
          className={cn(
            "ds-fade-in absolute top-[calc(100%+6px)] z-50 min-w-[240px] rounded-control border border-line-strong bg-overlay p-1.5 shadow-lift",
            align === "end" ? "right-0" : "left-0",
          )}
        >
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                it.onSelect();
              }}
              className={cn(
                "flex w-full items-center gap-3 rounded-chip px-3 py-2.5 text-left text-ui transition-colors duration-200 ease-brand hover:bg-veil focus-visible:bg-veil",
                it.danger ? "text-danger" : "text-ink-head",
              )}
            >
              {it.icon && <span className={cn("shrink-0", it.danger ? "text-danger" : "text-ink-subtle")}>{it.icon}</span>}
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Popover anclado a un disparador (ficha activa, trabajos en curso). */
export function Popover({
  open,
  onClose,
  anchorRef,
  children,
  className,
  align = "start",
}: {
  open: boolean;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLElement | null>;
  children: ReactNode;
  className?: string;
  align?: "start" | "end";
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEscape(open, onClose);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchorRef.current?.contains(t)) return;
      onClose();
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open, onClose, anchorRef]);
  if (!open) return null;
  return (
    <div
      ref={ref}
      className={cn(
        "ds-fade-in absolute top-[calc(100%+8px)] z-50 rounded-card border border-line-strong bg-overlay p-2 shadow-lift",
        align === "end" ? "right-0" : "left-0",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Diálogo modal centrado (editar ficha, renombrar). */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  width = 560,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  const titleId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEscape(open, onClose);
  useReturnFocus(open);
  useEffect(() => {
    if (!open) return;
    const first = boxRef.current?.querySelector<HTMLElement>("input, textarea, select, button:not([data-close])");
    first?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  if (!open || !mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-6">
      <div aria-hidden className="ds-fade-in absolute inset-0 bg-scrim backdrop-blur-[2px]" onClick={onClose} />
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="ds-fade-in relative flex max-h-[92vh] w-full flex-col rounded-t-panel border border-line-strong bg-panel shadow-modal sm:rounded-panel"
        style={{ maxWidth: width }}
      >
        <div className="flex items-start justify-between gap-4 px-6 pt-6">
          <div className="flex flex-col gap-1">
            <h2 id={titleId} className="m-0 text-h3">
              {title}
            </h2>
            {description && <p className="text-ui text-ink-muted">{description}</p>}
          </div>
          <IconButton label="Cerrar" data-close onClick={onClose}>
            <X className="h-4 w-4" />
          </IconButton>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-3 border-t border-line px-6 py-4">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
