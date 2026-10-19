"use client";

import { useState } from "react";
import { Clock, Download, Play } from "lucide-react";
import { Button, Dialog, IconButton, Meter, SectionHeader, Skeleton, StatusLine } from "@/components/ds";
import type { ClipRender, VideoSesion } from "@/lib/client/ports";
import { cn } from "@/lib/utils";

const CARD = "relative flex aspect-[9/16] flex-col items-center justify-center gap-1.5 overflow-hidden rounded-card border p-3 text-center";

function ClipCard({
  n,
  c,
  lanzado,
  onPlay,
  onDescargar,
  onReintentar,
  reintentando,
}: {
  n: number;
  c: ClipRender;
  /** El render ya se lanzó: un clip "sin iniciar" quedó atascado y se puede reintentar. */
  lanzado: boolean;
  onPlay: () => void;
  onDescargar: () => void;
  onReintentar: () => void;
  reintentando: boolean;
}) {
  const titulo = <p className="text-ui font-bold text-ink">Clip {n}</p>;
  switch (c.estado) {
    case "sin_iniciar":
      return (
        <li className={cn(CARD, "border-line bg-overlay")}>
          {titulo}
          <p className="text-ui text-ink-muted">Sin iniciar</p>
          {lanzado && (
            <>
              <p className="text-caption text-ink-subtle">No llegó a arrancar.</p>
              <Button size="sm" variant="secondary" className="mt-1" onClick={onReintentar} loading={reintentando}>
                Reintentar este clip
              </Button>
            </>
          )}
        </li>
      );
    case "en_cola":
      return (
        <li className={cn(CARD, "border-line bg-overlay")}>
          {titulo}
          <StatusLine tone="pending" size="small" icon={<Clock className="h-4 w-4 shrink-0" aria-hidden />}>
            En cola
          </StatusLine>
        </li>
      );
    case "renderizando": {
      const pct = Math.round(c.progreso * 100);
      return (
        <li className={cn(CARD, "ds-shimmer border-line-strong bg-overlay")} aria-busy>
          {titulo}
          <StatusLine tone="info" size="small">
            Renderizando
          </StatusLine>
          <Meter value={c.progreso} className="mt-2 w-3/4" label={`Progreso del clip ${n}`} />
          <p className="text-caption text-ink-subtle tnum">{pct} %</p>
        </li>
      );
    }
    case "listo":
      return (
        <li className={cn(CARD, "border-line bg-success-deep")}>
          {/* Rehacer un clip bueno es otro render pagado en la cuenta de KIE del usuario: se dice en el botón. */}
          <Button
            size="sm"
            variant="ghost"
            className="absolute inset-x-2 top-2 bg-scrim"
            onClick={onReintentar}
            loading={reintentando}
            title="Se renderiza otra vez en tu cuenta de KIE"
          >
            Rehacer (otro render)
          </Button>
          <button
            type="button"
            onClick={onPlay}
            aria-label={`Ver el clip ${n}`}
            className="flex h-12 w-12 items-center justify-center rounded-full bg-scrim text-ink transition-transform duration-200 ease-brand hover:scale-105"
          >
            <Play className="h-5 w-5" aria-hidden />
          </button>
          <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-3 text-left">
            <div className="flex flex-col">
              {titulo}
              <StatusLine tone="success" size="caption">
                Listo
              </StatusLine>
            </div>
            <IconButton label={`Descargar el clip ${n}`} size="sm" onClick={onDescargar} className="bg-scrim">
              <Download className="h-4 w-4" />
            </IconButton>
          </div>
        </li>
      );
    case "error":
      return (
        <li className={cn(CARD, "border-line bg-overlay")}>
          {titulo}
          <StatusLine tone="danger" size="small">
            No se pudo renderizar
          </StatusLine>
          <p className="text-caption text-ink-subtle">{c.mensaje}</p>
          <Button size="sm" variant="secondary" className="mt-1" onClick={onReintentar} loading={reintentando}>
            Reintentar este clip
          </Button>
        </li>
      );
  }
}

const GRID = "m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-[repeat(auto-fill,minmax(132px,168px))]";

export function ClipsSkeleton({ n = 4 }: { n?: number }) {
  return (
    <section className="flex flex-col gap-4">
      <SectionHeader title="Clips" />
      <ul className={GRID} aria-hidden>
        {Array.from({ length: n }, (_, i) => (
          <li key={i}>
            <Skeleton className="aspect-[9/16] rounded-card" />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Clips({
  s,
  onReintentar,
  reintentando,
  onDescargar,
}: {
  s: VideoSesion;
  onReintentar: (n: number) => void;
  /** Número del clip que se está reintentando. */
  reintentando: number | null;
  onDescargar: (n: number) => void;
}) {
  const [viendo, setViendo] = useState<number | null>(null);
  const lanzado = s.estado === "renderizando" || s.estado === "listo" || s.estado === "parcial";
  const clipViendo = viendo !== null ? s.clips[viendo - 1] : null;
  return (
    <section className="flex flex-col gap-4" aria-labelledby="clips-titulo">
      <h2 id="clips-titulo" className="m-0 text-h2">
        Clips
      </h2>
      <ul className={GRID}>
        {s.clips.map((c, i) => (
          <ClipCard
            key={i}
            n={i + 1}
            c={c}
            lanzado={lanzado}
            onPlay={() => setViendo(i + 1)}
            onDescargar={() => onDescargar(i + 1)}
            onReintentar={() => onReintentar(i + 1)}
            reintentando={reintentando === i + 1}
          />
        ))}
      </ul>
      <Dialog open={viendo !== null} onClose={() => setViendo(null)} title={`Clip ${viendo ?? ""}`} width={420}>
        {clipViendo?.estado === "listo" && clipViendo.videoUrl ? (
          <video src={clipViendo.videoUrl} poster={clipViendo.posterUrl ?? undefined} controls autoPlay className="aspect-[9/16] w-full rounded-control bg-canvas" />
        ) : (
          <div className="flex aspect-[9/16] w-full items-center justify-center rounded-control border border-dashed border-line-strong bg-overlay p-6 text-center text-small text-ink-subtle">
            Vista previa simulada. Con el backend conectado, el clip se reproduce aquí.
          </div>
        )}
      </Dialog>
    </section>
  );
}
