"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button, Card, Skeleton, StatusLine } from "@/components/ds";
import { useHub } from "@/lib/client/HubProvider";
import { useAsync } from "@/lib/client/hooks";
import { pct } from "@/lib/client/format";
import type { HistoryEntry, HistoryPort, ToolSlug } from "@/lib/client/types";
import { getToolBySlug, sessionHref } from "@/lib/tools";
import { toolIcon } from "@/lib/tool-icons";

/** El mismo umbral que marca la calculadora (y la ficha activa). */
const MARGEN_META = 30;

type Fila = { slug: ToolSlug; port: HistoryPort };

/**
 * "Tu producto en cada herramienta": lo último de la ficha activa en cada una, para seguir donde
 * quedó. Lee los MISMOS historiales que cada herramienta (`history.list("ficha")`), así que dice lo
 * mismo que su panel de historial.
 */
export function Herramientas() {
  const { ports, ficha, pulse } = useHub();
  const fichaId = ficha?.id ?? null;
  const filas: Fila[] = [
    { slug: "generador-branding", port: ports.branding.history },
    { slug: "generador-anuncios", port: ports.anuncios.history },
    { slug: "generador-video-ads", port: ports.video.history },
    { slug: "generador-landing", port: ports.landing.history },
    { slug: "clonador-product-page", port: ports.clonador.history },
    { slug: "calculadora-costos", port: ports.calculadora.history },
  ];
  const q = useAsync(
    async () =>
      Promise.all(filas.map((f) => (fichaId ? f.port.list("ficha", fichaId).then((l) => l[0] ?? null, () => undefined) : Promise.resolve(null)))),
    [fichaId, pulse],
  );
  if (!ficha) return null;

  return (
    <section aria-labelledby="herramientas-t" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id="herramientas-t" className="m-0 text-h3">
          Tu producto en cada herramienta
        </h2>
        <p className="text-ui text-ink-muted">Lo último de esta ficha en cada una, para seguir donde quedaste.</p>
      </div>
      <Card pad="none" className="px-5 py-1">
        <ul className="m-0 flex list-none flex-col p-0">
          {filas.map((f, i) => {
            const tool = getToolBySlug(f.slug);
            const Icon = toolIcon(tool?.icon ?? "");
            const e = q.data?.[i];
            return (
              <li key={f.slug} className="grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-4 border-t border-line-soft py-3.5 first:border-t-0">
                <span className="flex h-11 w-11 items-center justify-center rounded-control border border-line-strong bg-panel">
                  <Icon className="h-5 w-5 text-action-text" aria-hidden />
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-ui font-bold text-ink">{tool?.navLabel ?? f.slug}</span>
                  <Estado entry={e} slug={f.slug} margen={ficha.margen} cargando={q.loading && !q.data} />
                </span>
                <Button size="sm" variant="ghost" href={e ? sessionHref(f.slug, e.id) : `/tools/${f.slug}`} className="max-sm:h-11">
                  {e ? "Abrir" : "Empezar"}
                </Button>
              </li>
            );
          })}
        </ul>
      </Card>
      <Link
        href="/tools/buscador-productos"
        className="inline-flex min-h-11 items-center gap-1.5 self-start text-ui font-bold text-action-text no-underline hover:text-ink"
      >
        Buscar otro producto ganador
        <ArrowRight className="h-4 w-4" aria-hidden />
      </Link>
    </section>
  );
}

function Estado({ entry, slug, margen, cargando }: { entry: HistoryEntry | null | undefined; slug: ToolSlug; margen: number | null; cargando: boolean }) {
  if (cargando) return <Skeleton className="h-4 w-48" />;
  if (entry === undefined) return <span className="text-small text-ink-subtle">No pudimos leer su historial.</span>;
  if (slug === "calculadora-costos" && margen !== null) {
    return (
      <StatusLine tone={margen < MARGEN_META ? "warning" : "success"}>
        Margen {pct(margen)}
        {margen < MARGEN_META ? ` · bajo el ${pct(MARGEN_META, 0)} recomendado` : ""}
      </StatusLine>
    );
  }
  if (!entry) return <span className="text-small text-ink-subtle">Todavía no empezaste con esta ficha.</span>;
  return (
    <StatusLine tone={entry.estado.tone}>
      <span className="truncate">
        {entry.titulo} · {entry.estado.texto}
      </span>
    </StatusLine>
  );
}
