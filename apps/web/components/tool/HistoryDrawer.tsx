"use client";

import { useState, type ReactNode } from "react";
import { Calculator, Copy, Download, Pencil, Play, Tag, Trash2, ExternalLink } from "lucide-react";
import { Button, Drawer, DrawerGroup, Menu, Segmented, Skeleton, StatusLine } from "@/components/ds";
import { useHub } from "@/lib/client/HubProvider";
import { useAction, useAsync } from "@/lib/client/hooks";
import { groupByDay, hora } from "@/lib/client/format";
import type { HistoryEntry, HistoryPort, HistoryScope, Thumb } from "@/lib/client/types";
import { cn } from "@/lib/utils";

const ACTION_ICON: Record<string, ReactNode> = {
  copy: <Copy className="h-4 w-4" />,
  edit: <Pencil className="h-4 w-4" />,
  download: <Download className="h-4 w-4" />,
  trash: <Trash2 className="h-4 w-4" />,
  open: <ExternalLink className="h-4 w-4" />,
};

function ThumbView({ thumb }: { thumb?: Thumb }) {
  const box = "flex h-16 w-14 shrink-0 items-center justify-center overflow-hidden rounded-chip border border-line";
  if (!thumb) return <span className={cn(box, "bg-overlay")} aria-hidden />;
  switch (thumb.kind) {
    case "image":
      // eslint-disable-next-line @next/next/no-img-element
      return <img src={thumb.src} alt={thumb.alt ?? ""} className={cn(box, "object-cover")} />;
    case "stripes":
      return (
        <span className={cn(box, "flex-col justify-stretch gap-0.5 bg-ink p-1")} aria-hidden>
          {thumb.colors.map((c, i) => (
            <span key={i} className="w-full flex-1 rounded-[2px]" style={{ background: c }} />
          ))}
        </span>
      );
    case "swatch":
      return (
        <span
          className={cn(box, "h-14 w-14 font-[Poppins] text-h3 font-semibold")}
          style={{ background: thumb.bg, color: thumb.fg }}
          aria-hidden
        >
          {thumb.letter}
        </span>
      );
    case "video":
      return (
        <span className={cn(box, thumb.ready ? "bg-success-deep" : "bg-overlay")} aria-hidden>
          <Play className="h-4 w-4 text-ink" />
        </span>
      );
    case "icon":
      return (
        <span className={cn(box, "h-12 w-12 bg-overlay")} aria-hidden>
          {thumb.icon === "calculator" ? <Calculator className="h-4 w-4 text-action-text" /> : <Tag className="h-4 w-4 text-ink-subtle" />}
        </span>
      );
  }
}

function Entry({
  e,
  active,
  onRun,
  onOpen,
}: {
  e: HistoryEntry;
  active?: boolean;
  onRun: (actionId: string) => void;
  onOpen?: () => void;
}) {
  return (
    <article
      className={cn(
        "group relative flex gap-4 rounded-card p-3 transition-colors duration-200 ease-brand",
        active ? "bg-raised" : "hover:bg-veil",
      )}
    >
      <ThumbView thumb={e.thumb} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h4 className="m-0 font-[Lato] text-body font-bold leading-snug text-ink">
          {onOpen ? (
            <button type="button" onClick={onOpen} className="text-left after:absolute after:inset-0 after:content-['']">
              {e.titulo}
            </button>
          ) : (
            e.titulo
          )}
        </h4>
        <p className="text-small text-ink-subtle tnum">
          {e.detalle} · {hora(e.at)}
        </p>
        <StatusLine tone={e.estado.tone === "neutral" ? "pending" : e.estado.tone} size="small">
          {e.estado.texto}
        </StatusLine>
        {e.cta && (
          <Button size="sm" variant="secondary" className="relative z-10 mt-1 self-start" onClick={() => onRun(e.cta!.id)}>
            {e.cta.label}
          </Button>
        )}
      </div>
      {e.acciones && e.acciones.length > 0 && (
        <div className="relative z-10 -mr-1 -mt-1">
          <Menu
            label={`Acciones de ${e.titulo}`}
            items={e.acciones.map((a) => ({
              label: a.label,
              danger: a.danger,
              icon: a.icon ? ACTION_ICON[a.icon] : undefined,
              onSelect: () => onRun(a.id),
            }))}
          />
        </div>
      )}
    </article>
  );
}

/**
 * Historial de una herramienta en panel lateral: por ficha o todas, agrupado
 * por día, con acciones por entrada. Forma única para las cinco herramientas.
 */
export function HistoryDrawer({
  open,
  onClose,
  title,
  port,
  activeId,
  onOpenEntry,
}: {
  open: boolean;
  onClose: () => void;
  /** "Historial de anuncios" */
  title: string;
  port: HistoryPort;
  /** La entrada abierta en la vista (se resalta). */
  activeId?: string | null;
  /** Abrir una entrada en la vista. Sin esto, las entradas no son clicables. */
  onOpenEntry?: (e: HistoryEntry) => void;
}) {
  const { ficha, pulse } = useHub();
  const [scope, setScope] = useState<HistoryScope>("ficha");
  const fichaId = ficha?.id ?? null;
  const list = useAsync(() => port.list(scope, fichaId), [port, scope, fichaId, pulse], { enabled: open });
  const summary = useAsync(() => port.summary(fichaId), [port, fichaId, pulse], { enabled: open });
  const run = useAction(async (entryId: string, actionId: string) => {
    await port.run(entryId, actionId);
    await list.reload();
    await summary.reload();
  });

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={title}
      toolbar={
        <Segmented
          label="Qué historial ver"
          value={scope}
          onChange={setScope}
          options={[
            { value: "ficha", label: ficha?.nombre ?? "Esta ficha" },
            { value: "todas", label: "Todas las fichas" },
          ]}
        />
      }
      footer={
        summary.data ? (
          <div className="flex flex-col gap-1">
            <p>{summary.data}</p>
            <a href="/dashboard" className="font-bold text-action-text no-underline hover:text-ink">
              Ver todo lo de esta ficha
            </a>
          </div>
        ) : undefined
      }
    >
      {run.error && <p className="px-3 pb-3 text-small text-danger">{run.error}</p>}
      {list.loading && !list.data ? (
        <div className="flex flex-col gap-3 px-3">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      ) : list.error ? (
        <div className="flex flex-col items-start gap-3 px-3">
          <StatusLine tone="danger">No pudimos cargar el historial. Vuelve a intentarlo.</StatusLine>
          <Button size="sm" onClick={() => list.reload()}>
            Reintentar
          </Button>
        </div>
      ) : list.data && list.data.length === 0 ? (
        <p className="px-3 text-ui text-ink-muted">Todavía no hay nada acá. Lo que generes aparece en este panel.</p>
      ) : (
        groupByDay(list.data ?? []).map((g) => (
          <DrawerGroup key={g.label} label={g.label}>
            {g.items.map((e) => (
              <Entry
                key={e.id}
                e={e}
                active={e.id === activeId}
                onRun={(a) => void run.run(e.id, a)}
                onOpen={onOpenEntry ? () => onOpenEntry(e) : undefined}
              />
            ))}
          </DrawerGroup>
        ))
      )}
    </Drawer>
  );
}
