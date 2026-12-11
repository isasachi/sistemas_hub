"use client";

import type { CSSProperties, ReactNode } from "react";
import { ImagePlaceholder } from "@/components/tool/ToolLayout";
import type { AdArte, AdLayout, Anuncio } from "@/lib/client/ports";
import { cn } from "@/lib/utils";

// Previsualización de un anuncio. Es CONTENIDO del cliente: los colores y las
// tipografías vienen como datos del lote (`arte.paleta`, `arte.fuentes`) y se
// aplican con `style`. Todo se mide en `cqw` (ancho del contenedor), así la
// misma pieza se lee igual como preview grande y como miniatura.

type L<K extends AdLayout["kind"]> = Extract<AdLayout, { kind: K }>;

/** Ilustración o producto pendiente de generar. */
function Ph({ label, className }: { label: string; className?: string }) {
  return (
    <ImagePlaceholder
      label={label}
      className={cn("h-full w-full rounded-[1.2cqw]! p-[1.6cqw]! text-[2.3cqw]! leading-[1.25]!", className)}
    />
  );
}

const heavy = (a: AdArte, size: number, extra: CSSProperties = {}): CSSProperties => ({
  fontFamily: a.fuentes.titulo,
  fontWeight: 900,
  fontSize: `${size}cqw`,
  lineHeight: 1.04,
  textTransform: "uppercase",
  ...extra,
});

function Cta({ a, children }: { a: AdArte; children: ReactNode }) {
  return (
    <span
      className="inline-block"
      style={{
        ...heavy(a, 3, { letterSpacing: "0.05em" }),
        background: a.paleta.ctaFondo,
        color: a.paleta.ctaTinta,
        borderRadius: "1.4cqw",
        padding: "1.9cqw 3.8cqw",
      }}
    >
      {children}
    </span>
  );
}

function AntesDespues({ l, a }: { l: L<"antes_despues">; a: AdArte }) {
  return (
    <div className="flex h-full flex-col items-center text-center" style={{ padding: "6cqw 6cqw 5cqw" }}>
      <p style={heavy(a, 8.2, { letterSpacing: "0.03em" })}>{l.titulo}</p>
      <p style={{ color: a.paleta.acento, fontSize: "3.5cqw", fontWeight: 700, marginTop: "3cqw" }}>{l.bajada}</p>
      <div className="relative w-full flex-1" style={{ marginTop: "4cqw", minHeight: "30cqw" }}>
        <div className="absolute inset-x-0 top-0 grid grid-cols-2" style={{ height: "68%", gap: "5cqw" }}>
          <Ph label={l.antes} />
          <Ph label={l.despues} />
        </div>
        {l.producto && (
          <div className="absolute bottom-0 left-1/2 -translate-x-1/2" style={{ width: "20cqw", height: "62%" }}>
            <Ph label={l.producto} />
          </div>
        )}
        <div className="absolute inset-x-0 bottom-0 grid grid-cols-2" style={{ ...heavy(a, 3.1, { letterSpacing: "0.08em" }), color: a.paleta.acento }}>
          <span>Antes</span>
          <span>Después</span>
        </div>
      </div>
      {l.linea && <p style={{ fontSize: "2.9cqw", marginTop: "3.4cqw" }}>{l.linea}</p>}
      {l.oferta && (
        <p
          className="w-full"
          style={{
            ...heavy(a, 3.5, { letterSpacing: "0.07em" }),
            background: a.paleta.acento,
            color: a.paleta.ctaTinta,
            borderRadius: "1.2cqw",
            padding: "1.8cqw",
            marginTop: "3cqw",
          }}
        >
          {l.oferta}
        </p>
      )}
      <div style={{ marginTop: "3.6cqw" }}>
        <Cta a={a}>{l.cta}</Cta>
      </div>
    </div>
  );
}

