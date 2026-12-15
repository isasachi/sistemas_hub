"use client";

import { useRef, useState } from "react";
import { Clapperboard } from "lucide-react";
import { Button, Dialog, Skeleton, StatusLine } from "@/components/ds";
import type { PlantillaVideoVista } from "@/lib/client/ports";
import { plural } from "@/lib/client/format";
import { cn } from "@/lib/utils";

/** Una plantilla: el póster y, al pasar el mouse o enfocarla, el video en silencio. */
function PlantillaVideoCard({ p, busy, onSelect }: { p: PlantillaVideoVista; busy: boolean; onSelect: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const play = () => void video.current?.play().catch(() => {});
  const stop = () => {
    const v = video.current;
    if (!v) return;
    v.pause();
    v.currentTime = 0;
  };
  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={busy}
      onMouseEnter={play}
      onMouseLeave={stop}
      onFocus={play}
      onBlur={stop}
      className={cn("group flex min-w-0 flex-col gap-2 text-left", busy && "cursor-wait opacity-60")}
    >
      <span className="relative block aspect-[9/16] overflow-hidden rounded-control border-2 border-line bg-raised transition-colors duration-200 ease-brand group-hover:border-line-strong group-focus-visible:border-line-focus">
        {p.videoUrl ? (
          <video
            ref={video}
            src={p.videoUrl}
            poster={p.posterUrl || undefined}
            muted
            loop
            playsInline
            preload="none"
            aria-label={`Vista previa de la plantilla ${p.nombre}`}
            className="h-full w-full object-cover"
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-caption text-ink-subtle" aria-hidden>9:16</span>
        )}
      </span>
      <span className="text-ui font-bold leading-snug text-ink">{p.nombre}</span>
      <span className="-mt-1 text-small leading-snug text-ink-subtle">{p.descripcion}</span>
      <span className="-mt-1 text-small leading-snug text-ink-muted">{p.cuando}</span>
    </button>
  );
}

/**
 * El catálogo de plantillas de video (2026-12-15): videos de referencia curados por el equipo y ya
 * desglosados. Elegir una reemplaza a subir la referencia propia.
 */
export function SelectorPlantillaVideo({
  plantillas,
  busy,
  error,
  disabled,
  onElegir,
  block,
}: {
  plantillas: PlantillaVideoVista[] | undefined;
  busy: boolean;
  error: string | null;
  disabled?: boolean;
  onElegir: (id: string) => Promise<unknown>;
  block?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <Button
        variant="secondary"
        size={block ? "md" : "lg"}
        block={block}
        icon={<Clapperboard className="h-4 w-4" aria-hidden />}
        onClick={() => setAbierto(true)}
        disabled={disabled}
        loading={busy}
      >
        Elegir una plantilla
      </Button>
      <Dialog
        open={abierto}
        onClose={() => setAbierto(false)}
        title="Elige una plantilla de video"
        description={
          plantillas
            ? `${plural(plantillas.length, "formato", "formatos")} hechos por el equipo y ya desglosados: el guion se escribe sin esperar el análisis.`
            : undefined
        }
        width={920}
      >
        {!plantillas ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="aspect-[9/16]" />)}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3">
            {plantillas.map((p) => (
              <PlantillaVideoCard
                key={p.id}
                p={p}
                busy={busy}
                onSelect={() => void onElegir(p.id).then((r) => { if (r !== undefined) setAbierto(false) })}
              />
            ))}
          </div>
        )}
        {error && (
          <StatusLine tone="danger" size="small" className="mt-4">
            {error}
          </StatusLine>
        )}
      </Dialog>
    </>
  );
}
