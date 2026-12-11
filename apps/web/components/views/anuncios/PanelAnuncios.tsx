"use client";

import { useRef, useState } from "react";
import { Check, ImagePlus, LayoutTemplate } from "lucide-react";
import { CATEGORIES } from "@ph/shared";
import { Button, ChipGroup, Dialog, Input, RadioCard, Segmented, Select, Skeleton, StatusLine } from "@/components/ds";
import { FichaCard, GenerateBar, PanelSection } from "@/components/tool/ToolLayout";
import { plural } from "@/lib/client/format";
import { motivoPorFicha } from "@/lib/client/requisitos";
import type { PlantillaAnuncio } from "@/lib/client/ports";
import type { Ficha } from "@/lib/client/types";
import { cn } from "@/lib/utils";
import { CONCIENCIAS, LIENZOS, type AnunciosForm } from "./form";

const NICHOS = CATEGORIES.map((c) => ({ value: c.id, label: c.label }));

export function plantillaBloqueada(p: PlantillaAnuncio, ficha: Ficha | null) {
  return p.testimoniosRequeridos > (ficha?.testimonios.length ?? 0);
}

function PlantillaCard({
  p,
  selected,
  bloqueada,
  onSelect,
}: {
  p: PlantillaAnuncio;
  selected: boolean;
  bloqueada: boolean;
  onSelect: () => void;
}) {
  const motivo = bloqueada ? (p.testimoniosRequeridos === 1 ? "Tu ficha no tiene testimonios." : "Tu ficha no tiene dos testimonios.") : null;
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-disabled={bloqueada || undefined}
      onClick={() => !bloqueada && onSelect()}
      className={cn("group flex min-w-0 flex-col gap-2 text-left", bloqueada && "cursor-not-allowed")}
    >
      <span
        className={cn(
          "relative block overflow-hidden rounded-control border-2 transition-colors duration-200 ease-brand",
          selected ? "border-line-focus" : "border-line group-hover:border-line-strong",
          bloqueada && "opacity-50",
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- PNG del catálogo en Storage */}
        <img src={p.miniatura} alt={`Plantilla ${p.nombre}`} loading="lazy" className="block aspect-[4/5] w-full bg-raised object-cover" />
        {selected && (
          <span className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-canvas text-ink" aria-hidden>
            <Check className="h-3.5 w-3.5" />
          </span>
        )}
      </span>
      <span className="text-ui font-bold leading-snug text-ink">{p.nombre}</span>
      {p.descripcion && <span className="-mt-1 text-small leading-snug text-ink-subtle">{p.descripcion}</span>}
      {p.condicion && (
        <span className="-mt-1 text-small font-bold text-ink-muted">
          {p.condicion}
          {motivo && <span className="block text-ink-faint">{motivo}</span>}
        </span>
      )}
    </button>
  );
}

/**
 * La plantilla elegida y el botón que abre el catálogo. Son muchas (los conceptos creativos, 2026-12-11):
 * el panel muestra solo la elegida y el catálogo entero vive en un diálogo.
 */