function Pizarra({ l, a }: { l: L<"pizarra">; a: AdArte }) {
  const mano: CSSProperties = { fontFamily: a.fuentes.mano ?? a.fuentes.titulo, fontStyle: "italic" };
  const col = (lado: L<"pizarra">["izquierda"], color: string, align: "left" | "right") => (
    <div className="flex min-w-0 flex-col" style={{ color, textAlign: align }}>
      <p style={heavy(a, 2.7)}>{lado.etiqueta}</p>
      {lado.items.map((it, i) => (
        <p key={i} style={{ ...mano, fontSize: "2.9cqw", lineHeight: 1.25, marginTop: "1.8cqw" }}>
          {it}
        </p>
      ))}
    </div>
  );
  return (
    <div className="flex h-full flex-col" style={{ padding: "6cqw 5cqw 5cqw" }}>
      <p className="text-center" style={heavy(a, 7.4, { letterSpacing: "0.02em" })}>
        {l.titulo}
      </p>
      <p className="text-center" style={{ ...mano, color: a.paleta.acento2 ?? a.paleta.acento, fontSize: "3.4cqw", marginTop: "3cqw" }}>
        {l.bajada}
      </p>
      <div className="grid flex-1 grid-cols-[1fr_auto_1fr]" style={{ gap: "2.5cqw", marginTop: "4cqw", minHeight: 0 }}>
        {col(l.izquierda, a.paleta.acento, "left")}
        <div style={{ width: "24cqw" }}>
          <Ph label={l.ilustracion} />
        </div>
        <div style={{ paddingTop: "5cqw" }}>{col(l.derecha, a.paleta.acento2 ?? a.paleta.acento, "right")}</div>
      </div>
      <p
        className="text-center"
        style={heavy(a, 4.6, { color: a.paleta.acento2 ?? a.paleta.acento, textDecoration: "underline", textUnderlineOffset: "0.8cqw", marginTop: "3.4cqw" })}
      >
        {l.cierre}
      </p>
      {l.oferta && (
        <p className="text-center" style={{ ...mano, color: a.paleta.acento, fontSize: "3cqw", marginTop: "1.6cqw" }}>
          {l.oferta}
        </p>
      )}
    </div>
  );
}

