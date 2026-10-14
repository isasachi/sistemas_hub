"use client";

import Link from "next/link";
import { useState } from "react";
import { Calculator, Play, RotateCcw, Tag } from "lucide-react";
import { Button, Segmented, SectionLabel, Skeleton, StatusLine } from "@/components/ds";
import { useHub } from "@/lib/client/HubProvider";
import { useAsync } from "@/lib/client/hooks";
import { groupByDay, hace } from "@/lib/client/format";
import type { HistoryEntry, HistoryPort, HistoryScope, Thumb } from "@/lib/client/types";
import { getToolBySlug, sessionHref } from "@/lib/tools";
import { cn } from "@/lib/utils";

/** Cuántas entradas muestra el inicio. El resto vive en el historial de cada herramienta. */
const MAX = 8;

/** Miniatura chica. Los colores de `stripes`/`swatch` son de la marca del cliente: llegan como datos. */
function MiniThumb({ thumb }: { thumb?: Thumb }) {
  const box = "flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-chip border border-line";
  if (!thumb) return <span className={cn(box, "bg-overlay")} aria-hidden />;
  switch (thumb.kind) {
    case "image":
      // eslint-disable-next-line @next/next/no-img-element
      return <img src={thumb.src} alt="" className={cn(box, "object-cover")} />;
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
        <span className={cn(box, "font-[Poppins] text-h3 font-semibold")} style={{ background: thumb.bg, color: thumb.fg }} aria-hidden>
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
        <span className={cn(box, "bg-overlay")} aria-hidden>
          {thumb.icon === "calculator" ? <Calculator className="h-4 w-4 text-action-text" /> : <Tag className="h-4 w-4 text-ink-subtle" />}
        </span>
      );
  }
}

function Row({ e }: { e: HistoryEntry }) {
  const tool = getToolBySlug(e.tool);
  return (
    <li>
      <Link
        href={sessionHref(e.tool, e.id)}
        className="flex gap-3 rounded-card p-3 no-underline transition-colors duration-200 ease-brand hover:bg-veil"
      >
        <MiniThumb thumb={e.thumb} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-ui font-bold text-ink">{e.titulo}</span>
          <span className="truncate text-small text-ink-subtle tnum">
            {tool?.navLabel ?? e.tool} · {hace(e.at)}
          </span>
          <StatusLine tone={e.estado.tone} size="caption">
            {e.estado.texto}
          </StatusLine>
        </span>
      </Link>
    </li>
  );
}

/**
 * "Lo último que hiciste": junta los historiales de las herramientas que
 * guardan sesiones. Si una falla, las demás se muestran igual; solo si fallan
 * todas se avisa.
 */
export function RecentActivity() {
  const { ports, ficha, fichasLoading, pulse } = useHub();
  const [scope, setScope] = useState<HistoryScope>("ficha");
  const fichaId = ficha?.id ?? null;
  // Sin ficha no hay "esta ficha": se muestra todo.
  const efectivo: HistoryScope = fichaId ? scope : "todas";

  const fuentes: HistoryPort[] = [
    ports.anuncios.history,
    ports.video.history,
    ports.branding.history,
    ports.landing.history,
    ports.calculadora.history,
  ];

  const q = useAsync(
    async () => {
      const res = await Promise.allSettled(fuentes.map((h) => h.list(efectivo, fichaId)));
      const ok = res.filter((r): r is PromiseFulfilledResult<HistoryEntry[]> => r.status === "fulfilled");
      if (ok.length === 0 && res.length > 0) throw new Error("sin historial");
      return ok
        .flatMap((r) => r.value)
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, MAX);
    },
    [efectivo, fichaId, pulse],
    { enabled: !fichasLoading },
  );

  const grupos = q.data ? groupByDay(q.data) : [];

  return (
    <section aria-labelledby="lo-ultimo" className="flex flex-col gap-4">
      <h2 id="lo-ultimo" className="m-0 text-h3">
        Lo último que hiciste
      </h2>

      {fichaId && (
        <Segmented
          label="Qué actividad mostrar"
          size="sm"
          value={scope}
          onChange={setScope}
          options={[
            { value: "ficha", label: ficha?.nombre ?? "Esta ficha" },
            { value: "todas", label: "Todas las fichas" },
          ]}
        />
      )}

      {q.loading && !q.data ? (
        <div className="flex flex-col gap-3" aria-busy>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[72px] w-full" />
          ))}
        </div>
      ) : q.error ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-card border border-line bg-raised p-5">
          <StatusLine tone="danger" size="ui" className="font-bold">
            No pudimos cargar tu actividad
          </StatusLine>
          <p className="text-small text-ink-muted">Tus trabajos siguen guardados. Vuelve a intentarlo en un momento.</p>
          <Button variant="ghost" size="sm" icon={<RotateCcw className="h-4 w-4" aria-hidden />} onClick={() => void q.reload()}>
            Reintentar
          </Button>
        </div>
      ) : grupos.length === 0 ? (
        <div className="flex flex-col gap-2 rounded-card border border-dashed border-line-strong p-5">
          <p className="text-ui font-bold text-ink">
            {efectivo === "ficha" ? "Todavía no generaste nada para esta ficha" : "Todavía no generaste nada"}
          </p>
          <p className="text-small text-ink-muted">
            Lo que generes con Anuncios, Video ads, Branding, Landing pages o la calculadora aparece acá para retomarlo.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {grupos.map((g) => (
            <div key={g.label} className="flex flex-col gap-1">
              <SectionLabel as="h3" className="px-3">
                {g.label}
              </SectionLabel>
              <ul className="m-0 flex list-none flex-col p-0">
                {g.items.map((e) => (
                  <Row key={`${e.tool}-${e.id}`} e={e} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
