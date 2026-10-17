"use client";

import { useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { fotoPropia, MAX_FOTOS_FICHA } from "@ph/shared";
import { Button, IconButton } from "@/components/ds";
import { useHub } from "@/lib/client/HubProvider";
import type { FotoFicha, OrigenFoto } from "@/lib/client/types";
import { cn } from "@/lib/utils";

const ETIQUETA: Record<OrigenFoto, string> = {
  branding: "Tu marca",
  subida: "Tuya",
  tienda: "Referencia",
};

/**
 * Las fotos de la ficha. La PRINCIPAL es la que representa el producto del
 * usuario (`fotoPropia`: su mockup de marca o una que subió). Las de la tienda
 * del competidor quedan como referencia para generar.
 */
export function FotosFicha({ fotos, onChange }: { fotos: FotoFicha[]; onChange: (fotos: FotoFicha[]) => void }) {
  const { subirFoto } = useHub();
  const input = useRef<HTMLInputElement>(null);
  const [subiendo, setSubiendo] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const principal = fotoPropia(fotos);
  const lleno = fotos.length >= MAX_FOTOS_FICHA;

  async function subir(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    const lote = [...files].slice(0, MAX_FOTOS_FICHA - fotos.length);
    setSubiendo(lote.length);
    const nuevas: FotoFicha[] = [];
    for (const f of lote) {
      try {
        nuevas.push({ url: await subirFoto(f), origen: "subida" });
      } catch (e) {
        setError(e instanceof Error ? e.message : "No pudimos subir la foto. Vuelve a intentarlo.");
      }
      setSubiendo((n) => n - 1);
    }
    // Las que sube el usuario van antes que las de la tienda: son su producto.
    if (nuevas.length) {
      const i = fotos.findIndex((x) => x.origen === "tienda");
      onChange(i === -1 ? [...fotos, ...nuevas] : [...fotos.slice(0, i), ...nuevas, ...fotos.slice(i)]);
    }
    if (input.current) input.current.value = "";
  }

  return (
    <div className="flex flex-col gap-3">
      {fotos.length > 0 && (
        <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
          {fotos.map((f) => (
            <li key={f.url} className="group relative aspect-square overflow-hidden rounded-control border border-line bg-raised">
              {/* eslint-disable-next-line @next/next/no-img-element -- URLs de Storage, sin optimizador */}
              <img src={f.url} alt="" className="h-full w-full object-cover" />
              <span
                className={cn(
                  "absolute left-1.5 top-1.5 rounded-chip px-1.5 py-0.5 text-caption font-bold",
                  f === principal ? "bg-action text-ink" : "bg-overlay/90 text-ink-muted",
                )}
              >
                {f === principal ? "Principal" : ETIQUETA[f.origen]}
              </span>
              <IconButton
                size="sm"
                label="Quitar foto"
                className="absolute right-1.5 top-1.5 border-transparent bg-overlay/90"
                onClick={() => onChange(fotos.filter((x) => x.url !== f.url))}
              >
                <X className="h-4 w-4" aria-hidden />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          hidden
          onChange={(e) => void subir(e.target.files)}
        />
        <Button
          variant="secondary"
          icon={<ImagePlus className="h-4 w-4" aria-hidden />}
          loading={subiendo > 0}
          disabled={lleno}
          onClick={() => input.current?.click()}
        >
          {subiendo > 0 ? `Subiendo ${subiendo}…` : "Subir fotos"}
        </Button>
        <p className="text-small text-ink-subtle">JPG, PNG o WebP. La primera tuya es la que usan anuncios y video; sin una tuya, anuncios usa la de la tienda.</p>
      </div>
      {fotos.some((f) => f.origen === "tienda") && (
        <p className="text-small text-ink-subtle">
          Las marcadas como referencia son de la tienda del competidor: Branding las usa para dibujar la forma de tu producto, y anuncios solo si no subiste una tuya.
        </p>
      )}
      {error && <p className="text-small text-danger">{error}</p>}
    </div>
  );
}
