"use client";

import { useRef, useState } from "react";
import { Clapperboard, Pause, Play } from "lucide-react";
import { Button, Dialog, Skeleton, StatusLine } from "@/components/ds";
import type { PlantillaVideoVista } from "@/lib/client/ports";
import { plural } from "@/lib/client/format";
import { cn } from "@/lib/utils";

/** Una plantilla: el póster, vista previa en silencio (hover o botón) y acción explícita para elegirla. */
export function PlantillaVideoCard({ p, busy, onSelect }: { p: PlantillaVideoVista; busy: boolean; onSelect: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [reproduciendo, setReproduciendo] = useState(false);

  const play = () => {
    const v = video.current;
    if (!v) return;
    setReproduciendo(true);
    void v.play().catch(() => setReproduciendo(false));
  };
  const stop = () => {
    const v = video.current;
    if (v) {
      v.pause();
      v.currentTime = 0;
    }
    setReproduciendo(false);
  };
  const togglePreview = () => {
    if (reproduciendo) stop();
    else play();
  };

  return (
    <div className={cn("group flex min-w-0 flex-col gap-2", busy && "opacity-60")}>
      <div
        onMouseEnter={p.videoUrl ? play : undefined}
        onMouseLeave={p.videoUrl ? stop : undefined}
        onBlur={
          p.videoUrl
            ? (e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) stop();
              }
            : undefined
        }
        className="relative aspect-[9/16] overflow-hidden rounded-control border-2 border-line bg-raised transition-colors duration-200 ease-brand group-hover:border-line-strong group-focus-within:border-line-focus"
      >
        {p.videoUrl ? (
          <>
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
            <button
              type="button"
              onClick={togglePreview}
              aria-pressed={reproduciendo}
              aria-label={reproduciendo ? `Pausar vista previa de ${p.nombre}` : `Ver vista previa de ${p.nombre}`}
              className="absolute bottom-2 right-2 flex h-9 w-9 items-center justify-center rounded-full border border-line-strong bg-scrim text-ink backdrop-blur-[2px] transition-colors duration-200 ease-brand hover:border-line-focus focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action-text"
            >
              {reproduciendo ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4 translate-x-px" aria-hidden />}
            </button>
          </>
        ) : (
          <span className="flex h-full w-full items-center justify-center text-caption text-ink-subtle" aria-hidden>9:16</span>
        )}
      </div>
      <span className="text-ui font-bold leading-snug text-ink">{p.nombre}</span>
      <span className="-mt-1 text-small leading-snug text-ink-subtle">{p.descripcion}</span>
      <span className="-mt-1 text-small leading-snug text-ink-muted">{p.cuando}</span>
      <Button
        variant="secondary"
        size="sm"
        block
        onClick={() => {
          stop();
          onSelect();
        }}
        disabled={busy}
        className="mt-auto"
      >
        Usar plantilla
      </Button>
    </div>
  );
}

/** Contenido del diálogo de plantillas: skeletons, error de carga con reintento o grilla de tarjetas. */
export function PlantillasVideoContenido({
  plantillas,
  busy,
  error,
  loadError,
  onElegir,
  onReintentar,
}: {
  plantillas: PlantillaVideoVista[] | undefined;
  busy: boolean;
  error: string | null;
  loadError?: string | null;
  onElegir: (id: string) => void;
  onReintentar?: () => void;
}) {
  return (
    <>
      {!plantillas ? (
        loadError ? (
          <div className="flex flex-col items-start gap-3">
            <StatusLine tone="danger" size="ui">
              {loadError}
            </StatusLine>
            {onReintentar && (
              <Button variant="secondary" size="md" onClick={onReintentar}>
                Reintentar
              </Button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="aspect-[9/16]" />)}
          </div>
        )
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3">
          {plantillas.map((p) => (
            <PlantillaVideoCard
              key={p.id}
              p={p}
              busy={busy}
              onSelect={() => onElegir(p.id)}
            />
          ))}
        </div>
      )}
      {error && (
        <StatusLine tone="danger" size="small" className="mt-4">
          {error}
        </StatusLine>
      )}
    </>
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
  loadError,
  disabled,
  onElegir,
  onReintentar,
  onLimpiarError,
  block,
}: {
  plantillas: PlantillaVideoVista[] | undefined;
  busy: boolean;
  error: string | null;
  loadError?: string | null;
  disabled?: boolean;
  onElegir: (id: string) => Promise<unknown>;
  onReintentar?: () => void;
  onLimpiarError?: () => void;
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
        onClick={() => {
          onLimpiarError?.();
          setAbierto(true);
        }}
        disabled={disabled}
        loading={busy}
      >
        Elegir una plantilla
      </Button>
      <Dialog
        open={abierto}
        onClose={() => {
          if (!busy) setAbierto(false);
        }}
        title="Elige una plantilla de video"
        description={
          plantillas
            ? `${plural(plantillas.length, "formato", "formatos")} hechos por el equipo y ya desglosados: el guion se escribe sin esperar el análisis.`
            : undefined
        }
        width={920}
      >
        <PlantillasVideoContenido
          plantillas={plantillas}
          busy={busy}
          error={error}
          loadError={loadError}
          onReintentar={onReintentar}
          onElegir={(id) => void onElegir(id).then((r) => { if (r !== undefined) setAbierto(false); })}
        />
      </Dialog>
    </>
  );
}
