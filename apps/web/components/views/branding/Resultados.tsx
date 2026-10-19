"use client";

import { useEffect, type ReactNode } from "react";
import { ArrowRight, Check, Download } from "lucide-react";
import { Button, EmptyState, Panel, SectionLabel, StatusLine, creditos } from "@/components/ds";
import { PendingSlot } from "@/components/tool/ToolLayout";
import type { BrandingCatalogo, DireccionMarca, LogoMarca, Marca, PiezaMarca, RolColorMarca } from "@/lib/client/ports";
import { cn } from "@/lib/utils";
import { EtiquetaArte, LogoArte, MockupArte, fontStack } from "./Muestras";

const ROL: Record<RolColorMarca, string> = { fondo: "fondo", texto: "texto", acento: "acento", apoyo: "apoyo" };

// ── Estado inicial: las tres piezas explicadas ──────────────────────────

export function GuiaVacia({ costos }: { costos: BrandingCatalogo["costos"] | undefined }) {
  const pasos = [
    {
      titulo: "Dirección de marca",
      texto: "El concepto, la tipografía y la paleta. Sale del nombre, la vibra, el estilo y tu ficha.",
      costo: costos?.direccion,
    },
    {
      titulo: "Logo",
      texto: "Cuatro opciones con el nombre y la paleta de la dirección. Eliges una.",
      costo: costos?.logos,
    },
    {
      titulo: "Etiqueta y mockup",
      texto: "La etiqueta con el logo elegido y el empaque final en formato 4:5.",
      costo: costos?.piezas,
    },
  ];
  return (
    <EmptyState title="Tu marca se arma en tres piezas">
      <p>Cada una se apoya en la anterior. Empieza por la dirección con el botón del panel.</p>
      <ol className="mt-6 flex flex-col gap-0 border-t border-line">
        {pasos.map((p, i) => (
          <li key={p.titulo} className="flex gap-4 border-b border-line py-4 last:border-b-0">
            <span
              aria-hidden
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line-strong text-ui font-bold text-ink tnum"
            >
              {i + 1}
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-ui font-bold text-ink">
                {p.titulo}
                {p.costo !== undefined && <span className="font-normal text-ink-subtle tnum"> · {creditos(p.costo)}</span>}
              </span>
              <span className="text-small text-ink-muted">{p.texto}</span>
            </span>
          </li>
        ))}
      </ol>
    </EmptyState>
  );
}

// ── 1. Dirección de marca ───────────────────────────────────────────────

/**
 * Carga de Google Fonts las familias de la dirección. Las de marca salen de un catálogo cerrado
 * (`BRAND_FONTS`) que el sitio no trae en sus `<link>`: sin esto la vista las pintaba con la de
 * respaldo y "Lora" se leía en sans-serif. Un `<link>` por familia, una sola vez por página.
 */
