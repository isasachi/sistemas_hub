import { fotoDelProducto, fotoPropia } from "@ph/shared";
import type { Ficha, ToolSlug } from "./types";

// Qué necesita cada herramienta de la ficha, dicho con su arreglo. Lo pinta
// `FichaCard` en el panel de la herramienta y, si `bloquea`, apaga el botón
// que genera: así el usuario no tiene que saber de antemano que la foto de su
// producto sale de Branding.

export type AccionRequisito = "subir-foto" | "branding";

export interface Requisito {
  id: "foto";
  /** "Falta la foto de tu producto". */
  titulo: string;
  detalle: string;
  /** Si falta, la herramienta no puede generar. */
  bloquea: boolean;
  acciones: AccionRequisito[];
}

/** Herramientas que muestran el producto en lo que generan: necesitan SU foto. */
const PIDEN_FOTO: ToolSlug[] = ["generador-video-ads", "generador-landing", "clonador-product-page"];

/** Lo que le FALTA a la ficha para esta herramienta (vacío = nada). */
export function requisitosDe(tool: ToolSlug, ficha: Ficha | null): Requisito[] {
  if (!ficha) return [];
  const out: Requisito[] = [];
  // Anuncios acepta también la foto de la tienda (`fotoDelProducto`): solo bloquea sin ninguna,
  // y avisa cuando la que va a usar es la del anunciante.
  if (tool === "generador-anuncios") {
    const foto = fotoDelProducto(ficha.fotos);
    if (!foto) {
      out.push({
        id: "foto",
        titulo: "Falta la foto de tu producto",
        detalle:
          ficha.tienda === "leyendo"
            ? "Estamos leyendo la tienda del producto. Mientras tanto, genera tu marca en Branding o sube una foto tuya."
            : "Genera tu marca en Branding (el mockup queda como tu foto) o sube una foto tuya.",
        bloquea: true,
        acciones: ["branding", "subir-foto"],
      });
    } else if (foto.origen === "tienda") {
      out.push({
        id: "foto",
        titulo: "Se usará la foto de la tienda",
        detalle: "Es el envase del anunciante, con su etiqueta. Para anuncios con tu marca, genérala en Branding o sube una foto tuya.",
        bloquea: false,
        acciones: ["branding", "subir-foto"],
      });
    }
    return out;
  }
  if (PIDEN_FOTO.includes(tool) && !fotoPropia(ficha.fotos)) {
    const deTienda = ficha.fotos.some((f) => f.origen === "tienda");
    out.push({
      id: "foto",
      titulo: "Falta la foto de tu producto",
      detalle: deTienda
        ? "Las fotos de la tienda son del competidor y solo sirven de referencia. Genera tu marca en Branding (el mockup queda como tu foto) o sube una foto tuya."
        : ficha.tienda === "leyendo"
          ? "Estamos leyendo la tienda del producto. Mientras tanto, genera tu marca en Branding o sube una foto tuya."
          : "Genera tu marca en Branding (el mockup queda como tu foto) o sube una foto tuya.",
      bloquea: true,
      acciones: ["branding", "subir-foto"],
    });
  }
  return out;
}

/** El motivo para apagar el botón que genera, o null. */
export function motivoPorFicha(tool: ToolSlug, ficha: Ficha | null): string | null {
  return requisitosDe(tool, ficha).find((r) => r.bloquea)?.titulo ?? null;
}
