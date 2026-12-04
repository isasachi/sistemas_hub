"use client";

import { Plus, RotateCcw, X } from "lucide-react";
import { Button, IconButton, Input, SectionLabel, Spinner } from "@/components/ds";
import { CANTIDAD_MAX, COMPONENTE_MAX, COMPOSICION_MAX, errorComposicion, mismaComposicion } from "@/lib/branding/composicion";
import type { ComponenteRebranding, LecturaRebranding } from "@/lib/client/ports";

const NUEVA: ComponenteRebranding = { nombre: "", cantidad: "" };

/**
 * La composición del rebranding: filas `componente · cantidad` que se imprimen
 * en la etiqueta en ese orden. Llega leída de la foto (`leida`); si el usuario
 * la deja igual, se conserva la de la foto.
 */
export function ComposicionEditor({
  filas,
  leida,
  lectura,
  guardada,
  hayFoto,
  leyendo,
  errorLectura,
  disabled,
  onChange,
}: {
  filas: ComponenteRebranding[];
  /** Lo que se leyó de la foto. null = no hay lectura (todavía, o es un rebranding guardado). */
  leida: ComponenteRebranding[] | null;
  /** La última lectura, para sus avisos. */
  lectura: Pick<LecturaRebranding, "ilegible" | "recortada"> | null;
  /** Es la composición de un rebranding ya generado, no una lectura. */
  guardada: boolean;
  hayFoto: boolean;
  leyendo: boolean;
  errorLectura: string | null;
  disabled: boolean;
  onChange: (filas: ComponenteRebranding[]) => void;
}) {
  const cambiada = leida !== null && !mismaComposicion(filas, leida);
  const hayLeida = !!leida?.some((c) => c.nombre.trim());
  const error = errorComposicion(filas);
  const set = (i: number, campo: keyof ComponenteRebranding, v: string) => onChange(filas.map((c, j) => (j === i ? { ...c, [campo]: v } : c)));

  let ayuda: string;
  if (!hayFoto) ayuda = "Sube la foto y leemos la composición de la etiqueta.";
  else if (errorLectura) ayuda = errorLectura;
  else if (guardada)
    ayuda = filas.some((c) => c.nombre.trim())
      ? "La composición con la que se generó. Si la cambias, se hace un rebranding nuevo."
      : "Se conservó la de la foto. Escribe una si quieres cambiarla.";
  else if (lectura?.ilegible && !hayLeida) ayuda = "La etiqueta tiene una composición pero no se lee bien en la foto. Escríbela a mano si quieres cambiarla.";
  else if (cambiada) ayuda = "Se imprime así en la etiqueta, en este orden, en lugar de la original.";
  else if (hayLeida) ayuda = "La leímos de la etiqueta. Cámbiala por la de tu producto; si la dejas igual, se conserva.";
  else ayuda = "No encontramos una composición en la foto. Escríbela si quieres que la etiqueta la lleve.";

  return (
    <div className="flex flex-col gap-3" aria-busy={leyendo || undefined}>
      <SectionLabel>
        Composición <span className="font-normal normal-case tracking-normal">· ingredientes o componentes</span>
      </SectionLabel>

      {leyendo ? (
        <p className="flex items-center gap-2 text-small text-ink-muted" role="status">
          <Spinner className="h-4 w-4" /> Leyendo la etiqueta…
        </p>
      ) : (
        <p className="text-small text-ink-muted">{ayuda}</p>
      )}
      {!leyendo && lectura?.recortada && !cambiada && (
        <p className="text-small text-warning">La etiqueta tenía más de {COMPOSICION_MAX}: dejamos los primeros. Quédate con los principales.</p>
      )}

      {!leyendo && hayFoto && (
        <>
          {filas.length > 0 && (
            <ol className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Composición">
              {filas.map((c, i) => (
                <li key={i} className="flex items-center gap-2">
                  <Input
                    value={c.nombre}
                    maxLength={COMPONENTE_MAX}
                    placeholder="Componente"
                    aria-label={`Componente ${i + 1}`}
                    autoComplete="off"
                    disabled={disabled}
                    className="h-10 min-w-0 flex-1 px-3 text-small"
                    onChange={(e) => set(i, "nombre", e.target.value)}
                  />
                  <Input
                    value={c.cantidad}
                    maxLength={CANTIDAD_MAX}
                    placeholder="Cantidad"
                    aria-label={`Cantidad del componente ${i + 1}`}
                    autoComplete="off"
                    disabled={disabled}
                    className="h-10 w-[5.5rem] shrink-0 px-3 text-small"
                    onChange={(e) => set(i, "cantidad", e.target.value)}
                  />
                  <IconButton size="sm" label={`Quitar el componente ${i + 1}`} disabled={disabled} onClick={() => onChange(filas.filter((_, j) => j !== i))}>
                    <X className="h-4 w-4" aria-hidden />
                  </IconButton>
                </li>
              ))}
            </ol>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {filas.length < COMPOSICION_MAX && (
              <Button variant="link" size="sm" icon={<Plus className="h-3.5 w-3.5" aria-hidden />} disabled={disabled} onClick={() => onChange([...filas, { ...NUEVA }])}>
                Agregar componente
              </Button>
            )}
            {cambiada && hayLeida && (
              <Button variant="link" size="sm" icon={<RotateCcw className="h-3.5 w-3.5" aria-hidden />} disabled={disabled} onClick={() => onChange(leida.map((c) => ({ ...c })))}>
                Volver a la de la foto
              </Button>
            )}
          </div>
          {error && <p className="text-small text-danger">{error}</p>}
        </>
      )}
    </div>
  );
}