function useFamilias(familias: string[]) {
  const clave = [...new Set(familias.filter(Boolean))].sort().join("|");
  useEffect(() => {
    for (const f of clave.split("|").filter(Boolean)) {
      const id = `marca-font-${f.replace(/\s+/g, "-").toLowerCase()}`;
      if (document.getElementById(id)) continue;
      const link = document.createElement("link");
      link.id = id;
      link.rel = "stylesheet";
      link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(f).replace(/%20/g, "+")}:wght@400;700&display=swap`;
      document.head.appendChild(link);
    }
  }, [clave]);
}

export function DireccionView({ d }: { d: DireccionMarca }) {
  useFamilias([d.tipografia.titulares, d.tipografia.texto]);
  return (
    <Panel className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] lg:gap-12">
      <div className="flex min-w-0 flex-col gap-6">
        <div className="flex flex-col gap-3">
          <SectionLabel as="h3">Concepto</SectionLabel>
          <p className="max-w-[44ch] text-body text-ink">{d.concepto}</p>
        </div>
        <div className="flex flex-col gap-2">
          <SectionLabel as="h3">Tipografía</SectionLabel>
          <p className="text-h2 font-bold leading-tight text-ink" style={{ fontFamily: fontStack(d.tipografia.titulares) }}>
            {d.tipografia.titulares}
          </p>
          <p className="text-small text-ink-subtle">
            Titulares en {d.tipografia.titulares}, texto en {d.tipografia.texto}.
          </p>
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <SectionLabel as="h3">Paleta</SectionLabel>
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {d.paleta.map((c) => (
            <li key={c.hex + c.rol} className="flex min-w-0 flex-col gap-1">
              <span aria-hidden className="mb-2 h-20 rounded-control border border-line" style={{ background: c.hex }} />
              <span className="text-ui font-bold text-ink">{c.nombre}</span>
              <span className="text-caption text-ink-subtle tnum">
                {c.hex} · {ROL[c.rol]}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}

// ── 2. Logo ─────────────────────────────────────────────────────────────

export function LogoGrid({
  marca,
  onElegir,
  onDescargar,
  descargando,
  error,
}: {
  marca: Marca;
  onElegir: (logoId: string) => void;
  onDescargar: () => void;
  descargando: boolean;
  error: string | null;
}) {
  const job = marca.enCurso?.etapa === "logos" ? marca.enCurso : null;
  const faltan = job ? Math.max(0, job.total - job.hecho) : 0;
  const total = marca.logos.length + faltan;

  if (!marca.logos.length && !job) {
    return (
      <PendingSlot
        state="sin_iniciar"
        title="Cuatro opciones de logo"
        detail="Se generan con el nombre y la paleta de la dirección, desde el botón del panel."
        className="min-h-48"
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend className="sr-only">Elige un logo</legend>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {marca.logos.map((l, i) => (
            <LogoTile
              key={l.id}
              logo={l}
              n={i + 1}
              total={total}
              checked={l.id === marca.logoElegido}
              onChange={() => onElegir(l.id)}
            />
          ))}
          {Array.from({ length: faltan }, (_, i) => (
            <PendingSlot
              key={`p${i}`}
              state={i === 0 ? "generando" : "en_cola"}
              title={i === 0 ? "Generando" : "En cola"}
              detail={`Opción ${marca.logos.length + i + 1}`}
              className="aspect-[4/3] p-4"
            />
          ))}
        </div>
      </fieldset>
      {error && <StatusLine tone="danger">{error}</StatusLine>}
      {marca.logos.length > 0 &&
        (marca.logoElegido ? (
          <div className="flex flex-wrap gap-3">
            <Button
              variant="prestige"
              size="lg"
              icon={<Download className="h-4 w-4" aria-hidden />}
              onClick={onDescargar}
              loading={descargando}
            >
              Descargar logo elegido
            </Button>
            <Button
              variant="secondary"
              size="lg"
              href="/tools/generador-anuncios"
              trailingIcon={<ArrowRight className="h-4 w-4" aria-hidden />}
            >
              Usar este logo en los anuncios
            </Button>
          </div>
        ) : (
          <p className="text-small text-ink-subtle">Elige un logo para descargarlo o usarlo en los anuncios.</p>
        ))}
    </div>
  );
}

function LogoTile({
  logo,
  n,
  total,
  checked,
  onChange,
}: {
  logo: LogoMarca;
  n: number;
  total: number;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <label
      className={cn(
        "relative block aspect-[4/3] cursor-pointer overflow-hidden rounded-card border-2 transition-[border-color,transform] duration-200 ease-brand",
        "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-action-text",
        checked ? "border-prestige" : "border-line hover:-translate-y-px hover:border-line-focus",
      )}
    >
      <input
        type="radio"
        name="logo-elegido"
        value={logo.id}
        checked={checked}
        onChange={onChange}
        aria-label={`Opción ${n} de ${total}`}
        className="sr-only"
      />
      <LogoArte logo={logo} />
      {checked && (
        <span
          aria-hidden
          className="absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-full bg-prestige text-on-prestige shadow-card"
        >
          <Check className="h-4 w-4" strokeWidth={3} />
        </span>
      )}
    </label>
  );
}

// ── 3. Etiqueta y mockup ────────────────────────────────────────────────

export function PiezasGrid({
  marca,
  producto,
  onDescargar,
  descargando,
}: {
  marca: Marca;
  producto: string;
  onDescargar: (que: "etiqueta" | "mockup") => void;
  descargando: "etiqueta" | "mockup" | null;
}) {
  const d = marca.direccion!;
  const opcion = (id: string | null) => {
    const i = marca.logos.findIndex((l) => l.id === id);
    return i < 0 ? null : i + 1;
  };
  const nElegido = opcion(marca.logoElegido);
  const job = marca.enCurso?.etapa === "piezas" ? marca.enCurso : null;

  const slots = [
    {
      que: "etiqueta" as const,
      titulo: "Etiqueta del producto",
      corto: "la etiqueta",
      listo: "Lista",
      detalle: nElegido
        ? `Se diseña con el logo ${nElegido} y la paleta de la dirección.`
        : "Se diseña con el logo que elijas y la paleta de la dirección.",
      pieza: marca.etiqueta,
      // Mientras se genera la etiqueta, el mockup espera: va montado sobre ella.
      enCola: false,
    },
    {
      que: "mockup" as const,
      titulo: "Mockup del producto final",
      corto: "el mockup",
      listo: "Listo",
      detalle: "La etiqueta montada sobre el empaque, en formato 4:5.",
      pieza: marca.mockup,
      enCola: !!job && job.hecho < 1,
    },
  ];

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {slots.map((s) => (
        <PiezaSlot
          key={s.que}
          titulo={s.titulo}
          corto={s.corto}
          listo={s.listo}
          detalle={s.detalle}
          pieza={s.pieza}
          enCola={s.enCola}
          logoPieza={opcion(s.pieza.logoId)}
          logoElegido={nElegido}
          onDescargar={() => onDescargar(s.que)}
          descargando={descargando === s.que}
        >
          {s.que === "etiqueta" ? (
            <EtiquetaArte
              direccion={d}
              logo={marca.logos.find((l) => l.id === s.pieza.logoId) ?? null}
              producto={producto}
              imagenUrl={s.pieza.imagenUrl}
            />
          ) : (
            <MockupArte
              direccion={d}
              logo={marca.logos.find((l) => l.id === s.pieza.logoId) ?? null}
              producto={producto}
              imagenUrl={s.pieza.imagenUrl}
            />
          )}
        </PiezaSlot>
      ))}
    </div>
  );
}

function PiezaSlot({
  titulo,
  corto,
  listo,
  detalle,
  pieza,
  enCola,
  logoPieza,
  logoElegido,
  onDescargar,
  descargando,
  children,
}: {
  titulo: string;
  /** "la etiqueta" / "el mockup" */
  corto: string;
  /** "Lista" / "Listo" */
  listo: string;
  detalle: string;
  pieza: PiezaMarca;
  enCola: boolean;
  logoPieza: number | null;
  logoElegido: number | null;
  onDescargar: () => void;
  descargando: boolean;
  children: ReactNode;
}) {
  const alto = "min-h-72";
  if (pieza.estado === "sin_iniciar") {
    return <PendingSlot state="sin_iniciar" title={titulo} detail={detalle} className={alto} />;
  }
  if (pieza.estado === "generando") {
    return (
      <PendingSlot
        state={enCola ? "en_cola" : "generando"}
        title={enCola ? `En cola · ${titulo.toLowerCase()}` : `Generando · ${titulo.toLowerCase()}`}
        detail={enCola ? "Sale cuando la etiqueta esté lista." : detalle}
        className={alto}
      />
    );
  }
  if (pieza.estado === "error") {
    return (
      <PendingSlot
        state="error"
        title={`No se pudo generar ${corto}`}
        detail={pieza.error ?? "Vuelve a generar etiqueta y mockup desde el panel."}
        className={alto}
      />
    );
  }
  const otroLogo = logoPieza !== null && logoElegido !== null && logoPieza !== logoElegido;
  return (
    <figure className="m-0 flex flex-col overflow-hidden rounded-card border border-line bg-raised">
      <div className="h-72">{children}</div>
      <figcaption className="flex flex-col gap-2 border-t border-line p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-col">
            <span className="text-ui font-bold text-ink">{titulo}</span>
            <StatusLine tone="success" size="caption">
              {listo}
              {logoPieza ? ` · con el logo ${logoPieza}` : ""}
            </StatusLine>
          </div>
          <Button
            variant="ghost"
            size="sm"
            icon={<Download className="h-4 w-4" aria-hidden />}
            onClick={onDescargar}
            loading={descargando}
            aria-label={`Descargar ${corto}`}
          >
            Descargar
          </Button>
        </div>
        {otroLogo && (
          <StatusLine tone="warning" size="caption">
            Usa el logo {logoPieza}. Vuelve a generar desde el panel para usar el logo {logoElegido}.
          </StatusLine>
        )}
      </figcaption>
    </figure>
  );
}
