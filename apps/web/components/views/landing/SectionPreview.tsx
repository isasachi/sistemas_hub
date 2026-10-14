"use client";

import type { CSSProperties, ReactNode } from "react";
import type { IdentidadLanding, LandingCopy, LandingSeccionId } from "@/lib/client/ports";
import { soles } from "@/lib/client/format";
import { cn } from "@/lib/utils";

// Previsualización de una sección de landing. Es CONTENIDO del cliente: se
// dibuja con la paleta y la tipografía de SU marca (colores como datos, por
// `style`), no con los tokens del hub. El texto escala con el ancho de la card
// (unidades `cqw`), así que la misma pieza sirve en la grilla y en móvil.

export type Tonos = { oscuro: string; claro: string; acento: string };

function luminancia(hex: string) {
  const n = parseInt(hex.replace("#", ""), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Oscuro y claro por luminancia (no por rol): así sirve cualquier kit de branding. */
export function tonos(ident: IdentidadLanding): Tonos {
  const p = ident.paleta;
  const orden = [...p].sort((a, b) => luminancia(a.hex) - luminancia(b.hex));
  const acento = p.find((c) => c.rol === "acento")?.hex ?? orden[Math.floor(orden.length / 2)]?.hex ?? "#888888";
  const sinAcento = orden.filter((c) => c.hex !== acento);
  return {
    oscuro: (sinAcento[0] ?? orden[0])?.hex ?? "#222222",
    claro: (sinAcento[sinAcento.length - 1] ?? orden[orden.length - 1])?.hex ?? "#F5F5F5",
    acento,
  };
}

/** Qué color hace de fondo en cada sección: alterna oscuro y claro, la garantía va en el acento. */
export const FONDO_SECCION: Record<LandingSeccionId, keyof Tonos> = {
  hero: "oscuro",
  oferta: "claro",
  beneficios: "oscuro",
  "antes-despues": "claro",
  testimonios: "oscuro",
  faq: "claro",
  garantia: "acento",
  "cta-final": "oscuro",
};

const mix = (a: string, pct: number, b: string) => `color-mix(in srgb, ${a} ${pct}%, ${b})`;

function Foto({ label, fg, bg, url, className }: { label: string; fg: string; bg: string; url?: string | null; className?: string }) {
  return (
    <div
      className={cn("flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-[3cqw] text-center text-[3.6cqw]", className)}
      style={{ background: mix(fg, 13, bg), color: mix(fg, 70, bg) }}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : (
        label
      )}
    </div>
  );
}

export function SectionPreview({
  seccion,
  copy,
  identidad,
  imagen,
  fotoProducto,
  label,
}: {
  seccion: LandingSeccionId;
  copy: LandingCopy;
  identidad: IdentidadLanding;
  /** Imagen renderizada por el backend: si está, manda sobre el dibujo. */
  imagen: string | null;
  /** Primera foto real subida: reemplaza el marcador "Foto del producto". */
  fotoProducto: string | null;
  /** Nombre accesible: "Sección Hero". */
  label: string;
}) {
  const t = tonos(identidad);
  const fondo = FONDO_SECCION[seccion];
  const bg = t[fondo];
  const fg = fondo === "claro" || fondo === "acento" ? t.oscuro : t.claro;
  const titulares = `'${identidad.tipografia.titulares}', 'Poppins', system-ui, sans-serif`;
  const texto = `'${identidad.tipografia.texto ?? "Lato"}', 'Lato', system-ui, sans-serif`;

  const box = "@container relative aspect-[2/3] w-full overflow-hidden rounded-card border border-line";

  if (imagen) {
    return (
      <div className={box}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imagen} alt={label} className="h-full w-full object-cover object-top" />
      </div>
    );
  }

  const H = (children: ReactNode, size = 7.4, className?: string) => (
    <p className={cn("font-bold leading-[1.12] tracking-[0.01em]", className)} style={{ fontFamily: titulares, fontSize: `${size}cqw` }}>
      {children}
    </p>
  );
  const foto = (l: string, className?: string) => (
    <Foto label={l} fg={fg} bg={bg} url={l === "Foto del producto" ? fotoProducto : null} className={className} />
  );
  const cta = copy.cta && (
    <span
      className="self-start rounded-full px-[5.5cqw] py-[2.6cqw] text-[4cqw] font-bold"
      style={{ background: fondo === "acento" ? t.oscuro : t.acento, color: fondo === "acento" ? t.claro : t.oscuro, fontFamily: titulares }}
    >
      {copy.cta}
    </span>
  );
  const nota = copy.nota && <p className="text-[3.6cqw] leading-snug" style={{ color: mix(fg, 82, bg) }}>{copy.nota}</p>;
  const precio = copy.precio !== null && (
    <p className="font-bold leading-none tnum" style={{ fontFamily: titulares, fontSize: "15cqw" }}>
      {soles(copy.precio)}
    </p>
  );
  const caja = (children: ReactNode, key?: string | number) => (
    <div key={key} className="rounded-[2.4cqw] px-[4cqw] py-[3cqw] text-[3.8cqw] leading-snug" style={{ background: mix(fg, 10, bg) }}>
      {children}
    </div>
  );

  let body: ReactNode;
  switch (seccion) {
    case "hero":
      body = (
        <>
          {copy.kicker && <p className="text-[3.4cqw] font-bold uppercase tracking-[0.2em]" style={{ fontFamily: titulares }}>{copy.kicker}</p>}
          {H(copy.titular, 8.4)}
          {foto(copy.fotos[0] ?? "Foto del producto", "mt-[1cqw]")}
          {cta}
        </>
      );
      break;
    case "oferta":
      body = (
        <>
          {H(copy.titular, 7)}
          {precio}
          {foto(copy.fotos[0] ?? "Foto del producto", "mt-[1cqw]")}
          {nota}
        </>
      );
      break;
    case "beneficios":
      body = (
        <>
          {H(copy.titular, 7)}
          <div className="flex flex-col gap-[2cqw]">{copy.items.slice(0, 4).map((b, i) => caja(b, i))}</div>
          {foto(copy.fotos[0] ?? "Foto de uso")}
        </>
      );
      break;
    case "antes-despues":
      body = (
        <>
          {H(copy.titular, 7)}
          <div className="flex min-h-0 flex-1 gap-[3cqw]">
            {(copy.items.length ? copy.items : ["Antes", "Después"]).slice(0, 2).map((l, i) => (
              <div key={i} className="flex min-h-0 flex-1 flex-col gap-[2cqw]">
                <p className="text-[3.6cqw] font-bold uppercase tracking-[0.14em]">{l}</p>
                {foto(copy.fotos[i] ?? `Foto ${l.toLowerCase()}`)}
              </div>
            ))}
          </div>
          {copy.bajada && <p className="text-[3.6cqw] leading-snug" style={{ color: mix(fg, 82, bg) }}>{copy.bajada}</p>}
        </>
      );
      break;
    case "testimonios": {
      const items = copy.items.length ? copy.items : [null, null, null];
      body = (
        <>
          {H(copy.titular, 7)}
          <div className="flex min-h-0 flex-1 flex-col gap-[2.4cqw]">
            {items.slice(0, 3).map((q, i) => (
              <div key={i} className="flex min-h-0 flex-1 flex-col justify-center rounded-[2.4cqw] px-[4cqw] py-[3cqw]" style={{ background: mix(fg, 10, bg) }}>
                <span className="text-[7cqw] leading-none" style={{ fontFamily: titulares, color: t.acento }} aria-hidden>
                  “
                </span>
                <p className="text-[3.6cqw] leading-snug" style={{ color: q ? fg : mix(fg, 60, bg) }}>
                  {q ?? "Aquí va un testimonio real de tu ficha"}
                </p>
              </div>
            ))}
          </div>
        </>
      );
      break;
    }
    case "faq":
      body = (
        <>
          {H(copy.titular, 7)}
          <div className="flex flex-col">
            {copy.items.slice(0, 5).map((q, i) => (
              <div key={i} className="flex items-start justify-between gap-[3cqw] border-b py-[3cqw] text-[3.8cqw] leading-snug" style={{ borderColor: mix(fg, 20, bg) }}>
                <span>{q}</span>
                <span className="font-bold" aria-hidden>
                  +
                </span>
              </div>
            ))}
          </div>
          {foto(copy.fotos[0] ?? "Foto del producto", "mt-auto max-h-[38%]")}
        </>
      );
      break;
    case "garantia":
      body = (
        <>
          <div
            className="flex aspect-square w-[34%] flex-col items-center justify-center self-center rounded-full border-[0.9cqw] text-center font-bold leading-tight"
            style={{ borderColor: fg, fontFamily: titulares, fontSize: "5cqw" }}
          >
            {copy.kicker}
          </div>
          {H(copy.titular, 7.4, "text-center")}
          {copy.bajada && <p className="text-center text-[3.8cqw] leading-snug">{copy.bajada}</p>}
          <div className="mt-auto flex flex-wrap justify-center gap-[1.6cqw]">
            {copy.items.map((p, i) => (
              <span key={i} className="rounded-full px-[3cqw] py-[1.4cqw] text-[3.2cqw] font-bold" style={{ background: mix(fg, 14, bg) }}>
                {p}
              </span>
            ))}
          </div>
        </>
      );
      break;
    case "cta-final":
      body = (
        <>
          {H(copy.titular, 8.4)}
          {foto(copy.fotos[0] ?? "Foto del producto")}
          {precio}
          {cta}
          {nota}
        </>
      );
      break;
  }

  const style: CSSProperties = { background: bg, color: fg, fontFamily: texto };
  return (
    <div role="img" aria-label={`${label}: ${copy.titular}`} className={box} style={style}>
      <div className="flex h-full flex-col gap-[4cqw] p-[7.5cqw]" aria-hidden>
        {body}
      </div>
    </div>
  );
}