function LineaTiempo({ l, a }: { l: L<"linea_tiempo">; a: AdArte }) {
  return (
    <div className="flex h-full flex-col" style={{ padding: "5cqw" }}>
      <p className="text-center" style={heavy(a, 7, { fontWeight: 700, lineHeight: 1.05 })}>
        {l.titulo}
      </p>
      <p className="text-center" style={{ color: a.paleta.acento, fontSize: "2.8cqw", fontWeight: 700, marginTop: "1.6cqw" }}>
        {l.bajada}
      </p>
      <div className="grid flex-1 grid-cols-3" style={{ gap: "2.4cqw", marginTop: "3.4cqw", minHeight: 0 }}>
        {l.etapas.map((e, i) => (
          <div key={i} className="flex min-h-0 flex-col" style={{ gap: "1.4cqw" }}>
            <div className="min-h-0 flex-1">
              <Ph label={e.ilustracion} />
            </div>
            <p className="text-center" style={{ fontSize: "2.4cqw" }}>
              {e.etiqueta}
            </p>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 items-center" style={{ gap: "3cqw", marginTop: "3cqw", height: "26cqw" }}>
        <Ph label={l.producto} />
        <div className="flex flex-col" style={{ gap: "0.8cqw" }}>
          {l.oferta && <p style={heavy(a, 2.8, { fontWeight: 700 })}>{l.oferta}</p>}
          {l.precio && <p style={heavy(a, 9.5, { fontWeight: 700, color: a.paleta.acento, lineHeight: 1 })}>{l.precio}</p>}
          {l.plazo && <p style={heavy(a, 2.2, { fontWeight: 700 })}>{l.plazo}</p>}
        </div>
      </div>
    </div>
  );
}

function Vidrio({ l, a }: { l: L<"vidrio">; a: AdArte }) {
  const drips = [9, 14, 7, 12];
  return (
    <div className="relative flex h-full flex-col items-center" style={{ padding: "6cqw 5cqw 0" }}>
      {l.titular && (
        <p className="text-center" style={heavy(a, 5, { marginBottom: "3cqw" })}>
          {l.titular}
        </p>
      )}
      <div className="grid w-full grid-cols-2" style={{ gap: "6cqw" }}>
        {l.testimonios.map((t, i) => (
          <div key={i} className="flex flex-col items-center">
            <div
              className="flex aspect-square w-full items-center justify-center rounded-full text-center"
              style={{
                border: `0.6cqw solid ${a.paleta.tinta}`,
                fontFamily: a.fuentes.mano ?? a.fuentes.titulo,
                fontSize: "3cqw",
                lineHeight: 1.2,
                padding: "4cqw",
                color: a.paleta.tinta,
              }}
            >
              {t}
            </div>
            <div className="flex justify-center" style={{ gap: "4cqw" }} aria-hidden>
              {drips.map((h, k) => (
                <span key={k} style={{ width: "0.5cqw", height: `${h}cqw`, background: a.paleta.tinta, opacity: 0.8 }} />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div
        className="absolute bottom-0 left-1/2 flex -translate-x-1/2 items-center justify-center text-center"
        style={{
          width: "22cqw",
          height: "44cqw",
          background: a.paleta.ctaFondo,
          color: a.paleta.ctaTinta,
          fontSize: "2.2cqw",
          padding: "2cqw",
          borderRadius: "1cqw 1cqw 0 0",
        }}
      >
        {l.producto}
      </div>
    </div>
  );
}

function Libre({ l, a }: { l: L<"libre">; a: AdArte }) {
  return (
    <div className="flex h-full flex-col items-center text-center" style={{ padding: "7cqw 6cqw 6cqw" }}>
      <p style={heavy(a, 8)}>{l.titulo}</p>
      <p style={{ color: a.paleta.acento, fontSize: "3.6cqw", fontWeight: 700, marginTop: "3cqw" }}>{l.bajada}</p>
      <div className="w-full flex-1" style={{ margin: "5cqw 0", minHeight: 0 }}>
        <Ph label={l.ilustracion} />
      </div>
      <Cta a={a}>{l.cta}</Cta>
    </div>
  );
}

/** Texto alternativo de una pieza: su titular. */
export function arteLabel(a: AdArte): string {
  const l = a.layout;
  return "titulo" in l ? l.titulo : (l.titular ?? l.testimonios.join(" · "));
}

export function AdPreview({ arte, className, label }: { arte: AdArte; className?: string; label?: string }) {
  const l = arte.layout;
  return (
    <div
      role="img"
      aria-label={label ?? `Anuncio: ${arteLabel(arte)}`}
      className={cn("relative aspect-[4/5] w-full overflow-hidden", className)}
      style={{ containerType: "inline-size", background: arte.paleta.fondo, color: arte.paleta.tinta }}
    >
      {l.kind === "antes_despues" && <AntesDespues l={l} a={arte} />}
      {l.kind === "pizarra" && <Pizarra l={l} a={arte} />}
      {l.kind === "linea_tiempo" && <LineaTiempo l={l} a={arte} />}
      {l.kind === "vidrio" && <Vidrio l={l} a={arte} />}
      {l.kind === "libre" && <Libre l={l} a={arte} />}
    </div>
  );
}

/** Un anuncio: la imagen generada si existe; si no, la pieza dibujada. */
export function AnuncioVisual({ anuncio, className, aspecto = "aspect-[4/5]" }: { anuncio: Anuncio; className?: string; aspecto?: string }) {
  if (anuncio.imagen) {
    // eslint-disable-next-line @next/next/no-img-element
    return (
      <img
        src={anuncio.imagen}
        alt={anuncio.arte ? `Anuncio: ${arteLabel(anuncio.arte)}` : `Anuncio ${anuncio.numero}`}
        className={cn(aspecto, "w-full object-cover", className)}
      />
    );
  }
  if (anuncio.arte) return <AdPreview arte={anuncio.arte} className={className} />;
  return null;
}
