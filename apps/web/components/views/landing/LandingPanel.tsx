"use client";

import { useId, useRef, useState } from "react";
import { FileText, Paperclip, Pencil, Plus, Trash2, Upload, X } from "lucide-react";
import { Button, Card, ChipGroup, Field, IconButton, Input, StatusLine, Textarea } from "@/components/ds";
import { FichaCard, GenerateBar, PanelSection } from "@/components/tool/ToolLayout";
import type { LandingBloqueo, LandingDatos, LandingPack, LandingSeccionEstado, LandingSeccionId } from "@/lib/client/ports";
import type { Ficha } from "@/lib/client/types";
import { cn } from "@/lib/utils";
import { CATALOGO, esImagen, etiqueta, NICHO_OPCIONES, numero } from "./catalogo";

// Panel de entrada del generador de landing: producto (de la ficha), nicho,
// investigación de mercado, packs y condiciones, fotos reales de antes y
// después, y qué secciones lleva. Edita un BORRADOR local: se guarda con
// "Guardar cambios" o antes de cualquier acción que lo use.

const soles = (n: number) => `S/ ${Number.isInteger(n) ? n : n.toFixed(2)}`;
const num = (v: string) => {
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) && v.trim() !== "" ? n : null;
};

function PackFila({
  pack,
  onChange,
  onQuitar,
  puedeQuitar,
  abierto,
  onAbrir,
}: {
  pack: LandingPack;
  onChange: (p: LandingPack) => void;
  onQuitar: () => void;
  puedeQuitar: boolean;
  abierto: boolean;
  onAbrir: (v: boolean) => void;
}) {
  const id = useId();
  if (!abierto) {
    return (
      <li className="flex items-center gap-3 rounded-control border border-line bg-panel px-3 py-2.5">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-2 text-ui font-bold text-ink">
            {pack.nombre || "Pack sin nombre"}
            {pack.etiqueta && <span className="rounded-full bg-overlay px-2 py-0.5 text-caption text-ink">{pack.etiqueta}</span>}
          </span>
          {pack.antes ? <span className="text-caption text-ink-subtle tnum">Antes {soles(pack.antes)}</span> : null}
        </span>
        <span className="text-ui font-bold text-ink tnum">{pack.precio > 0 ? soles(pack.precio) : "Sin precio"}</span>
        <IconButton label={`Editar ${pack.nombre || "el pack"}`} size="sm" onClick={() => onAbrir(true)}>
          <Pencil className="h-3.5 w-3.5" aria-hidden />
        </IconButton>
      </li>
    );
  }
  return (
    <li className="flex flex-col gap-3 rounded-control border border-line-strong bg-panel p-3">
      <Field label="Nombre del pack" htmlFor={`${id}-n`}>
        <Input id={`${id}-n`} value={pack.nombre} placeholder="2 unidades" onChange={(e) => onChange({ ...pack, nombre: e.target.value })} />
      </Field>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Cantidad" htmlFor={`${id}-c`}>
          <Input
            id={`${id}-c`}
            type="number"
            min={1}
            inputMode="numeric"
            value={pack.cantidad}
            onChange={(e) => onChange({ ...pack, cantidad: Math.max(1, Math.round(num(e.target.value) ?? 1)) })}
          />
        </Field>
        <Field label="Precio S/" htmlFor={`${id}-p`}>
          <Input
            id={`${id}-p`}
            type="number"
            min={0}
            step="0.01"
            inputMode="decimal"
            value={pack.precio || ""}
            onChange={(e) => onChange({ ...pack, precio: num(e.target.value) ?? 0 })}
          />
        </Field>
        <Field label="Antes S/" htmlFor={`${id}-a`}>
          <Input
            id={`${id}-a`}
            type="number"
            min={0}
            step="0.01"
            inputMode="decimal"
            value={pack.antes ?? ""}
            onChange={(e) => onChange({ ...pack, antes: num(e.target.value) })}
          />
        </Field>
      </div>
      <Field label="Etiqueta" optional htmlFor={`${id}-e`}>
        <Input id={`${id}-e`} value={pack.etiqueta ?? ""} placeholder="Más vendido" onChange={(e) => onChange({ ...pack, etiqueta: e.target.value || null })} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => onAbrir(false)} className="max-sm:h-11">
          Listo
        </Button>
        {puedeQuitar && (
          <Button size="sm" variant="ghost" icon={<Trash2 className="h-3.5 w-3.5" aria-hidden />} onClick={onQuitar} className="max-sm:h-11">
            Quitar pack
          </Button>
        )}
      </div>
    </li>
  );
}

