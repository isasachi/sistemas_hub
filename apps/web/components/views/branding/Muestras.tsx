import type { CSSProperties } from "react";
import type { DescargaMarca, DireccionMarca, LogoMarca, MuestraLogo, RolColorMarca } from "@/lib/client/ports";
import { cn } from "@/lib/utils";

// Previsualizaciones del CONTENIDO del cliente (logo, etiqueta, mockup). Sus
// colores son los de SU marca y llegan como datos: por eso van en `style`.
// Cuando el backend devuelva imagen (`imagenUrl`), se pinta la imagen.

const SERIF = new Set(["Cormorant Garamond", "Playfair Display", "Libre Baskerville", "Bitter", "Bodoni Moda"]);

/** "'Nunito', sans-serif" */
export function fontStack(familia: string) {
  return `'${familia}', ${SERIF.has(familia) ? "serif" : "sans-serif"}`;
}

export const colorRol = (d: DireccionMarca, rol: RolColorMarca) => (d.paleta.find((c) => c.rol === rol) ?? d.paleta[0]).hex;

const conCaja = (s: string, c: MuestraLogo["caja"]) => (c === "upper" ? s.toUpperCase() : c === "lower" ? s.toLowerCase() : s);

/** Estilo del wordmark. El tamaño escala con el contenedor (`@container`) y con el largo del nombre. */
function wordmarkStyle(m: MuestraLogo, escala = 1): CSSProperties {
  // Ancho aproximado del nombre en em: el wordmark ocupa ~2/3 del contenedor.
  const ancho = m.texto.length * (m.caja === "upper" ? 0.72 + m.tracking : 0.52 + m.tracking);
  const cq = Math.min(22, 66 / Math.max(ancho, 1)) * escala;
  return {
    fontFamily: fontStack(m.familia),
    fontWeight: m.peso,
    fontStyle: m.italica ? "italic" : "normal",
    letterSpacing: `${m.tracking}em`,
    fontSize: `min(${cq.toFixed(2)}cqw, ${(2.9 * escala).toFixed(2)}rem)`,
    color: m.tinta,
    lineHeight: 1.1,
  };
}

/** El wordmark sobre su fondo, llenando el contenedor. */
export function LogoArte({ logo, className, escala }: { logo: LogoMarca; className?: string; escala?: number }) {
  if (logo.imagenUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logo.imagenUrl} alt="" className={cn("h-full w-full object-cover", className)} />;
  }
  const m = logo.muestra;
  if (!m) return <div className={cn("h-full w-full bg-preview-paper", className)} />;
  return (
    <div
      className={cn("@container flex h-full w-full items-center justify-center px-[8%] text-center", className)}
      style={{ background: m.fondo }}
    >
      <span className="block max-w-full break-words" style={wordmarkStyle(m, escala)}>
        {conCaja(m.texto, m.caja)}
      </span>
    </div>
  );
}

/** Etiqueta plana: la banda de la marca con el logo elegido y el producto. */
export function EtiquetaArte({
  direccion,
  logo,
  producto,
  imagenUrl,
}: {
  direccion: DireccionMarca;
  logo: LogoMarca | null;
  producto: string;
  imagenUrl: string | null;
}) {
  if (imagenUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={imagenUrl} alt="" className="h-full w-full object-contain" />;
  }
  const fondo = colorRol(direccion, "fondo");
  const texto = colorRol(direccion, "texto");
  const acento = colorRol(direccion, "acento");
  return (
    <div className="flex h-full w-full items-center justify-center bg-preview-paper p-6">
      <div
        className="@container flex aspect-[2/1] w-full max-w-[420px] flex-col overflow-hidden rounded-chip shadow-card"
        style={{ background: fondo, color: texto }}
      >
        <div className="flex flex-1 flex-col items-center justify-center gap-1 px-[8%] text-center">
          {logo?.muestra ? (
            <span className="block max-w-full" style={{ ...wordmarkStyle({ ...logo.muestra, tinta: texto }, 0.7) }}>
              {conCaja(logo.muestra.texto, logo.muestra.caja)}
            </span>
          ) : null}
          <span className="text-[min(4cqw,13px)] tracking-[0.12em] uppercase" style={{ fontFamily: fontStack(direccion.tipografia.texto) }}>
            {producto}
          </span>
        </div>
        <div className="h-[8%]" style={{ background: acento }} />
      </div>
    </div>
  );
}

/** Mockup 4:5: el empaque con la etiqueta montada, sobre el color de apoyo. */
export function MockupArte({
  direccion,
  logo,
  producto,
  imagenUrl,
}: {
  direccion: DireccionMarca;
  logo: LogoMarca | null;
  producto: string;
  imagenUrl: string | null;
}) {
  if (imagenUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={imagenUrl} alt="" className="h-full w-full object-contain" />;
  }
  const apoyo = colorRol(direccion, "apoyo");
  const fondo = colorRol(direccion, "fondo");
  const texto = colorRol(direccion, "texto");
  const acento = colorRol(direccion, "acento");
  return (
    <div className="flex h-full w-full items-center justify-center bg-preview-paper p-4">
      <div className="flex aspect-[4/5] h-full max-h-full items-center justify-center rounded-chip" style={{ background: apoyo }}>
        {/* El empaque: una caja con la etiqueta encima. */}
        <div
          className="@container flex h-[70%] w-[48%] flex-col justify-center overflow-hidden rounded-[10%/7%] shadow-lift"
          style={{ background: fondo, color: texto }}
        >
          <div className="flex flex-col items-center gap-1 px-[10%] text-center">
            {logo?.muestra && (
              <span className="block max-w-full" style={wordmarkStyle({ ...logo.muestra, tinta: texto }, 0.9)}>
                {conCaja(logo.muestra.texto, logo.muestra.caja)}
              </span>
            )}
            <span className="text-[min(7cqw,11px)] uppercase tracking-[0.12em]" style={{ fontFamily: fontStack(direccion.tipografia.texto) }}>
              {producto}
            </span>
          </div>
          <div className="mt-[14%] h-[6%]" style={{ background: acento }} />
        </div>
      </div>
    </div>
  );
}

/** Dispara la descarga de un archivo que devolvió el puerto. */
export function descargarArchivo(d: DescargaMarca) {
  const a = document.createElement("a");
  a.href = d.url;
  a.download = d.nombre;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}
