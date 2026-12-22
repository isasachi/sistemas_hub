"use client";

import { useState, type ReactNode } from "react";
import { History, RotateCcw } from "lucide-react";
import { fotoDelProducto, fotoPropia } from "@ph/shared";
import { Button, Card, Dialog, SectionLabel, Spinner, StatusLine } from "@/components/ds";
import { useHub } from "@/lib/client/HubProvider";
import { requisitosDe } from "@/lib/client/requisitos";
import type { ToolSlug } from "@/lib/client/types";
import { cn } from "@/lib/utils";

/**
 * Esqueleto de una herramienta: panel angosto de entrada a la izquierda y el
 * área de resultados, que manda (≥ 60 % del ancho en escritorio). En móvil el
 * panel va arriba y los resultados debajo.
 */
export function ToolLayout({
  panel,
  children,
  panelWidth = 360,
  panelLabel = "Configuración",
}: {
  panel: ReactNode;
  children: ReactNode;
  panelWidth?: number;
  panelLabel?: string;
}) {
  return (
    <div
      className="flex min-h-[calc(100vh-64px)] flex-col xl:grid"
      style={{ gridTemplateColumns: `${panelWidth}px minmax(0, 1fr)` }}
    >
      <aside
        aria-label={panelLabel}
        className="border-b border-line bg-panel px-4 py-6 sm:px-6 xl:sticky xl:top-16 xl:h-[calc(100vh-64px)] xl:overflow-y-auto xl:border-b-0 xl:border-r xl:py-8"
      >
        <div className="flex flex-col gap-7">{panel}</div>
      </aside>
      <div className="min-w-0 px-4 py-8 sm:px-6 xl:px-10 xl:py-10">{children}</div>
    </div>
  );
}

/** Título de la herramienta, subtítulo de estado y acciones a la derecha. */
export function ToolHeader({
  title,
  subtitle,
  actions,
  className,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("mb-8 flex flex-col gap-4 md:flex-row md:items-start md:justify-between", className)}>
      <div className="flex min-w-0 flex-col gap-2">
        <h1 className="m-0 text-h2 tracking-[-0.02em] sm:text-h1">{title}</h1>
        {subtitle && <p className="max-w-[68ch] text-body text-ink-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-3">{actions}</div>}
    </header>
  );
}

/** Botón "Historial 5" / "Guardados 5". */
export function HistoryButton({
  count,
  onClick,
  label = "Historial",
  icon,
  expanded,
}: {
  count?: number;
  onClick: () => void;
  label?: string;
  icon?: ReactNode;
  expanded?: boolean;
}) {
  return (
    <Button
      variant="ghost"
      size="lg"
      onClick={onClick}
      aria-expanded={expanded}
      icon={icon ?? <History className="h-4 w-4" aria-hidden />}
      trailingIcon={
        count !== undefined ? (
          <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-overlay px-1.5 text-caption text-ink-muted tnum">
            {count}
          </span>
        ) : undefined
      }
    >
      {label}
    </Button>
  );
}

