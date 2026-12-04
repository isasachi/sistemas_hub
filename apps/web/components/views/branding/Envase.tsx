"use client";

import { useRef, type ReactNode } from "react";
import { ImagePlus } from "lucide-react";
import { Button, StatusLine } from "@/components/ds";

/**
 * Una imagen que el usuario sube en Branding (no va a la ficha): la vista
 * previa, subir o cambiar, y quitar si se puede.
 */
export function ImagenSlot({
  url,
  alt,
  descripcion,
  subir,
  cambiar,
  onSubir,
  onQuitar,
  subiendo,
  disabled,
  error,
}: {
  url: string | null;
  alt: string;
  descripcion: ReactNode;
  /** "Subir el envase" */
  subir: string;
  /** "Cambiar el envase" */
  cambiar: string;
  onSubir: (file: File) => void;
  /** Sin esto no se puede quitar (la imagen es obligatoria). */
  onQuitar?: () => void;
  subiendo: boolean;
  disabled: boolean;
  error: string | null;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-small text-ink-muted">{descripcion}</p>
      {url && (
        <div className="overflow-hidden rounded-control border border-line-strong bg-raised">
          {/* eslint-disable-next-line @next/next/no-img-element -- la imagen está en Storage */}
          <img src={url} alt={alt} className="mx-auto block max-h-48 w-auto object-contain" />
        </div>
      )}
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onSubir(file);
          e.target.value = "";
        }}
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button
          variant="secondary"
          size="sm"
          icon={<ImagePlus className="h-4 w-4" aria-hidden />}
          loading={subiendo}
          disabled={disabled}
          onClick={() => input.current?.click()}
        >
          {subiendo ? "Subiendo…" : url ? cambiar : subir}
        </Button>
        {url && !subiendo && onQuitar && (
          <Button variant="link" size="sm" disabled={disabled} onClick={onQuitar}>
            Quitar
          </Button>
        )}
      </div>
      <p className="text-caption text-ink-subtle">JPG, PNG o WebP, hasta 10 MB.</p>
      {error && <StatusLine tone="danger">{error}</StatusLine>}
    </div>
  );
}

/**
 * El envase del producto para el mockup (opcional). Puede ser genérico o de
 * otra marca: el mockup toma solo su forma y le pone la etiqueta de la marca.
 */
export function EnvaseSlot(props: {
  url: string | null;
  onSubir: (file: File) => void;
  onQuitar: () => void;
  subiendo: boolean;
  disabled: boolean;
  error: string | null;
}) {
  return (
    <ImagenSlot
      {...props}
      alt="El envase de tu producto"
      descripcion="Sube una foto del envase que vas a usar. Puede ser uno genérico o el de otra marca: tomamos solo su forma, y la etiqueta y el logo serán los tuyos."
      subir="Subir el envase"
      cambiar="Cambiar el envase"
    />
  );
}