function SelectorPlantilla({
  plantillas,
  elegida,
  ficha,
  onElegir,
}: {
  plantillas: PlantillaAnuncio[] | undefined;
  elegida: PlantillaAnuncio | undefined;
  ficha: Ficha | null;
  onElegir: (id: string) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  if (!plantillas) return <Skeleton className="h-24" />;
  return (
    <>
      {elegida ? (
        <div className="flex items-start gap-4 rounded-control border border-line-strong bg-raised p-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- imagen del catálogo en Storage */}
          <img src={elegida.miniatura} alt="" className="block aspect-[4/5] w-20 shrink-0 rounded-[6px] bg-panel object-cover" />
          <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
            <span className="text-ui font-bold leading-snug text-ink">{elegida.nombre}</span>
            <span className="text-small leading-snug text-ink-subtle">{elegida.descripcion}</span>
            <Button size="sm" variant="secondary" className="mt-2" icon={<LayoutTemplate className="h-4 w-4" aria-hidden />} onClick={() => setAbierto(true)}>
              Cambiar plantilla
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="secondary" block icon={<LayoutTemplate className="h-4 w-4" aria-hidden />} onClick={() => setAbierto(true)}>
          Elegir plantilla
        </Button>
      )}
      <Dialog
        open={abierto}
        onClose={() => setAbierto(false)}
        title="Elige una plantilla"
        description={`${plural(plantillas.length, "plantilla", "plantillas")} que salen de anuncios que ya están funcionando.`}
        width={920}
      >
        <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
          {plantillas.map((p) => (
            <PlantillaCard
              key={p.id}
              p={p}
              selected={p.id === elegida?.id}
              bloqueada={plantillaBloqueada(p, ficha)}
              onSelect={() => {
                onElegir(p.id);
                setAbierto(false);
              }}
            />
          ))}
        </div>
      </Dialog>
    </>
  );
}

/** El anuncio de referencia del modo "Mi referencia": la vista previa o el botón para subirlo. */
function ReferenciaSlot({
  url,
  onSubir,
  subiendo,
  error,
}: {
  url: string;
  onSubir: (file: File) => void;
  subiendo: boolean;
  error: string | null;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-3">
      {url && (
        <div className="overflow-hidden rounded-control border border-line-strong bg-raised">
          {/* eslint-disable-next-line @next/next/no-img-element -- la referencia está en Storage */}
          <img src={url} alt="Tu anuncio de referencia" className="mx-auto block max-h-80 w-auto object-contain" />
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
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" icon={<ImagePlus className="h-4 w-4" aria-hidden />} loading={subiendo} onClick={() => input.current?.click()}>
          {subiendo ? "Subiendo…" : url ? "Cambiar la referencia" : "Subir un anuncio"}
        </Button>
        <p className="text-small text-ink-subtle">JPG, PNG o WebP, hasta 10 MB.</p>
      </div>
      {error && <StatusLine tone="danger">{error}</StatusLine>}
    </div>
  );
}

/** El lienzo de los anuncios: el mismo en "Plantilla" y "No tengo base". */
function SeccionLienzo({ form, set }: { form: AnunciosForm; set: (patch: Partial<AnunciosForm>) => void }) {
  return (
    <PanelSection label="Formato" id="anuncios-formato" hint={LIENZOS.find((l) => l.value === form.relacion)?.uso}>
      <ChipGroup
        label="Formato"
        value={form.relacion}
        onChange={(relacion) => set({ relacion })}
        options={LIENZOS.map((l) => ({ value: l.value, label: l.label }))}
        chipClassName="min-w-14"
      />
    </PanelSection>
  );
}

export function PanelAnuncios({
  form,
  set,
  ficha,
  plantillas,
  onGenerar,
  generando,
  error,
  onSubirReferencia,
  subiendoReferencia,
  errorReferencia,
}: {
  form: AnunciosForm;
  set: (patch: Partial<AnunciosForm>) => void;
  ficha: Ficha | null;
  plantillas: PlantillaAnuncio[] | undefined;
  onGenerar: () => void;
  generando: boolean;
  error: string | null;
  onSubirReferencia: (file: File) => void;
  subiendoReferencia: boolean;
  errorReferencia: string | null;
}) {
  const esPlantilla = form.modo === "plantilla";
  const esReferencia = form.modo === "referencia";
  const cantidad = esPlantilla ? form.cantidadPlantilla : form.cantidadSinBase;
  const elegida = plantillas?.find((p) => p.id === form.plantillaId);
  const bloqueadaElegida = elegida ? plantillaBloqueada(elegida, ficha) : false;
  const faltaAngulo = form.modo === "sin_base" && form.anguloModo === "definido" && !form.anguloTexto.trim();

  // Sin la foto del producto del usuario el anuncio mostraría uno inventado.
  const faltaEnFicha = motivoPorFicha("generador-anuncios", ficha);
  const motivoDeshabilitado = !ficha
    ? "Crea una ficha para generar anuncios."
    : faltaEnFicha
      ? `${faltaEnFicha}: genérala en Branding o súbela en la ficha.`
      : esReferencia && !form.referenciaUrl
        ? "Sube el anuncio que quieres replicar."
        : esPlantilla && !elegida
        ? "Elige una plantilla."
        : esPlantilla && bloqueadaElegida
          ? "Esa plantilla pide testimonios reales. Agrégalos a la ficha o elige otra."
          : esPlantilla && elegida?.pideOferta && !form.descuento.trim() && !form.regalos.trim()
            ? "Esa plantilla necesita una oferta: escribe el descuento o los regalos."
          : faltaAngulo
            ? "Escribe tu ángulo o elige «Estoy testeando»."
            : null;

  const porAngulo = form.cantidadSinBase / 3;
  const notaCantidad =
    form.anguloModo === "definido"
      ? `Un solo ángulo con ${plural(form.cantidadSinBase, "anuncio", "anuncios")}.`
      : `3 ángulos con ${plural(porAngulo, "anuncio", "anuncios")} cada uno.`;

  return (
    <>
      <Segmented
        bar
        label="Cómo armar los anuncios"
        value={form.modo}
        onChange={(modo) => set({ modo })}
        options={[
          { value: "plantilla", label: "Plantilla" },
          { value: "sin_base", label: "Sin base" },
          { value: "referencia", label: "Referencia" },
        ]}
      />

      {esReferencia ? (
        <>
          <PanelSection
            label="Tu anuncio de referencia"
            id="anuncios-referencia"
            hint="Sube un anuncio que te guste. La IA lo lee, escribe dos versiones del copy para tu producto y replica el diseño."
          >
            <ReferenciaSlot url={form.referenciaUrl} onSubir={onSubirReferencia} subiendo={subiendoReferencia} error={errorReferencia} />
          </PanelSection>

          <PanelSection label="Producto" id="anuncios-producto">
            <FichaCard tool="generador-anuncios" detalle="Foto, problema, beneficios y público vienen de la ficha activa." />
          </PanelSection>
        </>
      ) : esPlantilla ? (
        <>
          <PanelSection label="Plantilla" id="anuncios-plantillas" hint="Salen de anuncios que ya están funcionando. El equipo las actualiza.">
            <SelectorPlantilla plantillas={plantillas} elegida={elegida} ficha={ficha} onElegir={(plantillaId) => set({ plantillaId })} />
          </PanelSection>

          <PanelSection label="Producto" id="anuncios-producto">
            <FichaCard tool="generador-anuncios" detalle="Foto, problema y beneficios vienen de la ficha activa." />
          </PanelSection>

          <PanelSection
            label="Oferta de esta plantilla"
            id="anuncios-oferta"
            hint={
              elegida?.pideOferta
                ? "Esta plantilla necesita la oferta: es su titular. Solo lo que ofreces de verdad."
                : "Solo lo que ofreces de verdad. Si lo dejas vacío, esa parte no se dibuja."
            }
          >
            <div className="grid grid-cols-2 gap-3">
              <div className="flex min-w-0 flex-col gap-2">
                <label htmlFor="anuncios-descuento" className="text-ui text-ink-muted">
                  Descuento
                </label>
                <Input id="anuncios-descuento" value={form.descuento} onChange={(e) => set({ descuento: e.target.value })} placeholder="Ninguno" />
              </div>
              <div className="flex min-w-0 flex-col gap-2">
                <label htmlFor="anuncios-regalos" className="text-ui text-ink-muted">
                  Regalos
                </label>
                <Input id="anuncios-regalos" value={form.regalos} onChange={(e) => set({ regalos: e.target.value })} placeholder="Ninguno" />
              </div>
            </div>
          </PanelSection>

          <SeccionLienzo form={form} set={set} />

          <PanelSection label="Cuántos anuncios" id="anuncios-cantidad">
            <ChipGroup<number>
              label="Cuántos anuncios"
              value={form.cantidadPlantilla}
              onChange={(v) => set({ cantidadPlantilla: v })}
              options={[1, 2, 3, 4].map((n) => ({ value: n, label: String(n) }))}
              chipClassName="min-w-12"
            />
          </PanelSection>
        </>
      ) : (
        <>
          <PanelSection label="Producto" id="anuncios-producto">
            <FichaCard tool="generador-anuncios" detalle="Foto, problema y beneficios vienen de la ficha activa." />
          </PanelSection>

          <section className="flex flex-col gap-3">
            <label htmlFor="anuncios-nicho" className="text-label font-bold uppercase tracking-[0.14em] text-ink-subtle">
              Nicho
            </label>
            <Select id="anuncios-nicho" value={form.nicho} onChange={(nicho) => set({ nicho })} options={NICHOS} />
          </section>

          <PanelSection label="Nivel de conciencia" id="anuncios-conciencia">
            <div role="radiogroup" aria-labelledby="anuncios-conciencia" className="flex flex-col gap-2.5">
              {CONCIENCIAS.map((c) => (
                <RadioCard
                  key={c.value}
                  name="anuncios-conciencia"
                  checked={form.conciencia === c.value}
                  onChange={() => set({ conciencia: c.value })}
                  title={c.titulo}
                  description={c.descripcion}
                />
              ))}
            </div>
          </PanelSection>

          <PanelSection label="Ángulo" id="anuncios-angulo">
            <div role="radiogroup" aria-labelledby="anuncios-angulo" className="flex flex-col gap-2.5">
              <RadioCard
                name="anuncios-angulo"
                checked={form.anguloModo === "definido"}
                onChange={() => set({ anguloModo: "definido" })}
                title="Tengo un ángulo definido"
                description="Lo escribes y todos los anuncios salen con él."
              />
              {form.anguloModo === "definido" && (
                <Input
                  aria-label="Tu ángulo"
                  value={form.anguloTexto}
                  onChange={(e) => set({ anguloTexto: e.target.value })}
                  placeholder="Escribe tu ángulo en una frase"
                  autoFocus
                />
              )}
              <RadioCard
                name="anuncios-angulo"
                checked={form.anguloModo === "testeando"}
                onChange={() => set({ anguloModo: "testeando" })}
                title="Estoy testeando"
                description="La IA investiga y propone los ángulos."
              />
            </div>
          </PanelSection>

          <SeccionLienzo form={form} set={set} />

          <PanelSection label="Cuántos anuncios" id="anuncios-cantidad" hint={notaCantidad}>
            <ChipGroup<number>
              label="Cuántos anuncios"
              value={form.cantidadSinBase}
              onChange={(v) => set({ cantidadSinBase: v })}
              options={[3, 6, 9].map((n) => ({ value: n, label: String(n) }))}
              chipClassName="min-w-12"
            />
          </PanelSection>
        </>
      )}

      <GenerateBar
        note={
          esReferencia
            ? "Leer la referencia y escribir el copy no gasta créditos. Tarda alrededor de medio minuto."
            : esPlantilla
              ? "Cada anuncio tarda alrededor de un minuto."
              : "Proponer los ángulos no gasta créditos."
        }
      >
        {(error || motivoDeshabilitado) && (
          <StatusLine tone={error ? "danger" : "warning"}>{error ?? motivoDeshabilitado}</StatusLine>
        )}
        <Button
          variant="primary"
          size="lg"
          block
          cost={esReferencia ? undefined : cantidad}
          loading={generando}
          disabled={!!motivoDeshabilitado || (esReferencia && subiendoReferencia)}
          onClick={onGenerar}
        >
          {esReferencia ? "Escribir el copy" : `Generar ${plural(cantidad, "anuncio", "anuncios")}`}
        </Button>
      </GenerateBar>
    </>
  );
}