function Packs({ packs, onChange }: { packs: LandingPack[]; onChange: (p: LandingPack[]) => void }) {
  const [abierto, setAbierto] = useState<number | null>(packs.length ? null : 0);
  const lista = packs.length ? packs : [{ nombre: "1 unidad", cantidad: 1, precio: 0, antes: null, etiqueta: null }];
  return (
    <div className="flex flex-col gap-2">
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {lista.map((p, i) => (
          <PackFila
            key={i}
            pack={p}
            abierto={abierto === i}
            onAbrir={(v) => setAbierto(v ? i : null)}
            puedeQuitar={lista.length > 1}
            onChange={(n) => onChange(lista.map((x, j) => (j === i ? n : x)))}
            onQuitar={() => {
              onChange(lista.filter((_, j) => j !== i));
              setAbierto(null);
            }}
          />
        ))}
      </ul>
      {lista.length < 4 && (
        <Button
          size="sm"
          variant="ghost"
          className="self-start max-sm:h-11"
          icon={<Plus className="h-3.5 w-3.5" aria-hidden />}
          onClick={() => {
            const n = lista.length + 1;
            onChange([...lista, { nombre: `${n} unidades`, cantidad: n, precio: 0, antes: null, etiqueta: null }]);
            setAbierto(lista.length);
          }}
        >
          Agregar pack
        </Button>
      )}
    </div>
  );
}

function Investigacion({
  datos,
  onChange,
  onArchivo,
  leyendo,
  error,
}: {
  datos: LandingDatos;
  onChange: (texto: string) => void;
  onArchivo: (f: File) => void;
  leyendo: boolean;
  error: string | null;
}) {
  const input = useRef<HTMLInputElement>(null);
  const palabras = datos.investigacion.trim() ? datos.investigacion.trim().split(/\s+/).length : 0;
  return (
    <Card pad="sm" className="flex flex-col gap-3">
      {datos.investigacionArchivo && (
        <div className="flex items-center gap-2.5">
          <FileText className="h-5 w-5 shrink-0 text-ink-subtle" aria-hidden />
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-ui font-bold text-ink">{datos.investigacionArchivo}</span>
            <span className="text-caption text-ink-subtle tnum">{palabras.toLocaleString("es-PE")} palabras</span>
          </span>
        </div>
      )}
      <Textarea
        rows={6}
        aria-label="Texto de la investigación"
        value={datos.investigacion}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Pega aquí tu investigación: público, dolores, deseos, objeciones, testimonios reales, ingredientes, cómo se usa…"
      />
      <input
        ref={input}
        type="file"
        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onArchivo(f);
        }}
      />
      <Button
        size="sm"
        variant="ghost"
        className="self-start max-sm:h-11"
        loading={leyendo}
        icon={<Paperclip className="h-3.5 w-3.5" aria-hidden />}
        onClick={() => input.current?.click()}
      >
        {datos.investigacionArchivo ? "Cambiar archivo" : "Adjuntar PDF o Word"}
      </Button>
      {error && <StatusLine tone="danger">{error}</StatusLine>}
    </Card>
  );
}

