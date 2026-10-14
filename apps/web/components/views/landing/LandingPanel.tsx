"use client";

import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { Button, Card, Chip, Dialog, RadioCard, Skeleton, StatusLine } from "@/components/ds";
import { FichaCard, GenerateBar, PanelSection } from "@/components/tool/ToolLayout";
import type { IdentidadLanding, LandingFoto, LandingSeccionId, LandingSesion } from "@/lib/client/ports";
import type { Ficha } from "@/lib/client/types";
import { cn } from "@/lib/utils";
import { CATALOGO, CREDITOS_POR_SECCION, enumerar, etiqueta, lineaConfianza } from "./catalogo";

// Panel de entrada del generador de landing: producto y fotos, identidad,
// confianza y pagos (de la ficha), y las secciones en el orden en que se tocan.

function Swatches({ ident, size = "md" }: { ident: IdentidadLanding; size?: "sm" | "md" }) {
  return (
    <span className="flex shrink-0 gap-1" aria-hidden>
      {ident.paleta.slice(0, 3).map((c, i) => (
        <span
          key={i}
          className={cn("rounded-[6px] border border-line", size === "md" ? "h-10 w-6" : "h-6 w-4")}
          style={{ background: c.hex }}
        />
      ))}
    </span>
  );
}

function Fotos({
  fotos,
  onUpload,
  uploading,
  error,
}: {
  fotos: LandingFoto[] | undefined;
  onUpload: (files: File[]) => void;
  uploading: boolean;
  error: string | null;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="mt-2 flex flex-col gap-3">
      <ul className="flex flex-wrap gap-2" aria-label="Fotos del producto">
        {fotos === undefined
          ? [1, 2, 3].map((n) => <li key={n}><Skeleton className="h-14 w-14" /></li>)
          : fotos.map((f) => (
              <li
                key={f.id}
                className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-control bg-overlay text-caption text-ink-subtle"
              >
                {f.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={f.url} alt={f.label} className="h-full w-full object-cover" />
                ) : (
                  f.label
                )}
              </li>
            ))}
      </ul>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) onUpload(files);
        }}
      />
      <Button
        size="sm"
        variant="ghost"
        className="self-start max-sm:h-11"
        loading={uploading}
        icon={<Upload className="h-3.5 w-3.5" aria-hidden />}
        onClick={() => input.current?.click()}
      >
        Subir más
      </Button>
      {error && <StatusLine tone="danger">{error}</StatusLine>}
    </div>
  );
}