/** Botón "Rehacer" con diálogo de confirmación para borrar la sesión actual y empezar de cero. */
export function RehacerButton({
  onConfirm,
  disabled,
  title = "¿Borrar y empezar de cero?",
  description = "Se eliminará esta sesión del historial y volverás al estado inicial. Los créditos usados no se devuelven.",
  confirmLabel = "Borrar y empezar de cero",
}: {
  onConfirm: () => Promise<void> | void;
  disabled?: boolean;
  title?: string;
  description?: string;
  confirmLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirmar = async () => {
    setPending(true);
    setError(null);
    try {
      await onConfirm();
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos borrar esta sesión. Vuelve a intentarlo.");
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <Button
        variant="ghost"
        size="lg"
        disabled={disabled}
        icon={<RotateCcw className="h-4 w-4" aria-hidden />}
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        Rehacer
      </Button>
      <Dialog
        open={open}
        onClose={() => {
          if (!pending) setOpen(false);
        }}
        title={title}
        description={description}
        footer={
          <>
            <Button variant="ghost" disabled={pending} onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button variant="secondary" className="text-danger" loading={pending} onClick={() => void confirmar()}>
              {confirmLabel}
            </Button>
          </>
        }
      >
        {error ? <StatusLine tone="danger" size="small">{error}</StatusLine> : <span className="sr-only">Confirma para borrar y empezar de cero.</span>}
      </Dialog>
    </>
  );
}

/** Bloque del panel: label en mayúsculas + contenido. */
export function PanelSection({
  label,
  children,
  hint,
  id,
}: {
  label: ReactNode;
  children: ReactNode;
  hint?: ReactNode;
  id?: string;
}) {
  return (
    <section className="flex flex-col gap-3" aria-labelledby={id}>
      <SectionLabel as="h2" id={id}>
        {label}
      </SectionLabel>
      {children}
      {hint && <p className="text-small text-ink-subtle">{hint}</p>}
    </section>
  );
}

/**
 * El producto en el panel de una herramienta. No se pide: viene de la ficha
 * activa, y se edita ahí. Con `tool`, dice qué le falta a la ficha para esa
 * herramienta y cómo resolverlo (`requisitosDe`).
 */
export function FichaCard({ detalle, children, tool }: { detalle: string; children?: ReactNode; tool?: ToolSlug }) {
  const { ficha, abrirEditorFicha } = useHub();
  if (!ficha) {
    return (
      <Card pad="sm" className="flex flex-col gap-2">
        <p className="text-ui font-bold text-ink">Sin ficha activa</p>
        <p className="text-small text-ink-muted">Crea una ficha con los datos de tu producto. Todas las herramientas la usan.</p>
        <Button variant="link" className="self-start" onClick={() => abrirEditorFicha("new")}>
          Crear ficha
        </Button>
      </Card>
    );
  }
  // Anuncios genera también con la foto de la tienda; el resto muestra solo la del usuario.
  const foto = tool === "generador-anuncios" ? fotoDelProducto(ficha.fotos) : fotoPropia(ficha.fotos);
  const faltan = tool ? requisitosDe(tool, ficha) : [];
  return (
    <Card pad="sm" className="flex flex-col gap-1.5">
      <div className="flex items-center gap-3">
        {foto && (
          // eslint-disable-next-line @next/next/no-img-element -- URL de Storage
          <img src={foto.url} alt="" className="h-11 w-11 shrink-0 rounded-control border border-line object-cover" />
        )}
        <p className="min-w-0 text-ui font-bold text-ink">{ficha.nombre}</p>
      </div>
      <p className="text-small text-ink-muted">{detalle}</p>
      {ficha.tienda === "leyendo" && (
        <p className="flex items-center gap-2 text-small text-ink-subtle">
          <Spinner label="Leyendo" /> Completando desde la tienda del producto…
        </p>
      )}
      {faltan.map((r) => (
        <div key={r.id} className="mt-1 flex flex-col gap-2 rounded-control border border-line bg-raised p-3">
          <StatusLine tone="warning">{r.titulo}</StatusLine>
          <p className="text-small text-ink-muted">{r.detalle}</p>
          <div className="flex flex-wrap gap-2">
            {r.acciones.includes("branding") && (
              <Button size="sm" variant="secondary" href="/tools/generador-branding">
                Ir a Branding
              </Button>
            )}
            {r.acciones.includes("subir-foto") && (
              <Button size="sm" variant="ghost" onClick={() => abrirEditorFicha("edit")}>
                Subir una foto
              </Button>
            )}
          </div>
        </div>
      ))}
      {children}
      <Button variant="link" className="mt-1 self-start" onClick={() => abrirEditorFicha("edit")}>
        Editar ficha
      </Button>
    </Card>
  );
}

/** El botón que genera y su nota debajo ("Proponer los ángulos no gasta créditos."). */
export function GenerateBar({ children, note }: { children: ReactNode; note?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      {children}
      {note && <p className="text-center text-small text-ink-subtle">{note}</p>}
    </div>
  );
}

/**
 * Lugar de un resultado que todavía no está: "Generando · Anuncio 2 de este
 * ángulo" o "En cola". Mantiene el tamaño del resultado final para que la
 * grilla no salte cuando llega.
 */
export function PendingSlot({
  state,
  title,
  detail,
  className,
  progress,
}: {
  state: "generando" | "en_cola" | "sin_iniciar" | "error";
  title?: string;
  detail?: ReactNode;
  className?: string;
  /** 0–1: barra fina bajo el título (landing). */
  progress?: number;
}) {
  const t = title ?? (state === "generando" ? "Generando" : state === "en_cola" ? "En cola" : state === "error" ? "No se pudo generar" : "Sin iniciar");
  return (
    <div
      role="status"
      className={cn(
        "flex flex-col items-center justify-center gap-2 rounded-card border border-line p-6 text-center",
        state === "generando" ? "bg-raised" : "bg-panel",
        className,
      )}
    >
      {state === "generando" && <span aria-hidden className="ds-pulse mb-2 h-10 w-10 rounded-full bg-ink-faint" />}
      <p className={cn("text-ui font-bold", state === "error" ? "text-danger" : "text-ink")}>{t}</p>
      {progress !== undefined && (
        <div className="h-1 w-40 overflow-hidden rounded-full bg-overlay" aria-hidden>
          <div className="h-full rounded-full bg-ink-subtle transition-[width] duration-500" style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      )}
      {detail && <p className="max-w-[32ch] text-small text-ink-muted">{detail}</p>}
    </div>
  );
}

/** Marcador de imagen generada (los mocks no tienen imagen real). */
export function ImagePlaceholder({ label, className, tone = "light" }: { label: string; className?: string; tone?: "light" | "dark" }) {
  return (
    <div
      className={cn(
        "flex items-center justify-center rounded-control border border-dashed p-4 text-center text-caption",
        tone === "light" ? "border-preview-line bg-preview-paper text-preview-ink" : "border-line-strong bg-overlay text-ink-subtle",
        className,
      )}
    >
      {label}
    </div>
  );
}