function FotosPrueba({
  fotos,
  onSubir,
  onQuitar,
  subiendo,
  error,
}: {
  fotos: string[];
  onSubir: (f: File[]) => void;
  onQuitar: (url: string) => void;
  subiendo: boolean;
  error: string | null;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-3">
      {fotos.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label="Fotos de antes y después">
          {fotos.map((u, i) => (
            <li key={u} className="relative h-16 w-16 overflow-hidden rounded-control border border-line bg-overlay">
              {esImagen(u) ? (
                // eslint-disable-next-line @next/next/no-img-element -- URL de Storage
                <img src={u} alt={`Foto real ${i + 1}`} className="h-full w-full object-cover" />
              ) : (
                <span className="flex h-full items-center justify-center text-caption text-ink-subtle">Foto {i + 1}</span>
              )}
              <button
                type="button"
                aria-label={`Quitar la foto ${i + 1}`}
                onClick={() => onQuitar(u)}
                className="absolute right-0.5 top-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-canvas/80 text-ink"
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) onSubir(files);
        }}
      />
      <Button
        size="sm"
        variant="ghost"
        className="self-start max-sm:h-11"
        loading={subiendo}
        icon={<Upload className="h-3.5 w-3.5" aria-hidden />}
        onClick={() => input.current?.click()}
      >
        Subir fotos
      </Button>
      {error && <StatusLine tone="danger">{error}</StatusLine>}
    </div>
  );
}

function Secciones({
  elegidas,
  onChange,
  bloqueos,
  estados,
}: {
  elegidas: LandingSeccionId[];
  onChange: (ids: LandingSeccionId[]) => void;
  bloqueos: LandingBloqueo[];
  estados: Partial<Record<LandingSeccionId, LandingSeccionEstado>>;
}) {
  const id = useId();
  return (
    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
      {CATALOGO.map((s) => {
        const b = bloqueos.find((x) => x.seccion === s);
        const on = elegidas.includes(s) && !b;
        const estado = estados[s];
        const fija = estado === "generando";
        return (
          <li key={s} className="flex items-start gap-3 rounded-chip px-1 py-1.5">
            <input
              id={`${id}-${s}`}
              type="checkbox"
              checked={on}
              disabled={!!b || fija}
              onChange={(e) => onChange(e.target.checked ? [...elegidas, s] : elegidas.filter((x) => x !== s))}
              className="mt-0.5 h-4 w-4 shrink-0 accent-action-text"
            />
            <label htmlFor={`${id}-${s}`} className="flex min-w-0 flex-col gap-0.5">
              <span className={cn("text-ui font-bold tnum", b ? "text-ink-subtle" : "text-ink")}>
                {numero(s)} · {etiqueta(s)}
                {estado === "aprobada" && <span className="ml-2 font-normal text-success">Aprobada</span>}
              </span>
              {b && (
                <span className="text-small text-ink-subtle">
                  {b.motivo}
                  {b.sugerida && ` ${etiqueta(b.sugerida)} cubre ese ángulo.`}
                </span>
              )}
            </label>
          </li>
        );
      })}
    </ul>
  );
}

export function LandingPanel({
  ficha,
  datos,
  onDatos,
  fotoProducto,
  bloqueos,
  estados,
  onArchivo,
  leyendo,
  archivoError,
  onSubirPrueba,
  subiendo,
  pruebaError,
  sucio,
  onGuardar,
  guardando,
  guardarError,
  reanaliza,
  onNueva,
  haySesion,
}: {
  ficha: Ficha | null;
  /** El borrador; undefined mientras carga. */
  datos: LandingDatos | undefined;
  onDatos: (d: LandingDatos) => void;
  fotoProducto: string | null;
  bloqueos: LandingBloqueo[];
  estados: Partial<Record<LandingSeccionId, LandingSeccionEstado>>;
  onArchivo: (f: File) => void;
  leyendo: boolean;
  archivoError: string | null;
  onSubirPrueba: (f: File[]) => void;
  subiendo: boolean;
  pruebaError: string | null;
  /** El borrador difiere de lo guardado en la landing abierta. */
  sucio: boolean;
  onGuardar: () => void;
  guardando: boolean;
  guardarError: string | null;
  /** Guardar estos cambios obliga a volver a analizar. */
  reanaliza: boolean;
  onNueva: () => void;
  haySesion: boolean;
}) {
  const nombreId = useId();
  const otroId = useId();
  const set = (p: Partial<LandingDatos>) => datos && onDatos({ ...datos, ...p });

  return (
    <>
      <PanelSection label="Producto" id="landing-producto">
        <FichaCard tool="generador-landing" detalle="La foto principal de la ficha sale igual en cada sección.">
          {ficha && datos && (
            <Field label="Nombre en el envase" htmlFor={nombreId} className="mt-2">
              <Input id={nombreId} value={datos.nombreEnvase} onChange={(e) => set({ nombreEnvase: e.target.value })} />
            </Field>
          )}
          {ficha && !fotoProducto && <p className="text-small text-ink-subtle">Sin foto propia no se puede analizar el producto.</p>}
        </FichaCard>
      </PanelSection>

      {ficha && datos && (
        <>
          <PanelSection label="Nicho" id="landing-nicho">
            <ChipGroup label="Nicho" options={NICHO_OPCIONES} value={datos.nicho} onChange={(v) => set({ nicho: v, nichoOtro: v === "other" ? datos.nichoOtro : null })} />
            {datos.nicho === "other" && (
              <Input aria-label="Cuál es tu nicho" id={otroId} value={datos.nichoOtro ?? ""} placeholder="¿Cuál? Mascotas, tecnología…" onChange={(e) => set({ nichoOtro: e.target.value })} />
            )}
          </PanelSection>

          <PanelSection
            label="Investigación de mercado"
            id="landing-investigacion"
            hint="Todo el texto de la landing sale de aquí. Pega tu investigación o adjunta un PDF o Word."
          >
            <Investigacion
              datos={datos}
              onChange={(t) => set({ investigacion: t })}
              onArchivo={onArchivo}
              leyendo={leyendo}
              error={archivoError}
            />
          </PanelSection>

          <PanelSection label="Precios y packs" id="landing-packs">
            <Packs packs={datos.packs} onChange={(p) => set({ packs: p })} />
            <Field
              label="Condiciones de compra"
              htmlFor="landing-condiciones"
              hint="Solo se mencionan las que escribas: envío, contra entrega, garantía, urgencia."
            >
              <Textarea id="landing-condiciones" rows={2} value={datos.condiciones} onChange={(e) => set({ condiciones: e.target.value })} />
            </Field>
          </PanelSection>

          <PanelSection label="Fotos reales de antes y después" id="landing-prueba" hint="Opcional. Sin ellas, Antes y después no se genera.">
            <FotosPrueba
              fotos={datos.fotosPrueba}
              onSubir={onSubirPrueba}
              onQuitar={(u) => set({ fotosPrueba: datos.fotosPrueba.filter((x) => x !== u) })}
              subiendo={subiendo}
              error={pruebaError}
            />
          </PanelSection>

          <PanelSection label="Secciones" id="landing-secciones" hint="Siempre salen en este orden. Cada una cuesta 1 crédito.">
            <Secciones elegidas={datos.secciones} onChange={(s) => set({ secciones: s })} bloqueos={bloqueos} estados={estados} />
          </PanelSection>

          {haySesion && (
            <GenerateBar note={sucio && reanaliza ? "Cambiaste el nombre, el nicho o la investigación: al guardar se vuelve a analizar el producto." : null}>
              {sucio && (
                <Button variant="secondary" size="lg" block loading={guardando} onClick={onGuardar}>
                  Guardar cambios
                </Button>
              )}
              {guardarError && <StatusLine tone="danger">{guardarError}</StatusLine>}
            </GenerateBar>
          )}
          {haySesion && (
            <Button variant="link" className="self-center" onClick={onNueva}>
              Empezar otra landing
            </Button>
          )}
        </>
      )}
    </>
  );
}
