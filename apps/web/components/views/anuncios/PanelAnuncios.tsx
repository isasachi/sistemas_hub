"use client";

import { Check } from "lucide-react";
import { CATEGORIES } from "@ph/shared";
import { Button, ChipGroup, Input, RadioCard, Segmented, Select, Skeleton, StatusLine } from "@/components/ds";
import { FichaCard, GenerateBar, PanelSection } from "@/components/tool/ToolLayout";
import { plural } from "@/lib/client/format";
import { motivoPorFicha } from "@/lib/client/requisitos";
import type { PlantillaAnuncio } from "@/lib/client/ports";
import type { Ficha } from "@/lib/client/types";
import { cn } from "@/lib/utils";
import { AdPreview } from "./AdPreview";
import { CONCIENCIAS, type AnunciosForm } from "./form";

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
        <AdPreview arte={p.muestra} label={`Plantilla ${p.nombre}`} />
        {selected && (
          <span className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-canvas text-ink" aria-hidden>
            <Check className="h-3.5 w-3.5" />
          </span>
        )}
      </span>
      <span className="text-ui font-bold leading-snug text-ink">{p.nombre}</span>
      {p.condicion && (
        <span className="-mt-1 text-small text-ink-subtle">
          {p.condicion}
          {motivo && <span className="block text-ink-faint">{motivo}</span>}
        </span>
      )}
    </button>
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
}: {
  form: AnunciosForm;
  set: (patch: Partial<AnunciosForm>) => void;
  ficha: Ficha | null;
  plantillas: PlantillaAnuncio[] | undefined;
  onGenerar: () => void;
  generando: boolean;
  error: string | null;
}) {
  const esPlantilla = form.modo === "plantilla";
  const cantidad = esPlantilla ? form.cantidadPlantilla : form.cantidadSinBase;
  const elegida = plantillas?.find((p) => p.id === form.plantillaId);
  const bloqueadaElegida = elegida ? plantillaBloqueada(elegida, ficha) : false;
  const faltaAngulo = !esPlantilla && form.anguloModo === "definido" && !form.anguloTexto.trim();

  // Sin la foto del producto del usuario el anuncio mostraría uno inventado.
  const faltaEnFicha = motivoPorFicha("generador-anuncios", ficha);
  const motivoDeshabilitado = !ficha
    ? "Crea una ficha para generar anuncios."
    : faltaEnFicha
      ? `${faltaEnFicha}: genérala en Branding o súbela en la ficha.`
      : esPlantilla && !elegida
        ? "Elige una plantilla."
        : esPlantilla && bloqueadaElegida
          ? "Esa plantilla pide testimonios reales. Agrégalos a la ficha o elige otra."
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
          { value: "plantilla", label: "Desde una plantilla ganadora" },
          { value: "sin_base", label: "No tengo base" },
        ]}
      />

      {esPlantilla ? (
        <>
          <PanelSection label="Plantillas del equipo" id="anuncios-plantillas" hint="Salen de anuncios que ya están funcionando. El equipo las actualiza.">
            {plantillas ? (
              <div className="grid grid-cols-2 gap-x-3 gap-y-5">
                {plantillas.map((p) => (
                  <PlantillaCard
                    key={p.id}
                    p={p}
                    selected={p.id === form.plantillaId}
                    bloqueada={plantillaBloqueada(p, ficha)}
                    onSelect={() => set({ plantillaId: p.id })}
                  />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="aspect-[4/5]" />
                ))}
              </div>
            )}
          </PanelSection>

          <PanelSection label="Producto" id="anuncios-producto">
            <FichaCard tool="generador-anuncios" detalle="Foto, problema y beneficios vienen de la ficha activa." />
          </PanelSection>

          <PanelSection
            label="Oferta de esta plantilla"
            id="anuncios-oferta"
            hint="Solo lo que ofreces de verdad. Si lo dejas vacío, esa parte no se dibuja."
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

      <GenerateBar note={esPlantilla ? "Cada anuncio tarda alrededor de un minuto." : "Proponer los ángulos no gasta créditos."}>
        {(error || motivoDeshabilitado) && (
          <StatusLine tone={error ? "danger" : "warning"}>{error ?? motivoDeshabilitado}</StatusLine>
        )}
        <Button
          variant="primary"
          size="lg"
          block
          cost={cantidad}
          loading={generando}
          disabled={!!motivoDeshabilitado}
          onClick={onGenerar}
        >
          Generar {plural(cantidad, "anuncio", "anuncios")}
        </Button>
      </GenerateBar>
    </>
  );
}
