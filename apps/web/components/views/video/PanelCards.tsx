"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { ImageUp, Upload } from "lucide-react";
import { Button, Card, Spinner, StatusLine } from "@/components/ds";
import type { VideoPersonaje, VideoReferencia } from "@/lib/client/ports";
import { cn } from "@/lib/utils";
import { mmss } from "./util";

/**
 * Zona para soltar o elegir un archivo. Es un `<label>` real con su input, así
 * que funciona con teclado y lector de pantalla.
 */
function DropZone({
  accept,
  title,
  detail,
  icon,
  disabled,
  busy,
  onFile,
}: {
  accept: string;
  title: string;
  detail: ReactNode;
  icon: ReactNode;
  disabled?: boolean;
  busy?: boolean;
  onFile: (f: File) => void;
}) {
  const id = useId();
  const [over, setOver] = useState(false);
  const off = disabled || busy;
  return (
    <label
      htmlFor={id}
      onDragOver={(e) => {
        if (off) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files?.[0];
        if (f && !off) onFile(f);
      }}
      className={cn(
        "flex min-h-32 flex-col items-center justify-center gap-2 rounded-card border border-dashed p-5 text-center transition-colors duration-200 ease-brand",
        "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-action-text",
        off ? "cursor-not-allowed border-line text-ink-faint" : "cursor-pointer border-line-strong hover:border-line-focus hover:bg-veil",
        over && "border-line-focus bg-veil",
      )}
    >
      <span className={cn("flex h-10 w-10 items-center justify-center rounded-full bg-overlay", off ? "text-ink-faint" : "text-ink-muted")} aria-hidden>
        {busy ? <Spinner className="h-4 w-4" /> : icon}
      </span>
      <span className={cn("text-ui font-bold", off ? "text-ink-faint" : "text-ink")}>{busy ? "Subiendo…" : title}</span>
      <span className="text-small text-ink-subtle">{detail}</span>
      <input
        id={id}
        type="file"
        accept={accept}
        disabled={off}
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onFile(f);
        }}
      />
    </label>
  );
}

/** Botón "Cambiar" que abre el selector de archivos. */
function CambiarButton({ accept, label, onFile, disabled, busy }: { accept: string; label: string; onFile: (f: File) => void; disabled?: boolean; busy?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button size="md" variant="ghost" aria-label={label} onClick={() => ref.current?.click()} disabled={disabled} loading={busy} className="shrink-0">
        Cambiar
      </Button>
      <input
        ref={ref}
        type="file"
        accept={accept}
        tabIndex={-1}
        aria-hidden
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onFile(f);
        }}
      />
    </>
  );
}

export function ReferenciaCard({
  referencia,
  busy,
  disabled,
  onFile,
}: {
  referencia: VideoReferencia | null;
  busy?: boolean;
  disabled?: boolean;
  onFile: (f: File) => void;
}) {
  if (!referencia) {
    return (
      <DropZone
        accept="video/*"
        title="Sube un video vertical"
        detail="Un anuncio que ya funciona. MP4 o MOV, 9:16, hasta 14 MB."
        icon={<Upload className="h-4 w-4" />}
        disabled={disabled}
        busy={busy}
        onFile={onFile}
      />
    );
  }
  const a = referencia.analisis;
  return (
    <Card pad="sm" className="flex items-center gap-4">
      <div
        className="flex aspect-[9/16] w-12 shrink-0 items-center justify-center overflow-hidden rounded-chip bg-overlay text-caption text-ink-subtle"
        aria-hidden
      >
        {referencia.posterUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={referencia.posterUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          "9:16"
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="truncate text-ui font-bold text-ink" title={referencia.nombre}>{referencia.nombre}</p>
        <p className="text-small text-ink-subtle tnum">
          {mmss(referencia.duracionSeg)} · {referencia.orientacion}
        </p>
        {a.estado === "analizando" && (
          <StatusLine tone="info" size="small">
            Desglosando · {Math.round(a.progreso * 100)} %
          </StatusLine>
        )}
        {a.estado === "lista" && (
          <StatusLine tone="success" size="small">
            Desglosado en {a.cortes} cortes
          </StatusLine>
        )}
        {a.estado === "error" && (
          <StatusLine tone="danger" size="small">
            {a.mensaje}
          </StatusLine>
        )}
      </div>
      <CambiarButton accept="video/*" label="Cambiar el video de referencia" onFile={onFile} disabled={disabled} busy={busy} />
    </Card>
  );
}

export function PersonajeCard({
  personaje,
  busy,
  disabled,
  bloqueado,
  onFile,
}: {
  personaje: VideoPersonaje | null;
  busy?: boolean;
  /** Sin sesión todavía: se sube después de la referencia. */
  disabled?: boolean;
  /** El render ya se lanzó: el personaje ya no cambia este video. */
  bloqueado?: boolean;
  onFile: (f: File) => void;
}) {
  if (!personaje) {
    return (
      <DropZone
        accept="image/*"
        title="Sube una foto del personaje (opcional)"
        detail={disabled ? "Primero sube el video de referencia." : "JPG o PNG, de frente y con buena luz. Sin foto, se crea desde la referencia."}
        icon={<ImageUp className="h-4 w-4" />}
        disabled={disabled || bloqueado}
        busy={busy}
        onFile={onFile}
      />
    );
  }
  const av = personaje.avatar;
  return (
    <Card pad="sm" className="flex items-center gap-4">
      <div className="flex aspect-[9/16] w-12 shrink-0 items-center justify-center overflow-hidden rounded-chip bg-overlay text-caption text-ink-subtle">
        {personaje.fotoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={personaje.fotoUrl} alt={personaje.desdeReferencia ? "Avatar del personaje" : "Foto del personaje"} className="h-full w-full object-cover" />
        ) : (
          <span aria-hidden>Foto</span>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="truncate text-ui font-bold text-ink" title={personaje.nombre}>{personaje.nombre}</p>
        {av.estado === "construyendo" && (
          <StatusLine tone="info" size="small">
            Construyendo el avatar
          </StatusLine>
        )}
        {av.estado === "listo" && (
          <StatusLine tone="success" size="small">
            Avatar listo
          </StatusLine>
        )}
        {av.estado === "error" && (
          <StatusLine tone="danger" size="small">
            {av.mensaje}
          </StatusLine>
        )}
      </div>
      {!bloqueado && <CambiarButton accept="image/*" label={personaje.desdeReferencia ? "Subir una foto del personaje" : "Cambiar la foto del personaje"} onFile={onFile} busy={busy} />}
    </Card>
  );
}