function Identidad({
  identidades,
  identidad,
  onChange,
  distintaDeLaSesion,
}: {
  identidades: IdentidadLanding[] | undefined;
  identidad: IdentidadLanding | null;
  onChange: (id: string) => void;
  distintaDeLaSesion: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (identidades === undefined) return <Skeleton className="h-[76px]" />;
  if (!identidad) {
    return (
      <Card pad="sm" className="flex flex-col gap-2">
        <p className="text-ui font-bold text-ink">Sin identidad todavía</p>
        <p className="text-small text-ink-muted">La landing se dibuja con la paleta y la tipografía de tu marca. Créala primero en Branding.</p>
        <Button size="sm" variant="ghost" href="/tools/generador-branding" className="self-start max-sm:h-11">
          Crear mi marca
        </Button>
      </Card>
    );
  }
  return (
    <>
      <Card pad="sm" className="flex items-center gap-3">
        <Swatches ident={identidad} />
        <div className="flex min-w-0 flex-1 flex-col">
          <p className="text-ui font-bold text-ink">{identidad.nombre}</p>
          <p className="text-small text-ink-muted">{identidad.origen}</p>
        </div>
        <Button size="sm" variant="ghost" className="max-sm:h-11" onClick={() => setOpen(true)} aria-haspopup="dialog">
          Cambiar
        </Button>
      </Card>
      {distintaDeLaSesion && (
        <p className="text-small text-ink-subtle">Las secciones nuevas usarán esta identidad. Las que ya generaste conservan la suya.</p>
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Elige la identidad"
        description="Las secciones nuevas se dibujan con su paleta y su tipografía."
        footer={
          <Button variant="ghost" href="/tools/generador-branding">
            Crear otra marca
          </Button>
        }
      >
        <div className="flex flex-col gap-3">
          {identidades.map((i) => (
            <RadioCard
              key={i.id}
              name="identidad-landing"
              checked={i.id === identidad.id}
              onChange={() => {
                onChange(i.id);
                setOpen(false);
              }}
              title={i.nombre}
              description={
                <span className="mt-1 flex items-center gap-3">
                  <Swatches ident={i} size="sm" />
                  <span>Titulares en {i.tipografia.titulares}</span>
                </span>
              }
            />
          ))}
        </div>
      </Dialog>
    </>
  );
}

export function LandingPanel({
  ficha,
  editarFicha,
  fotos,
  onUpload,
  uploading,
  uploadError,
  identidades,
  identidad,
  onIdentidad,
  sesion,
  nuevas,
  onToggle,
  onIrASeccion,
  objetivo,
  onGenerar,
  generando,
  generarError,
  onNueva,
}: {
  ficha: Ficha | null;
  editarFicha: () => void;
  fotos: LandingFoto[] | undefined;
  onUpload: (files: File[]) => void;
  uploading: boolean;
  uploadError: string | null;
  identidades: IdentidadLanding[] | undefined;
  identidad: IdentidadLanding | null;
  onIdentidad: (id: string) => void;
  sesion: LandingSesion | null | undefined;
  /** Secciones elegidas que todavía no están en la landing, en el orden en que se tocaron. */
  nuevas: LandingSeccionId[];
  onToggle: (id: LandingSeccionId) => void;
  onIrASeccion: (id: LandingSeccionId) => void;
  /** Lo que genera el botón: las elegidas o, si no hay, las que faltan. */
  objetivo: LandingSeccionId[];
  onGenerar: () => void;
  generando: boolean;
  generarError: string | null;
  onNueva: () => void;
}) {
  const enSesion = sesion?.secciones.map((s) => s.id) ?? [];
  const n = objetivo.length;
  const distinta = !!sesion && !!identidad && sesion.secciones.length > 0 && sesion.secciones.some((s) => s.identidadId !== identidad.id);

  const faltan = CATALOGO.filter((id) => !enSesion.includes(id) && !nuevas.includes(id));
  let label: string;
  let note: string | null;
  if (!ficha) {
    label = "Generar la landing";
    note = "Crea una ficha para empezar.";
  } else if (!identidad) {
    label = "Generar la landing";
    note = "Crea tu identidad en Branding para generar.";
  } else if (n === 0) {
    label = sesion ? "Tu landing tiene las 8 secciones" : "Elige al menos una sección";
    note = sesion ? null : "Cada sección cuesta 1 crédito.";
  } else {
    const secciones = n === 1 ? "1 sección" : `${n} secciones`;
    label = sesion ? `Generar ${secciones} más` : `Generar ${secciones}`;
    if (!sesion) note = "Cada sección cuesta 1 crédito y tarda alrededor de un minuto.";
    else if (!nuevas.length) note = `Faltan ${enumerar(objetivo.map(etiqueta))}.`;
    else note = faltan.length ? `Faltan ${enumerar(faltan.map(etiqueta))}.` : "Con estas, tu landing tiene las 8 secciones.";
  }
  const puede = !!ficha && !!identidad && n > 0;

  return (
    <>
      <PanelSection label="Producto y fotos" id="landing-producto">
        <FichaCard detalle="Nombre, promesa y público vienen de la ficha activa.">
          {ficha && <Fotos fotos={fotos} onUpload={onUpload} uploading={uploading} error={uploadError} />}
        </FichaCard>
      </PanelSection>

      <PanelSection label="Identidad" id="landing-identidad">
        <Identidad identidades={identidades} identidad={identidad} onChange={onIdentidad} distintaDeLaSesion={distinta} />
      </PanelSection>

      {ficha && (
        <PanelSection label="Confianza y pagos" id="landing-confianza" hint="Estos datos son tuyos: la IA no los inventa.">
          <Card pad="sm" className="flex flex-col gap-3">
            {lineaConfianza(ficha) ? (
              <p className="text-ui text-ink">{lineaConfianza(ficha)}</p>
            ) : (
              <p className="text-ui text-ink-muted">Sin datos de pago ni de entrega. Agrégalos: la landing no promete lo que no pusiste.</p>
            )}
            <Button size="sm" variant="ghost" className="self-start max-sm:h-11" onClick={editarFicha}>
              Editar datos
            </Button>
          </Card>
        </PanelSection>
      )}

      <PanelSection label="Secciones" id="landing-secciones" hint="Salen en el orden en que las tocas.">
        <div role="group" aria-labelledby="landing-secciones" className="flex flex-wrap gap-2">
          {CATALOGO.map((id) => {
            const iSesion = enSesion.indexOf(id);
            const iNueva = nuevas.indexOf(id);
            const num = iSesion >= 0 ? iSesion + 1 : iNueva >= 0 ? enSesion.length + iNueva + 1 : null;
            return (
              <Chip
                key={id}
                selected={num !== null}
                onClick={() => (iSesion >= 0 ? onIrASeccion(id) : onToggle(id))}
                leading={
                  num !== null ? (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-ink text-caption font-bold text-canvas tnum">
                      <span className="sr-only">Sección </span>
                      {num}
                      <span className="sr-only">: </span>
                    </span>
                  ) : undefined
                }
              >
                {etiqueta(id)}
              </Chip>
            );
          })}
        </div>
      </PanelSection>

      <GenerateBar note={note}>
        <Button
          variant="primary"
          size="lg"
          block
          disabled={!puede}
          loading={generando}
          cost={puede ? n * CREDITOS_POR_SECCION : undefined}
          onClick={onGenerar}
          className="h-auto min-h-12 whitespace-normal py-3"
        >
          {label}
        </Button>
        {generarError && <StatusLine tone="danger">{generarError}</StatusLine>}
      </GenerateBar>

      {sesion && (
        <Button variant="link" className="-mt-4 self-center" onClick={onNueva}>
          Empezar otra landing
        </Button>
      )}
    </>
  );
}
